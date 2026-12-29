import "server-only";
import { and, eq } from "drizzle-orm";
import { alertMarks } from "@/db/schema";

export interface MarkStore {
  get(owner: string, kind: string, key: string): Promise<number | null>;
  set(owner: string, kind: string, key: string, at: number): Promise<void>;
}

export function memoryMarkStore(): MarkStore {
  const m = new Map<string, number>();
  const k = (o: string, kind: string, key: string) => `${o}:${kind}:${key}`;
  return {
    async get(o, kind, key) { return m.get(k(o, kind, key)) ?? null; },
    async set(o, kind, key, at) { m.set(k(o, kind, key), at); },
  };
}

let _s: MarkStore | null = null;
export async function getMarkStore(): Promise<MarkStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async get(owner, kind, key) {
      const r = (await db.select({ at: alertMarks.at }).from(alertMarks).where(and(eq(alertMarks.owner, owner.toLowerCase()), eq(alertMarks.kind, kind), eq(alertMarks.key, key))).limit(1))[0];
      return r?.at ?? null;
    },
    async set(owner, kind, key, at) {
      const o = owner.toLowerCase();
      await db.insert(alertMarks).values({ owner: o, kind, key, at }).onConflictDoUpdate({ target: [alertMarks.owner, alertMarks.kind, alertMarks.key], set: { at } });
    },
  };
  return _s;
}
export function _setMarkStore(s: MarkStore | null) { _s = s; }

/** True when this mark is missing or older than `windowMs`. Records `now` when allowed. */
export async function takeMark(store: MarkStore, owner: string, kind: string, key: string, now: number, windowMs: number): Promise<boolean> {
  const prev = await store.get(owner, kind, key);
  if (prev != null && now - prev < windowMs) return false;
  await store.set(owner, kind, key, now);
  return true;
}

/** One-shot: true only the first time. */
export async function takeOnce(store: MarkStore, owner: string, kind: string, key: string, now: number): Promise<boolean> {
  const prev = await store.get(owner, kind, key);
  if (prev != null) return false;
  await store.set(owner, kind, key, now);
  return true;
}
