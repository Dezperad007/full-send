import "server-only";
import { eq } from "drizzle-orm";
import { handoff } from "@/db/schema";
import type { Handoff } from "@/features/app/lib/handoff";

export interface HandoffStore {
  put(owner: string, h: Handoff, expiresAt: number): Promise<void>;
  get(owner: string, now?: number): Promise<Handoff | null>;
  del(owner: string): Promise<void>;
}

export function memoryHandoffStore(): HandoffStore {
  const m = new Map<string, { h: Handoff; exp: number }>();
  return {
    async put(o, h, exp) { m.set(o, { h, exp }); },
    async get(o, now = Date.now()) { const r = m.get(o); return r && r.exp > now ? r.h : null; },
    async del(o) { m.delete(o); },
  };
}

let _s: HandoffStore | null = null;
export async function getHandoffStore(): Promise<HandoffStore> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return (_s = memoryHandoffStore());
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async put(owner, h, expiresAt) {
      await db.insert(handoff).values({ owner, payload: h, expiresAt }).onConflictDoUpdate({ target: handoff.owner, set: { payload: h, expiresAt, createdAt: new Date() } });
    },
    async get(owner, now = Date.now()) {
      const [r] = await db.select().from(handoff).where(eq(handoff.owner, owner)).limit(1);
      return r && r.expiresAt > now ? (r.payload as Handoff) : null;
    },
    async del(owner) { await db.delete(handoff).where(eq(handoff.owner, owner)); },
  };
  return _s;
}
export function _setHandoffStore(s: HandoffStore | null) { _s = s; }
