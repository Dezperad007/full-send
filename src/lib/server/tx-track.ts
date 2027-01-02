import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "@/lib/zod";
import { txTracks } from "@/db/schema";
import { lifiHeaders } from "@/lib/server/lifi";
import { serverClient } from "@/lib/server/chain-client";
import { getAlertStore } from "@/lib/server/alerts";
import { notifyOwner } from "@/lib/server/notify";
import type { StatusReply } from "@/features/app/lib/bridge-status";
import { safeTokenSymbol } from "@/features/app/lib/push-messages";
import { recordTrackUsage } from "@/lib/server/usage";
import {
  evaluateTrack, isBridgeTrack, type EvmTxState, type TrackKind, type TrackStatus, type TxTrack,
} from "@/features/app/lib/tx-track";

const HASH = /^(0x[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{64,88})$/;
export const trackBodySchema = z.object({
  hash: z.string().regex(HASH),
  kind: z.enum(["send", "swap", "bridge", "earn_deposit", "earn_withdraw"]),
  chainId: z.number().int().positive().max(2_000_000_000_000_000),
  toChainId: z.number().int().positive().max(2_000_000_000_000_000).nullable().optional(),
  symbol: z.string().max(12).nullable().optional(),
  toSymbol: z.string().max(12).nullable().optional(),
  bridge: z.string().max(60).nullable().optional(),
  etaMs: z.number().int().positive().max(86_400_000).nullable().optional(),
  /** First insert only; ignored if the row already exists. Must be within the last day. */
  submittedAt: z.number().int().optional(),
});
export type TrackBody = z.infer<typeof trackBodySchema>;

export interface TrackStore {
  upsert(t: TxTrack): Promise<void>;
  listOpen(limit: number): Promise<TxTrack[]>;
  update(owner: string, hash: string, patch: Partial<Pick<TxTrack, "status" | "stuckAt" | "notifiedAt" | "updatedAt">>): Promise<void>;
}

const isEvm = (h: string) => /^0x[0-9a-fA-F]{64}$/.test(h);

export function memoryTrackStore(): TrackStore {
  const m = new Map<string, TxTrack>();
  const key = (o: string, h: string) => `${o}:${h}`;
  return {
    async upsert(t) {
      const k = key(t.owner, t.hash);
      const prev = m.get(k);
      if (prev && prev.status !== "pending") return;
      m.set(k, prev ? { ...t, submittedAt: prev.submittedAt, stuckAt: prev.stuckAt, notifiedAt: prev.notifiedAt, status: prev.status } : t);
    },
    async listOpen(limit) {
      return [...m.values()].filter((t) => t.status === "pending").sort((a, b) => a.submittedAt - b.submittedAt).slice(0, limit);
    },
    async update(owner, hash, patch) {
      const k = key(owner, hash);
      const prev = m.get(k);
      if (prev) m.set(k, { ...prev, ...patch });
    },
  };
}

const row = (r: typeof txTracks.$inferSelect): TxTrack => ({
  owner: r.owner, hash: r.hash, kind: r.kind as TrackKind, chainId: r.chainId,
  toChainId: r.toChainId ?? null, symbol: r.symbol ?? null, toSymbol: r.toSymbol ?? null,
  bridge: r.bridge ?? null, etaMs: r.etaMs ?? null, submittedAt: r.submittedAt,
  status: r.status as TrackStatus, stuckAt: r.stuckAt ?? null, notifiedAt: r.notifiedAt ?? null, updatedAt: r.updatedAt,
});

let _s: TrackStore | null = null;
export async function getTrackStore(): Promise<TrackStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async upsert(t) {
      await db.insert(txTracks).values({
        owner: t.owner, hash: t.hash, kind: t.kind, chainId: t.chainId, toChainId: t.toChainId, symbol: t.symbol,
        toSymbol: t.toSymbol, bridge: t.bridge, etaMs: t.etaMs, submittedAt: t.submittedAt, status: t.status,
        stuckAt: t.stuckAt, notifiedAt: t.notifiedAt, updatedAt: t.updatedAt,
      }).onConflictDoUpdate({
        target: [txTracks.owner, txTracks.hash],
        // Keep the original submittedAt / terminal status; refresh route fields if the client retried.
        set: { kind: t.kind, chainId: t.chainId, toChainId: t.toChainId, symbol: t.symbol, toSymbol: t.toSymbol, bridge: t.bridge, etaMs: t.etaMs, updatedAt: t.updatedAt },
      });
    },
    async listOpen(limit) {
      return (await db.select().from(txTracks).where(eq(txTracks.status, "pending")).limit(limit)).map(row);
    },
    async update(owner, hash, patch) {
      const set: Record<string, unknown> = { updatedAt: patch.updatedAt ?? Date.now() };
      if (patch.status) set.status = patch.status;
      if (patch.stuckAt !== undefined) set.stuckAt = patch.stuckAt;
      if (patch.notifiedAt !== undefined) set.notifiedAt = patch.notifiedAt;
      await db.update(txTracks).set(set).where(and(eq(txTracks.owner, owner), eq(txTracks.hash, hash)));
    },
  };
  return _s;
}
export function _setTrackStore(s: TrackStore | null) { _s = s; }

export function newTrack(owner: string, b: TrackBody, now = Date.now()): TxTrack {
  const submittedAt = b.submittedAt && b.submittedAt <= now && now - b.submittedAt <= 24 * 60 * 60 * 1000 ? b.submittedAt : now;
  return {
    owner: owner.toLowerCase(), hash: b.hash, kind: b.kind, chainId: b.chainId,
    toChainId: b.toChainId ?? null, symbol: safeTokenSymbol(b.symbol), toSymbol: safeTokenSymbol(b.toSymbol),
    bridge: b.bridge?.slice(0, 60) ?? null, etaMs: b.etaMs ?? null, submittedAt, status: "pending",
    stuckAt: null, notifiedAt: null, updatedAt: now,
  };
}

export async function evmTxState(chainId: number, hash: string): Promise<EvmTxState | null> {
  if (!isEvm(hash)) return null;
  const c = serverClient(chainId);
  if (!c) return null;
  try {
    const r = await c.getTransactionReceipt({ hash: hash as `0x${string}` });
    return r.status === "reverted" ? "reverted" : "success";
  } catch {
    return "pending";
  }
}

export async function fetchLifiStatus(t: Pick<TxTrack, "hash" | "chainId" | "toChainId" | "bridge">): Promise<StatusReply> {
  const p = new URLSearchParams({ txHash: t.hash, fromChain: String(t.chainId) });
  if (t.toChainId) p.set("toChain", String(t.toChainId));
  if (t.bridge) p.set("bridge", t.bridge);
  try {
    const res = await fetch(`https://li.quest/v1/status?${p}`, { headers: lifiHeaders(), signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!res.ok) return null;
    const b = (await res.json()) as { status?: string; substatus?: string; receiving?: { txHash?: string; chainId?: number } };
    return { status: b.status, substatus: b.substatus ?? null, receivingTx: b.receiving?.txHash ?? null, receivingChainId: b.receiving?.chainId ?? null };
  } catch { return null; }
}

export type TrackTickReport = { checked: number; landed: number; failed: number; stuck: number; closed: number; notified: number };

/** Walk open tracks, notify when the rules say so, and close finished ones. Prefs default ON for landed / failed-stuck. */
export async function processTracks(opts: {
  store: TrackStore;
  now: number;
  evmStatus: (chainId: number, hash: string) => Promise<EvmTxState | null>;
  lifiStatus: (t: TxTrack) => Promise<StatusReply>;
  prefsOf: (owner: string) => Promise<{ bridgeLanded: boolean; failedStuck: boolean; txConfirmed?: boolean; earnConfirmed?: boolean }>;
  notify: (owner: string, message: import("@/features/app/lib/push-messages").PushMessage) => Promise<void>;
  limit?: number;
}): Promise<TrackTickReport> {
  const out: TrackTickReport = { checked: 0, landed: 0, failed: 0, stuck: 0, closed: 0, notified: 0 };
  const rows = await opts.store.listOpen(opts.limit ?? 40);
  for (const t of rows) {
    out.checked++;
    let evm: EvmTxState | null = null;
    let lifi: StatusReply = null;
    try {
      if (isEvm(t.hash)) evm = await opts.evmStatus(t.chainId, t.hash);
      if (isBridgeTrack(t) && evm !== "reverted") lifi = await opts.lifiStatus(t);
    } catch { /* treat as no new data */ }
    const ev = evaluateTrack(t, opts.now, evm, lifi);
    if (ev.action === "none") continue;
    if (ev.action === "close" || ev.action === "expire") {
      await opts.store.update(t.owner, t.hash, { status: ev.action === "close" ? "done" : "expired", updatedAt: opts.now });
      out.closed++;
      if (ev.action === "close" && !isBridgeTrack(t)) await recordTrackUsage(t.owner, { outcome: "close", hash: t.hash }, opts.now);
      continue;
    }
    const prefs = await opts.prefsOf(t.owner);
    const earn = t.kind === "earn_deposit" || t.kind === "earn_withdraw";
    const allowed = ev.outcome === "landed" ? prefs.bridgeLanded
      : ev.outcome === "confirmed" ? (earn ? !!prefs.earnConfirmed : !!prefs.txConfirmed)
      : prefs.failedStuck;
    if (allowed) {
      await opts.notify(t.owner, ev.message);
      out.notified++;
    }
    if (ev.outcome === "landed") {
      out.landed++;
      await recordTrackUsage(t.owner, { outcome: "landed", hash: t.hash }, opts.now);
    } else if (ev.outcome === "stuck") out.stuck++;
    else if (ev.outcome === "confirmed") out.closed++;
    else out.failed++;
    await opts.store.update(t.owner, t.hash, {
      status: ev.status,
      stuckAt: ev.markStuck ? opts.now : t.stuckAt,
      notifiedAt: allowed ? opts.now : t.notifiedAt,
      updatedAt: opts.now,
    });
    if (ev.outcome === "confirmed" && !isBridgeTrack(t)) await recordTrackUsage(t.owner, { outcome: "close", hash: t.hash }, opts.now);
  }
  return out;
}

/** Live tick used by the 5-minute schedules cron. */
export async function tickTracks(now = Date.now()): Promise<TrackTickReport | { skipped: string }> {
  const store = await getTrackStore();
  if (!store) return { skipped: "no database" };
  const as = await getAlertStore();
  const prefsOf = async (owner: string) => {
    const p = await as?.get(owner);
    return { bridgeLanded: p?.bridgeLanded !== false, failedStuck: p?.failedStuck !== false, txConfirmed: !!p?.txConfirmed, earnConfirmed: !!p?.earnConfirmed };
  };
  const notify = async (owner: string, message: import("@/features/app/lib/push-messages").PushMessage) => {
    const cat = message.kind === "landed" ? "bridgeLanded" : message.kind === "confirmed" ? "txConfirmed" : message.kind === "earn" ? "earnConfirmed" : "failedStuck";
    await notifyOwner(owner, message, cat);
  };
  return processTracks({ store, now, evmStatus: evmTxState, lifiStatus: fetchLifiStatus, prefsOf, notify, limit: 40 });
}

// silence unused import if tree-shaken oddly
