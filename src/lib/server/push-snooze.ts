import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { pushSnoozes } from "@/db/schema";

export const SNOOZE_MS = 60 * 60 * 1000;
const TOKEN_TTL_MS = 36 * 60 * 60 * 1000;
const mac = (secret: string, body: string) => createHmac("sha256", secret).update("snooze:" + body).digest("base64url");

/** Token the Snooze button sends back. Bound to one device endpoint and expires; it can only schedule one more nudge. */
export function issueSnoozeToken(secret: string, endpoint: string, now = Date.now()): string {
  const exp = now + TOKEN_TTL_MS;
  const body = `${exp}.${createHmac("sha256", secret).update(endpoint).digest("base64url").slice(0, 22)}`;
  return `${body}.${mac(secret, body)}`;
}

export function checkSnoozeToken(secret: string, endpoint: string, token: string, now = Date.now()): boolean {
  if (secret.length < 32) return false;
  const [exp, ep, sig] = token.split(".");
  if (!exp || !ep || !sig) return false;
  const body = `${exp}.${ep}`;
  const want = Buffer.from(mac(secret, body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  if (!(Number(exp) > now)) return false;
  return ep === createHmac("sha256", secret).update(endpoint).digest("base64url").slice(0, 22);
}

export type Snooze = { endpoint: string; owner: string; dueAt: number; kind: string };
export interface SnoozeStore {
  set(s: Snooze): Promise<void>;
  /** Remove and return snoozes that are now due (each returned once). */
  takeDue(now: number, limit: number): Promise<Snooze[]>;
}

export function memorySnoozeStore(): SnoozeStore {
  const m = new Map<string, Snooze>();
  return {
    async set(s) { m.set(s.endpoint, s); },
    async takeDue(now, limit) {
      const out = [...m.values()].filter((s) => s.dueAt <= now).slice(0, limit);
      for (const s of out) m.delete(s.endpoint);
      return out;
    },
  };
}

let _s: SnoozeStore | null = null;
export async function getSnoozeStore(): Promise<SnoozeStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async set(s) {
      await db.insert(pushSnoozes).values(s).onConflictDoUpdate({ target: pushSnoozes.endpoint, set: { owner: s.owner, dueAt: s.dueAt, kind: s.kind } });
    },
    async takeDue(now, limit) {
      const rows = await db.select().from(pushSnoozes).where(lte(pushSnoozes.dueAt, now)).limit(limit);
      const taken: Snooze[] = [];
      for (const r of rows) {
        const del = await db.delete(pushSnoozes).where(and(eq(pushSnoozes.endpoint, r.endpoint), eq(pushSnoozes.dueAt, r.dueAt))).returning({ e: pushSnoozes.endpoint });
        if (del.length) taken.push(r);
      }
      return taken;
    },
  };
  return _s;
}
export function _setSnoozeStore(s: SnoozeStore | null) { _s = s; }
