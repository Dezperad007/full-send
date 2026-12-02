import "server-only";
import type { Flow, VaultEvent } from "@/features/app/lib/earn";

/** v3.63 durable Earn history store: per-vault cursor (last fully scanned block) + every Deposit/Withdraw on the vault. */
export interface EarnStore {
  cursor(vault: string): Promise<{ startBlock: number; head: number } | null>;
  flows(vault: string, owner: string): Promise<Flow[]>;
  /** Insert events (duplicates ignored) and move the cursor forward (never backwards). */
  save(vault: string, startBlock: number, events: VaultEvent[], scannedTo: number, now: number): Promise<void>;
}

export function memoryEarnStore(): EarnStore {
  const cur = new Map<string, { startBlock: number; head: number }>();
  const ev = new Map<string, VaultEvent & { vault: string }>();
  return {
    async cursor(v) { return cur.get(v) ?? null; },
    async flows(v, o) { return [...ev.values()].filter((e) => e.vault === v && e.owner === o).map(({ kind, assets, shares, block, index }) => ({ kind, assets, shares, block, index })); },
    async save(v, startBlock, events, scannedTo) {
      for (const e of events) { const k = `${v}|${e.block}|${e.index}`; if (!ev.has(k)) ev.set(k, { ...e, vault: v }); }
      const c = cur.get(v);
      cur.set(v, { startBlock: c?.startBlock ?? startBlock, head: Math.max(c?.head ?? startBlock - 1, scannedTo) });
    },
  };
}

let _s: EarnStore | null = null;
export async function getEarnStore(): Promise<EarnStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const [{ db }, { earnCursor, earnEvents }, { and, eq, sql }] = await Promise.all([import("@/neynar-db-sdk/db"), import("@/db/schema"), import("drizzle-orm")]);
  _s = {
    async cursor(v) {
      const r = await db.select({ startBlock: earnCursor.startBlock, head: earnCursor.head }).from(earnCursor).where(eq(earnCursor.vault, v)).limit(1);
      return r[0] ?? null;
    },
    async flows(v, o) {
      const r = await db.select().from(earnEvents).where(and(eq(earnEvents.vault, v), eq(earnEvents.owner, o)));
      return r.map((x) => ({ kind: x.kind === "withdraw" ? "withdraw" : "deposit", assets: BigInt(x.assets), shares: BigInt(x.shares), block: x.block, index: x.logIndex }));
    },
    async save(v, startBlock, events, scannedTo, now) {
      await db.transaction(async (tx) => {
        for (let i = 0; i < events.length; i += 500) {
          const rows = events.slice(i, i + 500).map((e) => ({ vault: v, block: e.block, logIndex: e.index, kind: e.kind, owner: e.owner, assets: e.assets.toString(), shares: e.shares.toString() }));
          await tx.insert(earnEvents).values(rows).onConflictDoNothing();
        }
        await tx.insert(earnCursor).values({ vault: v, startBlock, head: scannedTo, updatedAt: now })
          .onConflictDoUpdate({ target: earnCursor.vault, set: { head: sql`greatest(${earnCursor.head}, ${scannedTo})`, updatedAt: now } });
      });
    },
  };
  return _s;
}

/** How far (blocks) the cursor may trail the chain head and still answer; ~1 day on Base. */
export const BACKFILL_LAG = 50_000;

export type DurableResult =
  | { ok: true; flows: Flow[]; head: number; stale: boolean }
  | { ok: false; reason: "backfilling" | "unavailable"; head: number | null };

/** Resume the vault scan from the stored cursor within the budget, save progress, then answer from the store.
 *  While the first backfill is still far behind the chain head we answer "backfilling" (the client scans for itself). */
export async function durableEarnHistory(o: {
  store: EarnStore; vault: string; owner: string; startBlock: number; now: number;
  scan: (fromBlock: number) => Promise<{ events: VaultEvent[]; scannedTo: number; head: number } | null>;
}): Promise<DurableResult> {
  const vault = o.vault.toLowerCase(), owner = o.owner.toLowerCase();
  const c = await o.store.cursor(vault);
  const from = Math.max(o.startBlock, (c?.head ?? o.startBlock - 1) + 1);
  const res = await o.scan(from).catch(() => null);
  let head = c?.head ?? null;
  if (res && res.scannedTo >= from) {
    await o.store.save(vault, c?.startBlock ?? o.startBlock, res.events, res.scannedTo, o.now);
    head = res.scannedTo;
  }
  if (head === null) return { ok: false, reason: res ? "backfilling" : "unavailable", head };
  const chainHead = res?.head ?? null;
  if (chainHead === null) return { ok: false, reason: "unavailable", head };
  // Far behind the chain (first backfill still running): incomplete history would mislead, so let the client scan.
  if (chainHead !== null && head < chainHead - BACKFILL_LAG) return { ok: false, reason: "backfilling", head };
  // Slightly behind (log calls failed this time): answer from the store. The client only shows "Earned" when the history's
  // shares match the wallet's live shares, so a missing recent event shows as unknown, never as a wrong number.
  return { ok: true, flows: await o.store.flows(vault, owner), head, stale: head < chainHead };
}
