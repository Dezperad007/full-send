import "server-only";
import { and, eq, lte, sql } from "drizzle-orm";
import { dcaPlans, dcaRuns } from "@/db/schema";
import { MAX_DCA_PLANS_PER_OWNER } from "@/features/app/lib/dca";

export type DcaPlanRow = typeof dcaPlans.$inferSelect;
export type NewDcaPlan = typeof dcaPlans.$inferInsert;
export type DcaRunRow = typeof dcaRuns.$inferSelect;
export type NewDcaRun = typeof dcaRuns.$inferInsert;

export interface DcaStore {
  list(owner: string): Promise<DcaPlanRow[]>;
  get(id: string): Promise<DcaPlanRow | null>;
  insert(row: NewDcaPlan): Promise<void>;
  update(id: string, patch: Partial<DcaPlanRow>): Promise<void>;
  /**
   * Record a finished run. Counters always update; status changes only while the
   * row is still `active`, so a pause/cancel/revoke made mid-run is kept.
   */
  finish(id: string, patch: { runs?: number; spent?: string; lastTx?: string | null; lastError?: string | null; status?: string }): Promise<void>;
  due(now: number, limit: number): Promise<DcaPlanRow[]>;
  listActiveCow(limit: number): Promise<DcaPlanRow[]>;
  /** Atomic compare-and-set on nextRunAt: true only for the caller that wins this slice. */
  claim(id: string, expectedNextRunAt: number, patch: Partial<DcaPlanRow>): Promise<boolean>;
  addRun(row: NewDcaRun): Promise<void>;
  listRuns(planId: string, limit?: number): Promise<DcaRunRow[]>;
}

const defaults = {
  label: "",
  runs: 0,
  spent: "0",
  minBuyAmount: "0",
  status: "active",
  lastTx: null,
  lastError: null,
  delegated: false,
  cowSalt: null,
  cowShed: null,
  cowOrderHash: null,
  cowSetupTx: null,
  cowSeenParts: 0,
  lastDigestAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} as const;

export function memoryDcaStore(): DcaStore {
  const rows = new Map<string, DcaPlanRow>();
  const runs: DcaRunRow[] = [];
  return {
    async list(owner) { return [...rows.values()].filter((r) => r.owner === owner); },
    async get(id) { return rows.get(id) ?? null; },
    async insert(row) { rows.set(row.id, { ...defaults, ...row } as DcaPlanRow); },
    async update(id, patch) { const r = rows.get(id); if (r) rows.set(id, { ...r, ...patch, updatedAt: new Date() }); },
    async finish(id, patch) {
      const r = rows.get(id);
      if (!r) return;
      const status = patch.status != null && r.status === "active" ? patch.status : r.status;
      rows.set(id, { ...r, ...patch, status, updatedAt: new Date() });
    },
    async claim(id, expected, patch) {
      const r = rows.get(id);
      if (!r || r.status !== "active" || r.nextRunAt !== expected) return false;
      rows.set(id, { ...r, ...patch, updatedAt: new Date() });
      return true;
    },
    async due(now, limit) {
      return [...rows.values()].filter((r) => r.engine === "privy" && r.status === "active" && r.nextRunAt <= now).slice(0, limit);
    },
    async listActiveCow(limit) {
      return [...rows.values()].filter((r) => r.engine === "cow" && (r.status === "active" || r.status === "paused")).slice(0, limit);
    },
    async addRun(row) { runs.push({ buyAmount: null, tx: null, error: null, ...row } as DcaRunRow); },
    async listRuns(planId, limit = 50) { return runs.filter((r) => r.planId === planId).slice(-limit); },
  };
}

let _store: DcaStore | null = null;

export async function getDcaStore(): Promise<DcaStore | null> {
  if (_store) return _store;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _store = {
    async list(owner) { return db.select().from(dcaPlans).where(eq(dcaPlans.owner, owner)).limit(MAX_DCA_PLANS_PER_OWNER * 2); },
    async get(id) { return (await db.select().from(dcaPlans).where(eq(dcaPlans.id, id)).limit(1))[0] ?? null; },
    async insert(row) { await db.insert(dcaPlans).values(row); },
    async update(id, patch) { await db.update(dcaPlans).set({ ...patch, updatedAt: new Date() }).where(eq(dcaPlans.id, id)); },
    async finish(id, patch) {
      const { status, ...rest } = patch;
      await db.update(dcaPlans).set({
        ...rest,
        ...(status != null ? { status: sql`CASE WHEN ${dcaPlans.status} = 'active' THEN ${status} ELSE ${dcaPlans.status} END` } : {}),
        updatedAt: new Date(),
      }).where(eq(dcaPlans.id, id));
    },
    async claim(id, expected, patch) {
      const r = await db.update(dcaPlans).set({ ...patch, updatedAt: new Date() }).where(and(eq(dcaPlans.id, id), eq(dcaPlans.status, "active"), eq(dcaPlans.nextRunAt, expected))).returning({ id: dcaPlans.id });
      return r.length === 1;
    },
    async due(now, limit) {
      return db.select().from(dcaPlans).where(and(eq(dcaPlans.engine, "privy"), eq(dcaPlans.status, "active"), lte(dcaPlans.nextRunAt, now))).limit(limit);
    },
    async listActiveCow(limit) {
      return db.select().from(dcaPlans).where(and(eq(dcaPlans.engine, "cow"), eq(dcaPlans.status, "active"))).limit(limit);
    },
    async addRun(row) { await db.insert(dcaRuns).values(row); },
    async listRuns(planId, limit = 50) { return db.select().from(dcaRuns).where(eq(dcaRuns.planId, planId)).limit(limit); },
  };
  return _store;
}

export function _setDcaStore(s: DcaStore | null) { _store = s; }

export function publicDcaPlan(r: DcaPlanRow) {
  return r;
}
