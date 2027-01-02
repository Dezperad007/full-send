import "server-only";
import { and, eq, gt, isNotNull, lte, sql } from "drizzle-orm";
import { schedules } from "@/db/schema";

export type ScheduleRow = typeof schedules.$inferSelect;
export type NewSchedule = typeof schedules.$inferInsert;

export interface ScheduleStore {
  list(owner: string): Promise<ScheduleRow[]>;
  get(id: string): Promise<ScheduleRow | null>;
  insert(row: NewSchedule): Promise<void>;
  update(id: string, patch: Partial<ScheduleRow>): Promise<void>;
  /**
   * Record a finished Auto-send run. Counters always update; status changes only
   * while the row is still `active`, so pause/revoke made mid-run is kept.
   */
  finish(id: string, patch: { runs?: number; spent?: string; lastTx?: string | null; lastError?: string | null; status?: string }): Promise<void>;
  due(now: number, limit: number): Promise<ScheduleRow[]>;
  dueDelegated(now: number, limit: number): Promise<ScheduleRow[]>;
  /** Active schedules whose next run falls in (from, to] — used for the "due in about an hour" heads-up. */
  upcoming(from: number, to: number, limit: number): Promise<ScheduleRow[]>;
  /** Reminder schedules that have been due since `before` (ms) and still need a review. */
  listWaiting(before: number, limit: number): Promise<ScheduleRow[]>;
  /** Atomic compare-and-set on nextRunAt: true only for the one caller that wins this run (overlapping schedulers). */
  claim(id: string, expectedNextRunAt: number, patch: Partial<ScheduleRow>): Promise<boolean>;
}

/** Active legs per owner (a 10-person crew schedule = 10 legs). */
export const MAX_SCHEDULES_PER_OWNER = 100;

export function memoryStore(): ScheduleStore {
  const rows = new Map<string, ScheduleRow>();
  return {
    async list(owner) { return [...rows.values()].filter((r) => r.owner === owner); },
    async get(id) { return rows.get(id) ?? null; },
    async insert(row) {
      rows.set(row.id, { label: "", recipientLabel: "", groupId: null, groupLabel: null, updatedAt: new Date(), permission: null, status: "active", runs: 0, maxRuns: null, totalCap: null, spent: "0", delegated: false, dueSince: null, lastTx: null, lastError: null, createdAt: new Date(), ...row } as ScheduleRow);
    },
    async update(id, patch) { const r = rows.get(id); if (r) rows.set(id, { ...r, ...patch }); },
    async finish(id, patch) {
      const r = rows.get(id);
      if (!r) return;
      const status = patch.status != null && r.status === "active" ? patch.status : r.status;
      rows.set(id, { ...r, ...patch, status });
    },
    async claim(id, expected, patch) { const r = rows.get(id); if (!r || r.status !== "active" || r.nextRunAt !== expected) return false; rows.set(id, { ...r, ...patch }); return true; },
    async due(now, limit) { return [...rows.values()].filter((r) => r.status === "active" && r.nextRunAt <= now).slice(0, limit); },
    async dueDelegated(now, limit) { return [...rows.values()].filter((r) => r.mode === "delegated" && r.status === "active" && r.nextRunAt <= now).slice(0, limit); },
    async upcoming(from, to, limit) { return [...rows.values()].filter((r) => r.status === "active" && r.nextRunAt > from && r.nextRunAt <= to).slice(0, limit); },
    async listWaiting(before, limit) { return [...rows.values()].filter((r) => r.mode === "reminder" && r.status === "active" && r.dueSince != null && r.dueSince <= before).slice(0, limit); },
  };
}

let _store: ScheduleStore | null = null;

export async function getStore(): Promise<ScheduleStore | null> {
  if (_store) return _store;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _store = {
    async list(owner) { return db.select().from(schedules).where(eq(schedules.owner, owner)).limit(MAX_SCHEDULES_PER_OWNER * 2); },
    async get(id) { return (await db.select().from(schedules).where(eq(schedules.id, id)).limit(1))[0] ?? null; },
    async insert(row) { await db.insert(schedules).values(row); },
    async update(id, patch) { await db.update(schedules).set(patch).where(eq(schedules.id, id)); },
    async finish(id, patch) {
      const { status, ...rest } = patch;
      await db.update(schedules).set({
        ...rest,
        ...(status != null ? { status: sql`CASE WHEN ${schedules.status} = 'active' THEN ${status} ELSE ${schedules.status} END` } : {}),
      }).where(eq(schedules.id, id));
    },
    async claim(id, expected, patch) {
      const r = await db.update(schedules).set(patch).where(and(eq(schedules.id, id), eq(schedules.status, "active"), eq(schedules.nextRunAt, expected))).returning({ id: schedules.id });
      return r.length === 1;
    },
    async due(now, limit) { return db.select().from(schedules).where(and(eq(schedules.status, "active"), lte(schedules.nextRunAt, now))).limit(limit); },
    async dueDelegated(now, limit) { return db.select().from(schedules).where(and(eq(schedules.mode, "delegated"), eq(schedules.status, "active"), lte(schedules.nextRunAt, now))).limit(limit); },
    async upcoming(from, to, limit) { return db.select().from(schedules).where(and(eq(schedules.status, "active"), gt(schedules.nextRunAt, from), lte(schedules.nextRunAt, to))).limit(limit); },
    async listWaiting(before, limit) { return db.select().from(schedules).where(and(eq(schedules.mode, "reminder"), eq(schedules.status, "active"), isNotNull(schedules.dueSince), lte(schedules.dueSince, before))).limit(limit); },
  };
  return _store;
}

/** Test hook */
export function _setStore(s: ScheduleStore | null) { _store = s; }

/** Strip anything the client doesn't need (signature stays server-side). */
export function publicRow(r: ScheduleRow) {
  const { permission, ...rest } = r;
  return { ...rest, hasPermission: !!permission, permissionData: (permission as { data?: unknown } | null)?.data ?? null };
}
