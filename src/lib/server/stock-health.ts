import "server-only";
import { lifiHeaders } from "@/lib/server/lifi";
import { STOCKS, STOCK_MIN_RETAINED, nextStockHealth, stockKey, type StockDeployment } from "@/features/app/lib/stocks";

/**
 * v3.58 nightly stock-route check (read-only quotes; never signs or sends).
 * Each deployment must turn a $25 USDC quote into ≥90% of its value (the swap screen refuses worse).
 */
const LIFI = "https://li.quest/v1/quote";
const USDC: Record<string, { address: string; decimals: number; chainId: number | string }> = {
  ethereum: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6, chainId: 1 },
  bsc: { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18, chainId: 56 },
  solana: { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6, chainId: 1151111081099710 },
};
// Quote-only placeholder addresses: never funded, never signed for.
const DUMMY = { evm: "0x1111111111111111111111111111111111111111", sol: "5ZWj7a1f8tWkjBESHKgrLmXshuXxqeY9SYcfbshpAqPG" };

export async function quoteRetained(d: StockDeployment): Promise<number | null> {
  const u = USDC[d.chain];
  if (!u) return null;
  const q = new URL(LIFI);
  const p = { fromChain: u.chainId, toChain: u.chainId, fromToken: u.address, toToken: d.address, fromAmount: (25n * 10n ** BigInt(u.decimals)).toString(), fromAddress: d.chain === "solana" ? DUMMY.sol : DUMMY.evm, slippage: 0.01 };
  Object.entries(p).forEach(([k, v]) => q.searchParams.set(k, String(v)));
  try {
    const r = await fetch(q, { signal: AbortSignal.timeout(12_000), cache: "no-store", headers: lifiHeaders() });
    if (!r.ok) return 0;
    const j = (await r.json()) as { estimate?: { toAmountUSD?: string; fromAmountUSD?: string } };
    const from = Number(j.estimate?.fromAmountUSD ?? 25) || 25;
    return Math.max(0, Number(j.estimate?.toAmountUSD ?? 0) / from);
  } catch {
    return null; // network trouble: don't count as a failed night
  }
}

export type HealthRow = { key: string; symbol: string; fails: number; hidden: boolean; retained: number | null; lastOkAt: number | null; checkedAt: number };

async function db() {
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const [{ db }, { stockHealth }] = await Promise.all([import("@/neynar-db-sdk/db"), import("@/db/schema")]);
  return { db, stockHealth };
}

/** Hidden deployment keys (cached 10 min). Empty when there's no database. */
let cache: { at: number; keys: string[] } | null = null;
export async function hiddenStockKeys(): Promise<string[]> {
  if (cache && Date.now() - cache.at < 600_000) return cache.keys;
  try {
    const d = await db();
    if (!d) return [];
    const { eq } = await import("drizzle-orm");
    const rows = await d.db.select({ key: d.stockHealth.key }).from(d.stockHealth).where(eq(d.stockHealth.hidden, true));
    cache = { at: Date.now(), keys: rows.map((r) => r.key) };
    return cache.keys;
  } catch {
    return cache?.keys ?? [];
  }
}

/** Run every check (4 at a time) and persist the streaks. */
export async function runStockHealth(): Promise<{ checked: number; passed: number; failed: number; skipped: number; hidden: string[]; stored: boolean }> {
  const d = await db();
  const prev = new Map<string, HealthRow>();
  if (d) for (const r of await d.db.select().from(d.stockHealth)) prev.set(r.key, { ...r, retained: r.retained === null ? null : Number(r.retained) });
  const jobs = STOCKS.flatMap((s) => s.deployments.map((dep) => ({ s, dep })));
  const out: HealthRow[] = [];
  let skipped = 0, passed = 0, failed = 0;
  for (let i = 0; i < jobs.length; i += 4) {
    const part = await Promise.all(jobs.slice(i, i + 4).map(async ({ s, dep }) => ({ s, dep, r: await quoteRetained(dep) })));
    for (const { s, dep, r } of part) {
      const key = stockKey(dep);
      const p = prev.get(key) ?? null;
      if (r === null) { skipped++; if (p) out.push(p); continue; }
      const ok = r >= STOCK_MIN_RETAINED;
      if (ok) passed++; else failed++;
      const n = nextStockHealth(p, ok);
      out.push({ key, symbol: s.symbol, fails: n.fails, hidden: n.hidden, retained: Math.round(r * 1000) / 1000, lastOkAt: ok ? Date.now() : (p?.lastOkAt ?? null), checkedAt: Date.now() });
    }
  }
  if (d && out.length) {
    for (const row of out) {
      const v = { ...row, retained: row.retained === null ? null : String(row.retained) };
      await d.db.insert(d.stockHealth).values(v).onConflictDoUpdate({ target: d.stockHealth.key, set: { symbol: v.symbol, fails: v.fails, hidden: v.hidden, retained: v.retained, lastOkAt: v.lastOkAt, checkedAt: v.checkedAt } });
    }
    cache = null;
  }
  return { checked: passed + failed, passed, failed, skipped, hidden: out.filter((r) => r.hidden).map((r) => r.key), stored: !!d };
}
