import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { walletData } from "@/db/schema";
import { MAX_ROWS_PER_KIND, type CleanRecord } from "@/features/app/lib/wallet-sync-schema";
import { SYNC_KINDS, type SyncKind } from "@/features/app/lib/wallet-sync";

export type StoredRecord = { kind: SyncKind; id: string; u: number; data: Record<string, unknown> | null; syncedAt: number };

export interface WalletDataStore {
  /** Rows for this wallet changed after `since` (server time, ms). Tombstones included. */
  pull(owner: string, since: number): Promise<StoredRecord[]>;
  /** One live (non-tombstone) row by kind+id, or null. */
  get(owner: string, kind: SyncKind, id: string): Promise<StoredRecord | null>;
  /** Last-write-wins upsert. Returns how many were applied and how many were refused (older than what's stored, or over the per-kind cap). */
  push(owner: string, recs: CleanRecord[], now: number): Promise<{ applied: number; stale: number; capped: number }>;
}

export function memoryWalletDataStore(): WalletDataStore & { _rows: Map<string, StoredRecord & { owner: string }> } {
  const rows = new Map<string, StoredRecord & { owner: string }>();
  return {
    _rows: rows,
    async pull(owner, since) { return [...rows.values()].filter((r) => r.owner === owner && r.syncedAt > since).map(({ owner: _o, ...r }) => r); },
    async get(owner, kind, id) { const r = rows.get(`${owner}|${kind}|${id}`); return r && r.data ? { kind: r.kind, id: r.id, u: r.u, data: r.data, syncedAt: r.syncedAt } : null; },
    async push(owner, recs, now) {
      let applied = 0, stale = 0, capped = 0;
      for (const r of recs) {
        const k = `${owner}|${r.kind}|${r.id}`;
        const ex = rows.get(k);
        if (ex && ex.u > r.u) { stale++; continue; }
        if (!ex && r.data) {
          const live = [...rows.values()].filter((x) => x.owner === owner && x.kind === r.kind && x.data).length;
          if (live >= MAX_ROWS_PER_KIND[r.kind]) { capped++; continue; }
        }
        rows.set(k, { owner, kind: r.kind, id: r.id, u: r.u, data: r.data, syncedAt: Math.max(now, (ex?.syncedAt ?? 0) + 1) });
        applied++;
      }
      return { applied, stale, capped };
    },
  };
}

let _s: WalletDataStore | null = null;
export async function getWalletDataStore(): Promise<WalletDataStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  /** Every query runs in a transaction that first pins app.wallet, which the RLS policy checks. */
  const scoped = <T>(owner: string, f: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.wallet', ${owner}, true)`);
      return f(tx);
    });
  _s = {
    async pull(owner, since) {
      const rows = await scoped(owner, (tx) => tx.select().from(walletData).where(and(eq(walletData.owner, owner), gt(walletData.syncedAt, since))).limit(5000));
      return rows.map((r) => ({ kind: r.kind as SyncKind, id: r.id, u: r.updatedAt, data: r.deleted ? null : (r.data as Record<string, unknown>), syncedAt: r.syncedAt }));
    },
    async get(owner, kind, id) {
      const rows = await scoped(owner, (tx) => tx.select().from(walletData).where(and(eq(walletData.owner, owner), eq(walletData.kind, kind), eq(walletData.id, id), eq(walletData.deleted, false))).limit(1));
      const r = rows[0];
      return r ? { kind: r.kind as SyncKind, id: r.id, u: r.updatedAt, data: r.data as Record<string, unknown>, syncedAt: r.syncedAt } : null;
    },
    async push(owner, recs, now) {
      return scoped(owner, async (tx) => {
        const counts = await tx.select({ kind: walletData.kind, n: sql<number>`count(*)::int` }).from(walletData).where(and(eq(walletData.owner, owner), eq(walletData.deleted, false))).groupBy(walletData.kind);
        const live: Record<string, number> = Object.fromEntries(SYNC_KINDS.map((k) => [k, counts.find((c) => c.kind === k)?.n ?? 0]));
        let applied = 0, stale = 0, capped = 0;
        for (const r of recs) {
          const existing = await tx.select({ u: walletData.updatedAt, deleted: walletData.deleted }).from(walletData).where(and(eq(walletData.owner, owner), eq(walletData.kind, r.kind), eq(walletData.id, r.id))).limit(1);
          if (!existing.length && r.data) {
            if (live[r.kind] >= MAX_ROWS_PER_KIND[r.kind]) { capped++; continue; }
            live[r.kind]++;
          }
          const res = await tx.insert(walletData).values({ owner, kind: r.kind, id: r.id, data: r.data, updatedAt: r.u, syncedAt: now, deleted: r.data === null })
            .onConflictDoUpdate({ target: [walletData.owner, walletData.kind, walletData.id], set: { data: r.data, updatedAt: r.u, syncedAt: now, deleted: r.data === null }, setWhere: sql`${walletData.updatedAt} <= ${r.u}` })
            .returning({ id: walletData.id });
          if (res.length) applied++; else stale++;
        }
        return { applied, stale, capped };
      });
    },
  };
  return _s;
}
export function _setWalletDataStore(s: WalletDataStore | null) { _s = s; }
