import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { autopayRuns } from "@/db/schema";

export type AutopayRun = typeof autopayRuns.$inferSelect;
export type NewAutopayRun = typeof autopayRuns.$inferInsert;
export const MAX_RUNS_PER_OWNER = 200;

export interface AutopayRunStore {
  add(r: NewAutopayRun): Promise<void>;
  list(owner: string, limit: number): Promise<AutopayRun[]>;
}

export function memoryRunStore(): AutopayRunStore {
  const rows: AutopayRun[] = [];
  return {
    async add(r) { rows.push({ label: "", symbol: "", decimals: 18, tx: null, spendTx: null, error: null, ...r }); },
    async list(owner, limit) { return rows.filter((r) => r.owner === owner).sort((a, b) => b.at - a.at).slice(0, limit); },
  };
}

let _s: AutopayRunStore | null = null;
export async function getRunStore(): Promise<AutopayRunStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async add(r) {
      await db.insert(autopayRuns).values(r);
      // Keep the table small: trim this wallet to its newest MAX_RUNS_PER_OWNER rows.
      await db.execute(sql`delete from si_autopay_runs where owner = ${r.owner} and id not in (select id from si_autopay_runs where owner = ${r.owner} order by at desc limit ${MAX_RUNS_PER_OWNER})`);
    },
    async list(owner, limit) { return db.select().from(autopayRuns).where(eq(autopayRuns.owner, owner)).orderBy(desc(autopayRuns.at)).limit(limit); },
  };
  return _s;
}
export function _setRunStore(s: AutopayRunStore | null) { _s = s; }

/** What the app shows. Never includes keys; tx hashes are public chain data. */
export function publicRun(r: AutopayRun) {
  return { id: r.id, scheduleId: r.scheduleId, label: r.label, chainId: r.chainId, symbol: r.symbol, decimals: r.decimals, amount: r.amount, recipient: r.recipient, status: r.status, tx: r.tx, error: r.error, at: r.at };
}
