import "server-only";
import { eq } from "drizzle-orm";
import { z } from "@/lib/zod";
import { alertPrefs } from "@/db/schema";
import type { AlertPrefs } from "@/features/app/lib/alerts";
import { DEFAULT_ALERTS } from "@/features/app/lib/alerts";

export const alertPrefsSchema = z.object({
  received: z.boolean(),
  due: z.boolean(),
  tz: z.string().min(1).max(64),
  quietStart: z.number().int().min(0).max(23).nullable(),
  quietEnd: z.number().int().min(0).max(23).nullable(),
  minAmount: z.string().regex(/^\d+(\.\d+)?$/).max(20),
  fid: z.number().int().positive().nullable(),
  bridgeLanded: z.boolean().optional(),
  failedStuck: z.boolean().optional(),
  bigIncoming: z.union([z.string().regex(/^\d+(\.\d+)?$/).max(12), z.literal(""), z.null()]).optional(),
  dca: z.boolean().optional(),
  autoSend: z.boolean().optional(),
  txConfirmed: z.boolean().optional(),
  earnConfirmed: z.boolean().optional(),
});

export interface AlertStore {
  get(owner: string): Promise<AlertPrefs | null>;
  upsert(p: AlertPrefs): Promise<void>;
  listReceived(limit: number): Promise<AlertPrefs[]>;
  bumpCursor(owner: string, cursorMs: number): Promise<void>;
}

export function memoryAlertStore(): AlertStore {
  const m = new Map<string, AlertPrefs>();
  return {
    async get(o) { return m.get(o.toLowerCase()) ?? null; },
    async upsert(p) { m.set(p.owner.toLowerCase(), { ...p, owner: p.owner.toLowerCase() }); },
    async listReceived(limit) { return [...m.values()].filter((p) => p.received).slice(0, limit); },
    async bumpCursor(o, c) { const p = m.get(o.toLowerCase()); if (p) m.set(o.toLowerCase(), { ...p, cursorMs: c, updatedAt: Date.now() }); },
  };
}

const row = (r: typeof alertPrefs.$inferSelect): AlertPrefs => ({
  owner: r.owner, received: r.received, due: r.due, tz: r.tz, quietStart: r.quietStart, quietEnd: r.quietEnd,
  minAmount: r.minAmount, cursorMs: r.cursorMs, fid: r.fid,
  bridgeLanded: r.bridgeLanded !== false, failedStuck: r.failedStuck !== false, bigIncoming: r.bigIncoming ?? null,
  dca: r.dca !== false, autoSend: r.autoSend !== false, txConfirmed: !!r.txConfirmed, earnConfirmed: !!r.earnConfirmed,
  updatedAt: r.updatedAt.getTime(),
});

let _s: AlertStore | null = null;
export async function getAlertStore(): Promise<AlertStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async get(owner) {
      const r = (await db.select().from(alertPrefs).where(eq(alertPrefs.owner, owner.toLowerCase())).limit(1))[0];
      return r ? row(r) : null;
    },
    async upsert(p) {
      const v = {
        owner: p.owner.toLowerCase(), received: p.received, due: p.due, tz: p.tz, quietStart: p.quietStart, quietEnd: p.quietEnd,
        minAmount: p.minAmount, cursorMs: p.cursorMs, fid: p.fid, bridgeLanded: p.bridgeLanded !== false, failedStuck: p.failedStuck !== false,
        bigIncoming: p.bigIncoming || null, dca: p.dca !== false, autoSend: p.autoSend !== false, txConfirmed: !!p.txConfirmed,
        earnConfirmed: !!p.earnConfirmed, updatedAt: new Date(p.updatedAt),
      };
      await db.insert(alertPrefs).values(v).onConflictDoUpdate({
        target: alertPrefs.owner,
        set: {
          received: v.received, due: v.due, tz: v.tz, quietStart: v.quietStart, quietEnd: v.quietEnd, minAmount: v.minAmount,
          cursorMs: v.cursorMs, fid: v.fid, bridgeLanded: v.bridgeLanded, failedStuck: v.failedStuck, bigIncoming: v.bigIncoming,
          dca: v.dca, autoSend: v.autoSend, txConfirmed: v.txConfirmed, earnConfirmed: v.earnConfirmed, updatedAt: v.updatedAt,
        },
      });
    },
    async listReceived(limit) {
      return (await db.select().from(alertPrefs).where(eq(alertPrefs.received, true)).limit(limit)).map(row);
    },
    async bumpCursor(owner, cursorMs) {
      await db.update(alertPrefs).set({ cursorMs, updatedAt: new Date() }).where(eq(alertPrefs.owner, owner.toLowerCase()));
    },
  };
  return _s;
}
export function _setAlertStore(s: AlertStore | null) { _s = s; }
export { DEFAULT_ALERTS };
