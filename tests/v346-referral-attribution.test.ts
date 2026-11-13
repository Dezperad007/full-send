import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync, readdirSync } from "node:fs";
import { pad, toEventSelector } from "viem";
import {
  _setAttributionStore, autopayCandidates, isIgnoredWallet, memoryAttributionStore, MAX_ATTRIBUTIONS_PER_REFERRER_PER_DAY, recordSignIn, recordTxs, REFERRAL_RULES, scoreTx, txCandidates, verifyTx,
} from "@/lib/server/referral-attribution";
import type { CleanRecord } from "@/features/app/lib/wallet-sync-schema";

beforeEach(() => _setAttributionStore(null)); // also clears the per-instance attribution cache

const A = "0x" + "a1".repeat(20), B = "0x" + "b2".repeat(20), C = "0x" + "c3".repeat(20), D = "0x" + "d4".repeat(20);
const CODE = "AbCdEfGhIj";
const NOW = 1_800_000_000_000;
const h = (n: number) => "0x" + n.toString(16).padStart(64, "0");

// Realistic-looking wallets (the shape guard rejects 0xa1a1… repeats, as intended). These have ≥ 4 distinct hex digits.
const W = (s: string) => ("0x" + (s + "0123456789abcdef0123456789abcdef0123456789").slice(0, 40)).toLowerCase();
const REF = W("5e7f"), U1 = W("9c21"), U2 = W("81d3");

function store() { const s = memoryAttributionStore(); s._codes.set(CODE, REF); return s; }

describe("v3.46 ignored wallets", () => {
  it("rejects zero/burn/repeating throwaways and the owner's own wallets, not normal ones", () => {
    for (const a of ["0x" + "0".repeat(40), "0x" + "0".repeat(36) + "dead", "0x" + "1".repeat(40), A, B, "nonsense", "0x6593" + "12ab".repeat(8).slice(0, 30) + "c700", "0x3da5" + "34cd".repeat(8).slice(0, 30) + "df16"]) expect(isIgnoredWallet(a), a).toBe(true);
    for (const a of [REF, U1, U2]) expect(isIgnoredWallet(a), a).toBe(false);
  });
});

describe("v3.46 sign-in attribution (first touch, immutable)", () => {
  it("attributes a brand-new wallet with a valid known code and awards the signup points once", async () => {
    const s = store();
    expect(await recordSignIn(s, { owner: U1, ref: CODE, now: NOW })).toBe("attributed");
    expect(s._attr.get(U1)).toMatchObject({ referrer: REF, status: "active", code: CODE });
    expect(s._events).toEqual([expect.objectContaining({ kind: "signup", points: REFERRAL_RULES.signup, referred: U1, referrer: REF })]);
    expect(await recordSignIn(s, { owner: U1, ref: CODE, now: NOW + 1 })).toBe("not-new"); // second sign-in: nothing changes
    expect(s._events).toHaveLength(1);
  });
  it("is immutable: a later different code never re-attributes", async () => {
    const s = store(); s._codes.set("ZzZzZzZzZz", W("7777"));
    await recordSignIn(s, { owner: U1, ref: CODE, now: NOW });
    expect(await recordSignIn(s, { owner: U1, ref: "ZzZzZzZzZz", now: NOW + 5 })).toBe("not-new");
    expect(s._attr.get(U1)!.referrer).toBe(REF);
  });
  it("only wallets new to the app: a wallet seen without a ref, or with prior app data, can't be claimed later", async () => {
    const s = store();
    expect(await recordSignIn(s, { owner: U1, now: NOW })).toBe("no-ref");
    expect(await recordSignIn(s, { owner: U1, ref: CODE, now: NOW + 1 })).toBe("not-new");
    const old = memoryAttributionStore({ hasData: () => true }); old._codes.set(CODE, REF);
    expect(await recordSignIn(old, { owner: U2, ref: CODE, now: NOW })).toBe("not-new");
    expect(old._attr.size).toBe(0);
  });
  it("ignores self-referrals, invalid and unknown codes, throwaway wallets (as referred or referrer)", async () => {
    const s = store();
    expect(await recordSignIn(s, { owner: REF, ref: CODE, now: NOW })).toBe("self");
    expect(await recordSignIn(s, { owner: U1, ref: "short", now: NOW })).toBe("invalid-code");
    expect(await recordSignIn(s, { owner: U2, ref: "Nope123456", now: NOW })).toBe("unknown-code");
    expect(await recordSignIn(s, { owner: A, ref: CODE, now: NOW })).toBe("ignored-wallet");
    s._codes.set("Thr0wAway1", B);
    expect(await recordSignIn(s, { owner: W("1abc"), ref: "Thr0wAway1", now: NOW })).toBe("ignored-wallet");
    expect(s._attr.size).toBe(0);
    expect(s._events).toHaveLength(0);
  });
  it("holds (no points) attributions beyond the referrer's daily cap", async () => {
    const s = store();
    for (let i = 0; i < MAX_ATTRIBUTIONS_PER_REFERRER_PER_DAY; i++) await recordSignIn(s, { owner: W("f" + i.toString(16).padStart(3, "0")), ref: CODE, now: NOW });
    expect(await recordSignIn(s, { owner: U1, ref: CODE, now: NOW })).toBe("held");
    expect(s._attr.get(U1)!.status).toBe("held");
    expect(s._events.filter((e) => e.referred === U1)).toHaveLength(0);
  });
});

describe("v3.46 points schedule", () => {
  const R = REFERRAL_RULES;
  it("first tx = base + bonus; later = base; volume is 1/$100 and capped per day", () => {
    expect(scoreTx({ usd: 10, hasFirst: false, dayEarningTxs: 0, dayVolPoints: 0 })).toMatchObject({ points: R.tx + R.firstTxBonus, first: true, bonus: R.firstTxBonus, vol: 0 });
    expect(scoreTx({ usd: 450, hasFirst: true, dayEarningTxs: 1, dayVolPoints: 0 })).toMatchObject({ points: R.tx + 4, vol: 4, first: false });
    expect(scoreTx({ usd: 1_000_000, hasFirst: true, dayEarningTxs: 1, dayVolPoints: R.volumeCapPerDay - 3 }).vol).toBe(3);
    expect(scoreTx({ usd: 1_000_000, hasFirst: true, dayEarningTxs: 1, dayVolPoints: R.volumeCapPerDay }).vol).toBe(0);
  });
  it("dust and over-the-daily-count earn nothing; unknown value still earns the base", () => {
    expect(scoreTx({ usd: 0.2, hasFirst: false, dayEarningTxs: 0, dayVolPoints: 0 }).points).toBe(0);
    expect(scoreTx({ usd: 50, hasFirst: true, dayEarningTxs: R.txPointsPerDayCap, dayVolPoints: 0 }).points).toBe(0);
    expect(scoreTx({ usd: null, hasFirst: true, dayEarningTxs: 0, dayVolPoints: 0 })).toMatchObject({ points: R.tx, vol: 0 });
  });
});

const hist = (id: string, o: Partial<{ mode: string; batched: boolean; ts: number; lines: object[] }>): CleanRecord => ({
  kind: "history", id, u: NOW, data: { id, timestamp: o.ts ?? NOW + 60_000, mode: o.mode ?? "send", batched: o.batched ?? false, lines: o.lines ?? [] } });
const line = (hash: string, o: object = {}) => ({ id: "l", status: "success", chain: "base", hash, valueUsd: 25, ...o });

describe("v3.46 transaction candidates", () => {
  it("classifies sends, batch sends, swaps, sweeps and bridges; one batch tx counts once with summed value", () => {
    const c = txCandidates([
      hist("1", { lines: [line(h(1))] }),
      hist("2", { batched: true, lines: [line(h(2), { valueUsd: 10 }), line(h(2), { valueUsd: 15 })] }),
      hist("3", { mode: "swap", lines: [line(h(3))] }),
      hist("4", { mode: "swap", lines: [line(h(4)), line(h(5))] }),
      hist("5", { lines: [line(h(6), { bridge: { fromChainId: 8453, toChainId: 42161, bridge: "x" } })] }),
    ]);
    const by = Object.fromEntries(c.map((x) => [x.tx, x]));
    expect(by[h(1)].txKind).toBe("send");
    expect(by[h(2)]).toMatchObject({ txKind: "batch_send", usd: 25 });
    expect(by[h(3)].txKind).toBe("swap");
    expect([by[h(4)].txKind, by[h(5)].txKind]).toEqual(["sweep", "sweep"]);
    expect(by[h(6)].txKind).toBe("bridge");
    expect(c).toHaveLength(6);
  });
  it("drops failed/pending lines, bad hashes, unknown chains, and anything before the attribution", () => {
    const c = txCandidates([
      hist("1", { lines: [line(h(1), { status: "error" }), line(h(2), { status: "pending" }), line("0x123"), line(h(3), { chain: "solana" })] }),
      hist("2", { ts: NOW - 10 * 60_000, lines: [line(h(4))] }),
    ], NOW);
    expect(c).toEqual([]);
  });
  it("turns executed Auto-pay runs into `scheduled` candidates (USD only for stablecoins)", () => {
    const c = autopayCandidates([
      { status: "executed", tx: h(9), chainId: 8453, symbol: "USDC", decimals: 6, amount: "25000000", at: NOW + 1000 },
      { status: "executed", tx: h(10), chainId: 8453, symbol: "ETH", decimals: 18, amount: "1000", at: NOW + 2000 },
      { status: "failed", tx: null, chainId: 8453, symbol: "USDC", decimals: 6, amount: "1", at: NOW + 3000 },
      { status: "executed", tx: h(11), chainId: 8453, symbol: "USDC", decimals: 6, amount: "1", at: NOW - 3_600_000 },
    ], NOW);
    expect(c.map((x) => [x.txKind, x.usd])).toEqual([["scheduled", 25], ["scheduled", null]]);
  });
});

const TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const USER_OP = toEventSelector("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
const p32 = (a: string) => pad(a as `0x${string}`, { size: 32 });
const fake = (o: { status?: "success" | "reverted"; from?: string; logs?: { topics: string[] }[]; blockSec?: number; txFrom?: string }) => ({
  getTransactionReceipt: async () => ({ status: o.status ?? "success", from: o.from ?? C, logs: o.logs ?? [], blockNumber: 1n }),
  getTransaction: async () => ({ from: o.txFrom ?? o.from ?? C }),
  getBlock: async () => ({ timestamp: BigInt(Math.floor((o.blockSec ? o.blockSec * 1000 : NOW + 60_000) / 1000)) }),
}) as never;

describe("v3.46 onchain verification", () => {
  it("accepts the wallet's own tx, its ERC-20 Transfer-from, and its UserOperation", async () => {
    expect((await verifyTx(fake({ from: U1 }), U1, h(1), NOW)).ok).toBe(true);
    expect((await verifyTx(fake({ logs: [{ topics: [TRANSFER, p32(U1), p32(C)] }] }), U1, h(1), NOW)).ok).toBe(true);
    expect((await verifyTx(fake({ logs: [{ topics: [USER_OP, h(7), p32(U1), p32(D)] }] }), U1, h(1), NOW)).ok).toBe(true);
  });
  it("rejects reverted txs, other people's txs, RECEIVING a transfer, and txs older than the attribution", async () => {
    expect(await verifyTx(fake({ status: "reverted", from: U1 }), U1, h(1), NOW)).toEqual({ ok: false, reason: "reverted" });
    expect(await verifyTx(fake({ from: C }), U1, h(1), NOW)).toEqual({ ok: false, reason: "not-sender" });
    expect(await verifyTx(fake({ logs: [{ topics: [TRANSFER, p32(C), p32(U1)] }] }), U1, h(1), NOW)).toEqual({ ok: false, reason: "not-sender" });
    expect(await verifyTx(fake({ from: U1, blockSec: (NOW - 3_600_000) / 1000 }), U1, h(1), NOW)).toEqual({ ok: false, reason: "before-attribution" });
    expect(await verifyTx({ getTransactionReceipt: async () => { throw new Error("x"); } } as never, U1, h(1), NOW)).toEqual({ ok: false, reason: "rpc" });
  });
  it("server-originated Auto-pay may skip the sender check but still needs a successful receipt after attribution", async () => {
    expect((await verifyTx(fake({ from: C }), U1, h(1), NOW, false)).ok).toBe(true);
    expect((await verifyTx(fake({ status: "reverted" }), U1, h(1), NOW, false)).ok).toBe(false);
  });
});

describe("v3.46 ledger", () => {
  const setup = async () => { const s = store(); await recordSignIn(s, { owner: U1, ref: CODE, now: NOW }); return s; };
  const run = (s: ReturnType<typeof store>, recs: CleanRecord[], client = fake({ from: U1 }), limited = async () => false) =>
    recordTxs(s, U1, (at) => txCandidates(recs, at.attributedAt), { client: () => client, limited });

  it("records every verified tx once (re-pushed history never double-counts), first gets the bonus, others the base", async () => {
    const s = await setup();
    const recs = [hist("1", { lines: [line(h(1))] }), hist("2", { mode: "swap", lines: [line(h(2), { valueUsd: 300 })] })];
    expect(await run(s, recs)).toMatchObject({ recorded: 2 });
    expect(await run(s, recs)).toMatchObject({ recorded: 0, skipped: 2 });
    const tx = s._events.filter((e) => e.kind === "tx");
    expect(tx.map((e) => [e.first, e.points])).toEqual([[true, REFERRAL_RULES.tx + REFERRAL_RULES.firstTxBonus], [false, REFERRAL_RULES.tx + 3]]);
    expect(tx.map((e) => e.txKind)).toEqual(["send", "swap"]);
  });
  it("a tx hash can credit only one wallet (replay by another referred wallet is rejected)", async () => {
    const s = await setup(); await recordSignIn(s, { owner: U2, ref: CODE, now: NOW });
    await run(s, [hist("1", { lines: [line(h(1))] })]);
    const r = await recordTxs(s, U2, (at) => txCandidates([hist("x", { lines: [line(h(1))] })], at.attributedAt), { client: () => fake({ from: U2 }), limited: async () => false });
    expect(r.recorded).toBe(0);
  });
  it("does nothing for unattributed wallets, held attributions, failed verification, or when rate limited", async () => {
    const s = store();
    expect(await run(s, [hist("1", { lines: [line(h(1))] })])).toEqual({ recorded: 0, skipped: 0, rejected: 0 }); // not attributed
    _setAttributionStore(null);
    const t = await setup();
    expect((await run(t, [hist("1", { lines: [line(h(1))] })], fake({ from: C }))).rejected).toBe(1);
    expect((await run(t, [hist("2", { lines: [line(h(2))] })], fake({ from: U1 }), async () => true)).recorded).toBe(0);
    expect(t._events.filter((e) => e.kind === "tx")).toHaveLength(0);
  });
  it("caps points per wallet per day but still records the tx", async () => {
    const s = await setup();
    const recs = Array.from({ length: 12 }, (_, i) => hist(String(i), { lines: [line(h(100 + i), { valueUsd: 20 })] }));
    await run(s, recs); await run(s, recs); // MAX_VERIFY_PER_PUSH = 8 per call
    const tx = s._events.filter((e) => e.kind === "tx");
    expect(tx.length).toBe(12);
    expect(tx.filter((e) => e.points > 0).length).toBe(REFERRAL_RULES.txPointsPerDayCap);
  });
});

describe("v3.46 schema, privacy and surface", () => {
  const sql = readFileSync("drizzle/0012_si_referral_attribution.sql", "utf8");
  it("all three tables are server-only: forced RLS, revoked from anon/authenticated/public, no views", () => {
    for (const t of ["si_wallet_seen", "si_referral_attributions", "si_referral_events"]) {
      expect(sql).toMatch(new RegExp(`ALTER TABLE "${t}" FORCE ROW LEVEL SECURITY`));
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON [^;]*public\\.${t}[^;]* FROM anon, authenticated, public`));
    }
    expect(sql).not.toMatch(/CREATE (OR REPLACE )?VIEW/i);
    expect(sql).toMatch(/si_ref_ev_tx_uniq" ON "si_referral_events" \("chain_id", "tx"\)/); // dedupe by chain + hash
    expect(sql).toMatch(/INSERT INTO "si_wallet_seen"[\s\S]*si_wallet_data[\s\S]*si_schedules[\s\S]*si_autopay_runs[\s\S]*si_push_subs[\s\S]*si_referrals/); // backfill
  });
  it("adds no endpoint that exposes referral data, and the privacy page discloses attribution", () => {
    const routes = readdirSync("src/app/api", { recursive: true }).map(String).filter((f) => f.endsWith("route.ts") || f.endsWith("route.tsx"));
    expect(routes.filter((r) => /referral/i.test(r)).sort()).toEqual(["referrals/click/route.ts", "referrals/route.ts"]); // same two as before v3.46
    const privacy = readFileSync("src/app/privacy/page.tsx", "utf8");
    expect(privacy).toMatch(/we record which invite brought you/);
    expect(privacy).toMatch(/hash we confirm onchain/);
  });
  it("auth routes carry an optional ref that can never fail sign-in; sync hooks are best-effort", () => {
    for (const f of ["src/app/api/auth/link/route.ts", "src/app/api/auth/session/route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toMatch(/ref: z\.string\(\)\.max\(40\)\.optional\(\)/);
      expect(src).toMatch(/await trackSignIn\(/);
    }
    const lib = readFileSync("src/lib/server/referral-attribution.ts", "utf8");
    expect((lib.match(/catch \{ \/\*/g) ?? []).length).toBeGreaterThanOrEqual(3);
    const client = readFileSync("src/features/app/lib/schedule-api.ts", "utf8");
    expect(client).toMatch(/if \(ref\) clearRef\(\)/);
  });
});
