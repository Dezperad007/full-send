import "server-only";
import { and, eq, gte, lt, or, sql } from "drizzle-orm";
import { pad, toEventSelector, type Hex, type PublicClient } from "viem";
import { autopayRuns, referralAttributions, referralEvents, referrals, schedules, walletData, walletSeen } from "@/db/schema";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { rateLimited } from "@/lib/server/guard";
import { serverClient } from "@/lib/server/chain-client";
import { getRunStore } from "@/lib/server/autopay-runs";
import type { CleanRecord } from "@/features/app/lib/wallet-sync-schema";
import { recordHistoryUsage, recordSigninUsage } from "@/lib/server/usage";

/**
 * v3.46 referral attribution + points. Server-side only, invisible in the UI, no endpoint exposes any of it.
 *
 * Rules
 *  - First touch, immutable: the first time a wallet verifies a session AND is new to the app AND carries a valid ?ref code,
 *    it is recorded against that code's owner. Never changes afterwards (PK on the referred wallet).
 *  - "New to the app" = never seen by si_wallet_seen (backfilled with everyone already using the app) and no stored app data.
 *  - Ignored: invalid/unknown codes, self-referrals, throwaway/test/known-own wallets, referrers over the daily cap (stored as `held`).
 *  - Every successful in-app transaction by an attributed (active) wallet is recorded once, deduped by chain + tx hash, after an
 *    onchain check: receipt status success, mined after the attribution, and the wallet itself was the sender (signed it, an ERC-20
 *    Transfer *from* it, or its ERC-4337 UserOperation). Receiving never counts. Sources: the wallet's synced history (sends, batch
 *    sends, swaps, bridges, sweeps) and its executed Auto-pay runs (read-only; `scheduled`).
 *  - Limit, stated plainly: a history row is client-reported, so "went through the app flow" is inferred from the app having recorded it
 *    plus the onchain facts above; it can't be proven cryptographically.
 */

/**
 * The points schedule (v1). Change here and bump `v`; events keep the `rule_v` they were scored under.
 * Weighted toward transactions: signup is small, the first real transaction is big, every later one earns a little, and a volume
 * component is capped per wallet per UTC day (plus a cap on how many tx earn points per day) so wash-trading can't farm points.
 */
export const REFERRAL_RULES = {
  v: 1,
  signup: 10,
  tx: 5, // each successful transaction (until the daily cap)
  firstTxBonus: 50, // on top of `tx`, once per referred wallet, for its first points-earning transaction
  usdPerVolumePoint: 100, // 1 point per $100 of (estimated) volume…
  volumeCapPerDay: 20, // …at most this many volume points per referred wallet per UTC day
  txPointsPerDayCap: 10, // at most this many transactions per referred wallet per UTC day earn points (others are still recorded, with 0)
  minTxUsd: 1, // a transaction with a KNOWN value under this earns nothing (dust); unknown values still earn the base
} as const;

/** A referrer can gain at most this many new attributions per rolling 24h; extra ones are stored as `held` (no points) for review. */
export const MAX_ATTRIBUTIONS_PER_REFERRER_PER_DAY = 100;
/** Block time may precede our attribution by at most this (clock skew); older txs can't be replayed as referred activity. */
export const SEND_SKEW_MS = 120_000;
const MAX_VERIFY_PER_PUSH = 8;
const VERIFY_PER_WALLET_PER_HOUR = 60;
const WORK_TIMEOUT_MS = 3_500;

export type TxKind = "send" | "batch_send" | "swap" | "bridge" | "sweep" | "scheduled";
export type Score = { points: number; base: number; vol: number; bonus: number; first: boolean };

/** Pure scoring for one transaction. `day*` = what this wallet already earned that UTC day. */
export function scoreTx(i: { usd: number | null; hasFirst: boolean; dayEarningTxs: number; dayVolPoints: number }): Score {
  const R = REFERRAL_RULES;
  const zero: Score = { points: 0, base: 0, vol: 0, bonus: 0, first: false };
  if (i.usd != null && !(i.usd >= R.minTxUsd)) return zero;
  if (i.dayEarningTxs >= R.txPointsPerDayCap) return zero;
  const vol = i.usd == null ? 0 : Math.max(0, Math.min(Math.floor(i.usd / R.usdPerVolumePoint), R.volumeCapPerDay - i.dayVolPoints));
  const first = !i.hasFirst;
  const bonus = first ? R.firstTxBonus : 0;
  return { base: R.tx, vol, bonus, first, points: R.tx + vol + bonus };
}

const ADDR = /^0x[0-9a-f]{40}$/;
const CODE = /^[A-Za-z0-9]{10}$/;
const TX = /^0x[0-9a-fA-F]{64}$/;

/** Wallets that must never earn or give referral credit: obvious throwaway/burn patterns and the owner's own wallets (prefix…suffix match). */
const OWN_WALLET_SHAPES: [string, string][] = [["0x6593", "c700"], ["0x3da5", "df16"]];
export function isIgnoredWallet(a: string): boolean {
  const w = a.toLowerCase();
  if (!ADDR.test(w)) return true;
  const hex = w.slice(2);
  if (/^0+$/.test(hex) || /^0*(dead|beef|1)$/.test(hex)) return true; // zero / burn / 0x…1 style
  if (new Set(hex).size <= 3) return true; // 0x1111…, 0xabab… style throwaways
  return OWN_WALLET_SHAPES.some(([p, s]) => w.startsWith(p) && w.endsWith(s));
}

export interface Attribution { referrer: string; status: "active" | "held"; attributedAt: number }
export type TxEvent = { referred: string; referrer: string; txKind: TxKind; tx: string; chainId: number; usd: number | null; usdBasis: "app_history" | "stable_amount" | null; occurredAt: number };
export interface AttributionStore {
  /** Marks the wallet as seen. Returns true iff this is its first sighting AND it has no prior app data. */
  markSeen(owner: string, now: number): Promise<boolean>;
  /** Referrer wallet for a code (si_referrals is the only resolver; the HMAC can't be reversed). */
  resolveCode(code: string): Promise<string | null>;
  /** First-touch insert (+ signup event when active). Returns null if the wallet already had an attribution. */
  attribute(a: { referred: string; referrer: string; code: string; now: number }): Promise<{ status: "active" | "held" } | null>;
  get(referred: string): Promise<Attribution | null>;
  /** Which of these (chainId, tx) pairs are already in the ledger (for any wallet): skips RPC for known txs. Keys are `${chainId}:${tx}`. */
  knownTxs(pairs: { chainId: number; tx: string }[]): Promise<Set<string>>;
  /** Idempotent (chain+hash). Scores under the daily caps. `wrote` is false if the tx was already recorded. */
  addTx(e: TxEvent): Promise<{ wrote: boolean; score: Score }>;
}

const dayStart = (ms: number) => Math.floor(ms / 86_400_000) * 86_400_000;
type MemEvent = { referred: string; referrer: string; kind: "signup" | "tx"; points: number; vol: number; first: boolean; key: string; at: number; txKind?: TxKind; usd?: number | null };

export function memoryAttributionStore(opts: { hasData?: (owner: string) => boolean } = {}) {
  const seen = new Set<string>(), attr = new Map<string, Attribution & { code: string }>(), codes = new Map<string, string>();
  const events: MemEvent[] = [];
  const s: AttributionStore = {
    async markSeen(owner) { if (seen.has(owner)) return false; seen.add(owner); return !opts.hasData?.(owner); },
    async resolveCode(code) { return codes.get(code) ?? null; },
    async attribute({ referred, referrer, code, now }) {
      if (attr.has(referred)) return null;
      const recent = [...attr.values()].filter((x) => x.referrer === referrer && x.attributedAt > now - 86_400_000).length;
      const status = recent >= MAX_ATTRIBUTIONS_PER_REFERRER_PER_DAY ? "held" : "active";
      attr.set(referred, { referrer, status, attributedAt: now, code });
      if (status === "active") events.push({ referred, referrer, kind: "signup", points: REFERRAL_RULES.signup, vol: 0, first: false, key: "once", at: now });
      return { status };
    },
    async get(referred) { const a = attr.get(referred); return a ? { referrer: a.referrer, status: a.status, attributedAt: a.attributedAt } : null; },
    async knownTxs(pairs) { const k = new Set(events.filter((e) => e.kind === "tx").map((e) => e.key)); return new Set(pairs.map((p) => `${p.chainId}:${p.tx}`).filter((x) => k.has(x))); },
    async addTx(e) {
      const key = `${e.chainId}:${e.tx}`;
      if (events.some((x) => x.kind === "tx" && x.key === key)) return { wrote: false, score: scoreTx({ usd: null, hasFirst: true, dayEarningTxs: 99, dayVolPoints: 0 }) };
      const d0 = dayStart(e.occurredAt);
      const day = events.filter((x) => x.referred === e.referred && x.kind === "tx" && x.at >= d0 && x.at < d0 + 86_400_000);
      const score = scoreTx({ usd: e.usd, hasFirst: events.some((x) => x.referred === e.referred && x.first), dayEarningTxs: day.filter((x) => x.points > 0).length, dayVolPoints: day.reduce((n, x) => n + x.vol, 0) });
      events.push({ referred: e.referred, referrer: e.referrer, kind: "tx", points: score.points, vol: score.vol, first: score.first, key, at: e.occurredAt, txKind: e.txKind, usd: e.usd });
      return { wrote: true, score };
    },
  };
  return Object.assign(s, { _attr: attr, _events: events, _codes: codes, _seen: seen });
}

let _store: AttributionStore | null = null;
export function _setAttributionStore(s: AttributionStore | null) { _store = s; attrCache.clear(); }

export async function getAttributionStore(): Promise<AttributionStore | null> {
  if (_store) return _store;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _store = {
    async markSeen(owner, now) {
      // si_wallet_data is FORCE-RLS'd on owner = app.wallet, so the prior-data read must run in the scoped transaction.
      return db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.wallet', ${owner}, true)`);
        const ins = await tx.insert(walletSeen).values({ owner, firstSeenAt: new Date(now) }).onConflictDoNothing().returning({ o: walletSeen.owner });
        if (!ins.length) return false;
        const [d, s, a] = await Promise.all([
          tx.select({ x: sql`1` }).from(walletData).where(eq(walletData.owner, owner)).limit(1),
          tx.select({ x: sql`1` }).from(schedules).where(eq(schedules.owner, owner)).limit(1),
          tx.select({ x: sql`1` }).from(autopayRuns).where(eq(autopayRuns.owner, owner)).limit(1),
        ]);
        return !d.length && !s.length && !a.length;
      });
    },
    async resolveCode(code) { const r = (await db.select({ o: referrals.owner }).from(referrals).where(eq(referrals.code, code)).limit(1))[0]; return r?.o ?? null; },
    async attribute({ referred, referrer, code, now }) {
      return db.transaction(async (tx) => {
        const since = new Date(now - 86_400_000);
        const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(referralAttributions).where(and(eq(referralAttributions.referrer, referrer), gte(referralAttributions.attributedAt, since)));
        const status = n >= MAX_ATTRIBUTIONS_PER_REFERRER_PER_DAY ? "held" : "active";
        const ins = await tx.insert(referralAttributions).values({ referred, referrer, code, status, attributedAt: new Date(now) }).onConflictDoNothing().returning({ r: referralAttributions.referred });
        if (!ins.length) return null;
        if (status === "active") await tx.insert(referralEvents).values({ referred, referrer, kind: "signup", points: REFERRAL_RULES.signup, basePoints: REFERRAL_RULES.signup, ruleV: REFERRAL_RULES.v, occurredAt: new Date(now) }).onConflictDoNothing();
        return { status } as const;
      });
    },
    async get(referred) {
      const r = (await db.select().from(referralAttributions).where(eq(referralAttributions.referred, referred)).limit(1))[0];
      return r ? { referrer: r.referrer, status: r.status as "active" | "held", attributedAt: r.attributedAt.getTime() } : null;
    },
    async knownTxs(pairs) {
      const ps = pairs.slice(0, 60);
      if (!ps.length) return new Set<string>();
      const rows = await db.select({ c: referralEvents.chainId, t: referralEvents.tx }).from(referralEvents).where(or(...ps.map((p) => and(eq(referralEvents.chainId, p.chainId), eq(referralEvents.tx, p.tx.toLowerCase())))));
      return new Set(rows.map((r) => `${r.c}:${r.t}`));
    },
    async addTx(e) {
      return db.transaction(async (tx) => {
        // Serialise per referred wallet so the daily caps and the "first" flag can't race.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${e.referred}))`);
        const d0 = new Date(dayStart(e.occurredAt)), d1 = new Date(dayStart(e.occurredAt) + 86_400_000);
        const [day] = await tx.select({ earn: sql<number>`count(*) filter (where ${referralEvents.points} > 0)::int`, vol: sql<number>`coalesce(sum(${referralEvents.volPoints}), 0)::int` })
          .from(referralEvents).where(and(eq(referralEvents.referred, e.referred), eq(referralEvents.kind, "tx"), gte(referralEvents.occurredAt, d0), lt(referralEvents.occurredAt, d1)));
        const first = await tx.select({ x: sql`1` }).from(referralEvents).where(and(eq(referralEvents.referred, e.referred), eq(referralEvents.isFirst, true))).limit(1);
        const score = scoreTx({ usd: e.usd, hasFirst: first.length > 0, dayEarningTxs: day?.earn ?? 0, dayVolPoints: day?.vol ?? 0 });
        const ins = await tx.insert(referralEvents).values({
          referred: e.referred, referrer: e.referrer, kind: "tx", txKind: e.txKind, points: score.points, basePoints: score.base, volPoints: score.vol, bonusPoints: score.bonus,
          isFirst: score.first, ruleV: REFERRAL_RULES.v, dedupeKey: `${e.chainId}:${e.tx.toLowerCase()}`, tx: e.tx.toLowerCase(), chainId: e.chainId,
          usdEst: e.usd == null ? null : e.usd.toFixed(2), usdBasis: e.usdBasis, occurredAt: new Date(e.occurredAt),
        }).onConflictDoNothing().returning({ id: referralEvents.id });
        return { wrote: ins.length > 0, score };
      });
    },
  };
  return _store;
}

/** Core sign-in rule (pure on the store; unit-tested). Never throws for bad input; returns why nothing was recorded. */
export async function recordSignIn(store: AttributionStore, a: { owner: string; ref?: string | null; now: number }): Promise<"attributed" | "held" | "not-new" | "no-ref" | "invalid-code" | "unknown-code" | "self" | "ignored-wallet" | "already"> {
  const owner = a.owner.toLowerCase();
  if (isIgnoredWallet(owner)) return "ignored-wallet";
  // Always mark the wallet seen (even without a ref), so a later ref link can't claim an existing user.
  const isNew = await store.markSeen(owner, a.now);
  if (!isNew) return "not-new";
  if (!a.ref) return "no-ref";
  if (!CODE.test(a.ref)) return "invalid-code";
  const referrer = await store.resolveCode(a.ref);
  if (!referrer) return "unknown-code";
  if (referrer.toLowerCase() === owner) return "self";
  if (isIgnoredWallet(referrer)) return "ignored-wallet";
  const r = await store.attribute({ referred: owner, referrer: referrer.toLowerCase(), code: a.ref, now: a.now });
  return !r ? "already" : r.status === "held" ? "held" : "attributed";
}

type VerifyClient = Pick<PublicClient, "getTransactionReceipt" | "getTransaction" | "getBlock">;
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const USER_OP = toEventSelector("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");

/**
 * Onchain check for one tx: receipt success, mined after `notBeforeMs`, and (unless `requireSender: false`, used only for the server's own
 * Auto-pay executions) the wallet itself was the sender: it signed the tx, an ERC-20 Transfer *from* it, or its UserOperation executed.
 */
export async function verifyTx(client: VerifyClient, owner: string, hash: string, notBeforeMs: number, requireSender = true): Promise<{ ok: true; blockMs: number } | { ok: false; reason: string }> {
  try {
    const h = hash as Hex;
    const receipt = await client.getTransactionReceipt({ hash: h });
    if (receipt.status !== "success") return { ok: false, reason: "reverted" };
    if (requireSender) {
      const padded = pad(owner as Hex, { size: 32 }).toLowerCase();
      let sender = receipt.from?.toLowerCase() === owner;
      if (!sender) sender = receipt.logs.some((l) => (l.topics[0] === TRANSFER && l.topics[1]?.toLowerCase() === padded) || (l.topics[0] === USER_OP && l.topics[2]?.toLowerCase() === padded));
      if (!sender) sender = (await client.getTransaction({ hash: h })).from.toLowerCase() === owner;
      if (!sender) return { ok: false, reason: "not-sender" };
    }
    const block = await client.getBlock({ blockNumber: receipt.blockNumber });
    const blockMs = Number(block.timestamp) * 1000;
    if (blockMs < notBeforeMs - SEND_SKEW_MS) return { ok: false, reason: "before-attribution" };
    return { ok: true, blockMs };
  } catch { return { ok: false, reason: "rpc" }; }
}

type HistoryLine = { status?: string; hash?: string; chain?: string; valueUsd?: number; bridge?: unknown };
export type TxCandidate = { chainId: number; tx: string; txKind: TxKind; usd: number | null; ts: number };

/** Candidate txs from freshly pushed history: successful lines only, grouped by chain+hash (one batch tx = one event), oldest first. */
export function txCandidates(records: CleanRecord[], notBeforeMs = 0): TxCandidate[] {
  const m = new Map<string, TxCandidate>();
  for (const r of records) {
    if (r.kind !== "history" || !r.data) continue;
    const d = r.data as { mode?: string; timestamp?: number; batched?: boolean; lines?: HistoryLine[] };
    const ts = Number(d.timestamp) || 0;
    if (ts < notBeforeMs - SEND_SKEW_MS) continue;
    const lines = d.lines ?? [];
    for (const l of lines) {
      if (l.status !== "success" || !l.hash || !TX.test(l.hash)) continue;
      const chain = l.chain && l.chain in CHAINS ? CHAINS[l.chain as ChainKey] : null;
      if (!chain) continue;
      const txKind: TxKind = l.bridge ? "bridge" : d.mode === "swap" ? (lines.length > 1 ? "sweep" : "swap") : d.batched && lines.length > 1 ? "batch_send" : "send";
      const tx = l.hash.toLowerCase(), key = `${chain.id}:${tx}`;
      const usd = Number.isFinite(l.valueUsd) ? Math.max(0, Number(l.valueUsd)) : null;
      const ex = m.get(key);
      if (ex) ex.usd = ex.usd == null ? usd : usd == null ? ex.usd : ex.usd + usd;
      else m.set(key, { chainId: chain.id, tx, txKind, usd, ts });
    }
  }
  return [...m.values()].sort((a, b) => a.ts - b.ts);
}

const STABLES = new Set(["USDC", "USDT", "DAI", "USDC.E", "USDBC", "USDS", "PYUSD"]);
/** Server-side Auto-pay executions → candidates. USD only for stablecoins (amount is exact there); otherwise unknown. */
export function autopayCandidates(runs: { status: string; tx: string | null; chainId: number; symbol: string; decimals: number; amount: string; at: number }[], notBeforeMs: number): TxCandidate[] {
  return runs.filter((r) => r.status === "executed" && r.tx && TX.test(r.tx) && r.at >= notBeforeMs - SEND_SKEW_MS && Object.values(CHAINS).some((c) => c.id === r.chainId)).map((r) => ({
    chainId: r.chainId, tx: r.tx!.toLowerCase(), txKind: "scheduled" as const, ts: r.at,
    usd: STABLES.has(r.symbol.toUpperCase()) && /^\d{1,40}$/.test(r.amount) ? Number(r.amount) / 10 ** r.decimals : null,
  })).sort((a, b) => a.ts - b.ts);
}

export type RecordResult = { recorded: number; skipped: number; rejected: number };
type Deps = { client?: (chainId: number) => VerifyClient | null; limited?: (owner: string) => Promise<boolean> };

/** Verifies (onchain) and ledgers new candidates for an attributed, active wallet. Cheap no-op otherwise. */
export async function recordTxs(store: AttributionStore, owner: string, cands: (at: Attribution) => TxCandidate[], opts: Deps & { sourceTrusted?: boolean } = {}): Promise<RecordResult> {
  const res: RecordResult = { recorded: 0, skipped: 0, rejected: 0 };
  const at = await cachedAttribution(store, owner);
  if (!at || at.status !== "active") return res;
  const list = cands(at).filter((c) => c.ts >= at.attributedAt - SEND_SKEW_MS);
  if (!list.length) return res;
  const known = await store.knownTxs(list);
  const fresh = list.filter((c) => !known.has(`${c.chainId}:${c.tx}`)).slice(0, MAX_VERIFY_PER_PUSH);
  res.skipped = list.length - fresh.length;
  const limited = opts.limited ?? ((o: string) => rateLimited(`ref-verify:${o}`, VERIFY_PER_WALLET_PER_HOUR, 3_600_000));
  const clientFor = opts.client ?? serverClient;
  for (const c of fresh) {
    if (await limited(owner)) break;
    const client = clientFor(c.chainId);
    if (!client) { res.rejected++; continue; }
    const v = await verifyTx(client, owner, c.tx, at.attributedAt, !opts.sourceTrusted);
    if (!v.ok) { res.rejected++; continue; }
    const w = await store.addTx({ referred: owner, referrer: at.referrer, txKind: c.txKind, tx: c.tx, chainId: c.chainId, usd: c.usd, usdBasis: c.usd == null ? null : c.txKind === "scheduled" ? "stable_amount" : "app_history", occurredAt: v.blockMs });
    if (w.wrote) res.recorded++;
  }
  return res;
}

// Attribution lookups sit on hot paths (every sync); remember the answer per instance for a few minutes.
const attrCache = new Map<string, { a: Attribution | null; exp: number }>();
async function cachedAttribution(store: AttributionStore, owner: string): Promise<Attribution | null> {
  const hit = attrCache.get(owner);
  if (hit && hit.exp > Date.now()) return hit.a;
  const a = await store.get(owner);
  if (attrCache.size > 5000) attrCache.clear();
  attrCache.set(owner, { a, exp: Date.now() + 300_000 });
  return a;
}

const autopayAt = new Map<string, number>();

async function bounded<T>(p: Promise<T>): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), WORK_TIMEOUT_MS))]);
}

/** Route hook: after a verified sign-in. Never throws, never blocks login for more than a few seconds, logs nothing identifying. */
export async function trackSignIn(owner: string, ref?: string | null): Promise<void> {
  try {
    await recordSigninUsage(owner);
    const store = await getAttributionStore();
    if (!store) return;
    const r = await bounded(recordSignIn(store, { owner, ref: ref ?? null, now: Date.now() }));
    if (r === "attributed" || r === "held") attrCache.delete(owner.toLowerCase());
  } catch { /* tables missing / DB down: attribution is best-effort */ }
}

/** Route hook: after a sync push applied rows for a wallet (history → sends, batch sends, swaps, bridges, sweeps). */
export async function trackSyncedTxs(owner: string, records: CleanRecord[]): Promise<void> {
  try {
    if (!records.some((r) => r.kind === "history" && r.data)) return;
    const store = await getAttributionStore();
    if (store) await bounded(recordTxs(store, owner.toLowerCase(), (at) => txCandidates(records, at.attributedAt)));
    await recordHistoryUsage(owner, records);
  } catch { /* best-effort */ }
}

/** Route hook: on sync pull. Reconciles the wallet's executed Auto-pay runs (read-only on si_autopay_runs; nothing in Auto-pay changes). */
export async function trackAutopay(owner: string): Promise<void> {
  try {
    const store = await getAttributionStore();
    if (!store) return;
    const o = owner.toLowerCase();
    const at = await cachedAttribution(store, o);
    if (!at || at.status !== "active") return;
    if ((autopayAt.get(o) ?? 0) > Date.now() - 600_000) return; // reconcile at most every 10 min per wallet per instance
    if (autopayAt.size > 5000) autopayAt.clear();
    autopayAt.set(o, Date.now());
    const runs = await (await getRunStore())?.list(o, 30);
    if (runs?.length) await bounded(recordTxs(store, o, (a) => autopayCandidates(runs, a.attributedAt), { sourceTrusted: true }));
  } catch { /* best-effort */ }
}
