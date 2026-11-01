import "server-only";
import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { referrals } from "@/db/schema";

/** Deterministic, unguessable-from-address code (HMAC). Same wallet → same code, no DB needed to mint. */
export function referralCode(secret: string, address: string): string {
  return createHmac("sha256", secret).update("ref:" + address.toLowerCase()).digest("base64url").replace(/[-_]/g, "").slice(0, 10);
}
export const isCode = (c: unknown): c is string => typeof c === "string" && /^[A-Za-z0-9]{10}$/.test(c);

export interface ReferralStore {
  upsert(code: string, owner: string): Promise<void>;
  click(code: string): Promise<boolean>;
  stats(owner: string): Promise<{ code: string; clicks: number } | null>;
}

export function memoryReferralStore(): ReferralStore {
  const m = new Map<string, { owner: string; clicks: number }>();
  return {
    async upsert(code, owner) { if (!m.has(code)) m.set(code, { owner, clicks: 0 }); },
    async click(code) { const r = m.get(code); if (!r) return false; r.clicks++; return true; },
    async stats(owner) { for (const [code, r] of m) if (r.owner === owner) return { code, clicks: r.clicks }; return null; },
  };
}

let _s: ReferralStore | null = null;
export async function getReferralStore(): Promise<ReferralStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async upsert(code, owner) { await db.insert(referrals).values({ code, owner }).onConflictDoNothing(); },
    async click(code) { const r = await db.update(referrals).set({ clicks: sql`${referrals.clicks} + 1` }).where(eq(referrals.code, code)).returning({ c: referrals.code }); return r.length > 0; },
    async stats(owner) { const r = (await db.select().from(referrals).where(eq(referrals.owner, owner)).limit(1))[0]; return r ? { code: r.code, clicks: r.clicks } : null; },
  };
  return _s;
}
export function _setReferralStore(s: ReferralStore | null) { _s = s; }
