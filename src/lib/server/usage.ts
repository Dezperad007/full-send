import "server-only";
import { createHmac } from "node:crypto";
import { gte, sql } from "drizzle-orm";
import { usageDaily, usageSeen } from "@/db/schema";
import { privateConfig } from "@/config/private-config";
import { isIgnoredWallet } from "@/lib/server/referral-attribution";
import {
  successesFromHistory, usageDay, usageLifetimeDay, type UsageMetric, type UsageSuccess,
} from "@/features/app/lib/usage";
import type { CleanRecord } from "@/features/app/lib/wallet-sync-schema";

/** Named test wallet from the owner, plus prefix/suffix shapes already used for referral ignore. Compared by HMAC, never stored. */
const NAMED_EXCLUDED = ["0xaf3ef1251132c81deca221561b8e07c78fe4a146"] as const;

export function usageHash(secret: string, value: string): string {
  return createHmac("sha256", secret).update("usage:" + value.toLowerCase()).digest("hex");
}

export function isUsageExcluded(address: string, secret: string): boolean {
  const w = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(w)) return true;
  if (isIgnoredWallet(w)) return true;
  if (w.startsWith("0xe5a1")) return true;
  const h = usageHash(secret, w);
  return NAMED_EXCLUDED.some((a) => usageHash(secret, a) === h);
}

export type UsageStore = {
  bump(day: string, metric: UsageMetric, n?: number): Promise<void>;
  /** Returns true if this (kind, day, hash) was new. */
  claim(kind: string, day: string, hash: string): Promise<boolean>;
  totals(): Promise<Record<string, number>>;
  lastDays(fromDay: string): Promise<Array<{ day: string; metric: string; count: number }>>;
};

export function memoryUsageStore(): UsageStore {
  const daily = new Map<string, number>();
  const seen = new Set<string>();
  const key = (d: string, m: string) => `${d}|${m}`;
  return {
    async bump(day, metric, n = 1) { daily.set(key(day, metric), (daily.get(key(day, metric)) ?? 0) + n); },
    async claim(kind, day, hash) {
      const k = `${kind}|${day}|${hash}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    },
    async totals() {
      const out: Record<string, number> = {};
      for (const [k, n] of daily) { const m = k.split("|")[1]!; out[m] = (out[m] ?? 0) + n; }
      return out;
    },
    async lastDays(fromDay) {
      const rows: Array<{ day: string; metric: string; count: number }> = [];
      for (const [k, n] of daily) {
        const [day, metric] = k.split("|") as [string, string];
        if (day >= fromDay) rows.push({ day, metric, count: n });
      }
      return rows.sort((a, b) => b.day.localeCompare(a.day) || a.metric.localeCompare(b.metric));
    },
  };
}

let _s: UsageStore | null = null;
export async function getUsageStore(): Promise<UsageStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async bump(day, metric, n = 1) {
      await db.insert(usageDaily).values({ day, metric, count: n }).onConflictDoUpdate({
        target: [usageDaily.day, usageDaily.metric],
        set: { count: sql`${usageDaily.count} + ${n}` },
      });
    },
    async claim(kind, day, hash) {
      const ins = await db.insert(usageSeen).values({ kind, day, hash }).onConflictDoNothing().returning({ h: usageSeen.hash });
      return ins.length > 0;
    },
    async totals() {
      const rows = await db.select({ metric: usageDaily.metric, n: sql<number>`sum(${usageDaily.count})::int` }).from(usageDaily).groupBy(usageDaily.metric);
      return Object.fromEntries(rows.map((r) => [r.metric, Number(r.n)]));
    },
    async lastDays(fromDay) {
      const rows = await db.select().from(usageDaily).where(gte(usageDaily.day, fromDay));
      return rows.map((r) => ({ day: String(r.day), metric: r.metric, count: r.count })).sort((a, b) => b.day.localeCompare(a.day) || a.metric.localeCompare(b.metric));
    },
  };
  return _s;
}
export function _setUsageStore(s: UsageStore | null) { _s = s; }

function secret(): string {
  return privateConfig.sessionSecret;
}

export async function recordClientMetric(metric: UsageMetric, now = Date.now()): Promise<boolean> {
  if (metric !== "pwa_install" && metric !== "app_open_standalone") return false;
  const store = await getUsageStore();
  if (!store) return false;
  await store.bump(usageDay(now), metric);
  return true;
}

export async function recordSigninUsage(address: string, now = Date.now()): Promise<void> {
  try {
    const sec = secret();
    if (sec.length < 32 || isUsageExcluded(address, sec)) return;
    const store = await getUsageStore();
    if (!store) return;
    const day = usageDay(now);
    if (await store.claim("signin", day, usageHash(sec, address))) await store.bump(day, "signins_daily_unique");
  } catch { /* best-effort */ }
}

async function recordWalletTx(store: UsageStore, address: string, events: UsageSuccess[], now: number): Promise<void> {
  const sec = secret();
  if (sec.length < 32 || isUsageExcluded(address, sec)) return;
  const day = usageDay(now);
  let first = false;
  for (const e of events) {
    if (e.kind === "bridge") {
      if (await store.claim("bridge_tx", usageLifetimeDay(), usageHash(sec, e.txHash))) {
        await store.bump(day, "bridges_landed");
        first = true;
      }
    } else if (await store.claim("send_tx", usageLifetimeDay(), usageHash(sec, e.txHash))) {
      await store.bump(day, "sends_success");
      first = true;
    }
  }
  if (first && await store.claim("first_send", usageLifetimeDay(), usageHash(sec, address))) await store.bump(day, "first_send");
}

/** Cron / track watcher: a send confirmed or a bridge landed. */
export async function recordTrackUsage(owner: string, ev: { outcome: "close" | "landed"; hash: string }, now = Date.now()): Promise<void> {
  try {
    const store = await getUsageStore();
    if (!store) return;
    await recordWalletTx(store, owner, [{ kind: ev.outcome === "landed" ? "bridge" : "send", txHash: ev.hash }], now);
  } catch { /* best-effort */ }
}

/** History sync: successful legs the device just uploaded. */
export async function recordHistoryUsage(owner: string, records: CleanRecord[], now = Date.now()): Promise<void> {
  try {
    const events = successesFromHistory(records);
    if (!events.length) return;
    const store = await getUsageStore();
    if (!store) return;
    await recordWalletTx(store, owner, events, now);
  } catch { /* best-effort */ }
}

export async function usageReport(now = Date.now()): Promise<{ timezone: string; totals: Record<string, number>; last30: Array<{ day: string; metric: string; count: number }> }> {
  const store = await getUsageStore();
  const empty = { timezone: "America/New_York", totals: {} as Record<string, number>, last30: [] as Array<{ day: string; metric: string; count: number }> };
  if (!store) return empty;
  const from = usageDay(now - 30 * 24 * 3600_000);
  const [totals, last30] = await Promise.all([store.totals(), store.lastDays(from)]);
  for (const m of ["pwa_install", "app_open_standalone", "first_send", "sends_success", "bridges_landed", "signins_daily_unique"]) if (totals[m] == null) totals[m] = 0;
  return { timezone: "America/New_York", totals, last30 };
}

