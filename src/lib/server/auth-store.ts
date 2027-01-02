import "server-only";
import { createHash } from "node:crypto";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { authNonces, sessionState } from "@/db/schema";

export type NonceKind = "siwe" | "plan";

export type AuthStore = {
  putNonce(row: { id: string; kind: NonceKind; owner?: string | null; expiresAt: number }): Promise<void>;
  /** Marks a SIWE nonce used. False if missing, expired, wrong kind, or already used. */
  consumeSiwe(id: string, now: number): Promise<boolean>;
  /**
   * Plan nonce: first matching use consumes it. Later uses succeed only for the same
   * owner + payload and a recipient/plan key that has not been used yet (multi-leg Auto-send).
   */
  consumePlan(p: { id: string; owner: string; payloadHash: string; useKey: string; now: number }): Promise<boolean>;
  version(owner: string): Promise<number>;
  bumpVersion(owner: string): Promise<number>;
  /** Delete expired SIWE and plan nonces. Returns how many rows were removed. */
  deleteExpired(now: number): Promise<number>;
};

/** Append a use-key only when it is not already present. Null means the key was already used. */
export function appendUsedKey(usedKeys: string | null | undefined, useKey: string): string | null {
  const used = (usedKeys ?? "").split(",").filter(Boolean);
  if (used.includes(useKey)) return null;
  used.push(useKey);
  return used.join(",");
}

export function nonceId(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex");
}

export function payloadHash(payload: string): string {
  return createHash("sha256").update(payload).digest("hex");
}

type MemNonce = {
  kind: NonceKind;
  owner: string | null;
  expiresAt: number;
  consumedAt: number | null;
  payloadHash: string | null;
  usedKeys: string[];
};

export function memoryAuthStore(): AuthStore {
  const nonces = new Map<string, MemNonce>();
  const versions = new Map<string, number>();
  return {
    async putNonce(row) {
      nonces.set(row.id, {
        kind: row.kind,
        owner: row.owner ?? null,
        expiresAt: row.expiresAt,
        consumedAt: null,
        payloadHash: null,
        usedKeys: [],
      });
    },
    async consumeSiwe(id, now) {
      const n = nonces.get(id);
      if (!n || n.kind !== "siwe" || n.consumedAt != null || n.expiresAt < now) return false;
      n.consumedAt = now;
      return true;
    },
    async consumePlan({ id, owner, payloadHash: hash, useKey, now }) {
      const n = nonces.get(id);
      if (!n || n.kind !== "plan" || n.expiresAt < now) return false;
      if (n.owner && n.owner !== owner) return false;
      if (n.consumedAt == null) {
        n.consumedAt = now;
        n.payloadHash = hash;
        n.usedKeys = [useKey];
        n.owner = owner;
        return true;
      }
      if (n.payloadHash !== hash) return false;
      const next = appendUsedKey(n.usedKeys.join(","), useKey);
      if (next == null) return false;
      n.usedKeys = next.split(",").filter(Boolean);
      return true;
    },
    async version(owner) {
      return versions.get(owner.toLowerCase()) ?? 0;
    },
    async bumpVersion(owner) {
      const next = (versions.get(owner.toLowerCase()) ?? 0) + 1;
      versions.set(owner.toLowerCase(), next);
      return next;
    },
    async deleteExpired(now) {
      let n = 0;
      for (const [id, row] of nonces) {
        if (row.expiresAt < now) { nonces.delete(id); n++; }
      }
      return n;
    },
  };
}

let _store: AuthStore | null = null;
let _memory: AuthStore | null = null;

export async function getAuthStore(): Promise<AuthStore> {
  if (_store) return _store;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) {
    _memory ??= memoryAuthStore();
    return _memory;
  }
  const { db } = await import("@/neynar-db-sdk/db");
  _store = {
    async putNonce(row) {
      await db.insert(authNonces).values({
        id: row.id,
        kind: row.kind,
        owner: row.owner ?? null,
        expiresAt: row.expiresAt,
      }).onConflictDoNothing();
    },
    async consumeSiwe(id, now) {
      const updated = await db.update(authNonces)
        .set({ consumedAt: now })
        .where(and(eq(authNonces.id, id), eq(authNonces.kind, "siwe"), isNull(authNonces.consumedAt), sql`${authNonces.expiresAt} >= ${now}`))
        .returning({ id: authNonces.id });
      return updated.length === 1;
    },
    async consumePlan({ id, owner, payloadHash: hash, useKey, now }) {
      const rows = await db.select().from(authNonces).where(eq(authNonces.id, id)).limit(1);
      const n = rows[0];
      if (!n || n.kind !== "plan" || n.expiresAt < now) return false;
      if (n.owner && n.owner !== owner) return false;
      if (n.consumedAt == null) {
        const updated = await db.update(authNonces)
          .set({ consumedAt: now, owner, payloadHash: hash, usedKeys: useKey })
          .where(and(eq(authNonces.id, id), isNull(authNonces.consumedAt)))
          .returning({ id: authNonces.id });
        if (updated.length === 1) return true;
        // Lost the first-use race: fall through and try to append this leg atomically.
      }
      const appended = await db.update(authNonces)
        .set({ usedKeys: sql`CASE WHEN ${authNonces.usedKeys} IS NULL OR ${authNonces.usedKeys} = '' THEN ${useKey} ELSE ${authNonces.usedKeys} || ',' || ${useKey} END` })
        .where(and(
          eq(authNonces.id, id),
          eq(authNonces.kind, "plan"),
          eq(authNonces.payloadHash, hash),
          sql`${authNonces.expiresAt} >= ${now}`,
          sql`(${authNonces.owner} IS NULL OR ${authNonces.owner} = ${owner})`,
          sql`NOT (${useKey} = ANY(string_to_array(COALESCE(${authNonces.usedKeys}, ''), ',')))`,
        ))
        .returning({ id: authNonces.id });
      return appended.length === 1;
    },
    async version(owner) {
      const row = (await db.select().from(sessionState).where(eq(sessionState.owner, owner.toLowerCase())).limit(1))[0];
      return row?.version ?? 0;
    },
    async bumpVersion(owner) {
      const key = owner.toLowerCase();
      const current = await this.version(key);
      const next = current + 1;
      await db.insert(sessionState).values({ owner: key, version: next, updatedAt: new Date() })
        .onConflictDoUpdate({ target: sessionState.owner, set: { version: next, updatedAt: new Date() } });
      return next;
    },
    async deleteExpired(now) {
      const gone = await db.delete(authNonces).where(lt(authNonces.expiresAt, now)).returning({ id: authNonces.id });
      return gone.length;
    },
  };
  return _store;
}

export function _setAuthStore(s: AuthStore | null) {
  _store = s;
  if (!s) _memory = null;
}
