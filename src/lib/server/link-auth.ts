import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { isAddress } from "viem";
import { clientEnv } from "@/config/client-env";
import { privateConfig } from "@/config/private-config";
import { farcasterAddresses } from "@/lib/server/farcaster-addresses";

/**
 * v3.38 silent sign-in. The user already proved who they are to Privy (or to their Farcaster client), so no wallet
 * signature is needed: we verify that proof SERVER-SIDE, work out which wallets belong to that identity, and only
 * then mint the usual wallet-bound session for one of THOSE wallets. The wallet always comes from the verified
 * proof's own wallet list — never from the request alone.
 *
 *   privy     Privy access token (ES256 JWT, verified against the app's JWKS, issuer privy.io, audience = app id)
 *             → user id → linked wallets from Privy's users API (app secret, server only).
 *   farcaster Quick Auth token (JWT verified against auth.farcaster.xyz JWKS, audience = this host) → FID
 *             → the wallets verified on that FID.
 */
export type LinkKind = "privy" | "farcaster";
export type LinkProof = { subject: string; wallets: string[] };
export type LinkVerifiers = {
  privy(token: string): Promise<LinkProof | null>;
  farcaster(token: string, domain: string): Promise<LinkProof | null>;
};

const PRIVY_ISSUER = "privy.io";
const FC_ORIGIN = "https://auth.farcaster.xyz";

/** Verifies a Privy-issued JWT. `keys` is injectable so tests can use a local key; production passes the app's remote JWKS. */
export async function verifyPrivyJwt(token: string, appId: string, keys: JWTVerifyGetKey): Promise<{ userId: string } | null> {
  if (!appId) return null;
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: PRIVY_ISSUER, audience: appId, algorithms: ["ES256"], typ: "JWT" });
    return typeof payload.sub === "string" && payload.sub.startsWith("did:privy:") ? { userId: payload.sub } : null;
  } catch {
    return null;
  }
}

export async function verifyQuickAuthJwt(token: string, domain: string, keys: JWTVerifyGetKey): Promise<{ fid: number } | null> {
  if (!domain) return null;
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: FC_ORIGIN, audience: domain });
    const fid = Number(payload.sub);
    return Number.isInteger(fid) && fid > 0 ? { fid } : null;
  } catch {
    return null;
  }
}

/** EVM wallets (embedded, linked external, smart) on a Privy user object. Frozen users get none. Pure — unit tested. */
export function walletsFromPrivyUser(user: unknown): string[] {
  const u = user as { linked_accounts?: unknown; frozen_at?: unknown } | null;
  if (!u || typeof u !== "object" || !Array.isArray(u.linked_accounts) || (typeof u.frozen_at === "number" && u.frozen_at > 0)) return [];
  const out = new Set<string>();
  for (const a of u.linked_accounts as { type?: unknown; address?: unknown; chain_type?: unknown }[]) {
    if (!a || typeof a.address !== "string" || !isAddress(a.address, { strict: false })) continue;
    if (a.type === "smart_wallet" || (a.type === "wallet" && (a.chain_type === undefined || a.chain_type === "ethereum"))) out.add(a.address.toLowerCase());
  }
  return [...out];
}

const userCache = new Map<string, { at: number; wallets: string[] }>();
const USER_TTL = 5 * 60_000;
export function _resetLinkCache() { userCache.clear(); }

async function privyUserWallets(userId: string): Promise<string[] | null> {
  const hit = userCache.get(userId);
  if (hit && Date.now() - hit.at < USER_TTL) return hit.wallets;
  const secret = privateConfig.privyAppSecret, appId = clientEnv.privyAppId;
  if (!secret || !appId) return null;
  const r = await fetch(`https://api.privy.io/v1/users/${encodeURIComponent(userId)}`, {
    headers: { authorization: `Basic ${Buffer.from(`${appId}:${secret}`).toString("base64")}`, "privy-app-id": appId, accept: "application/json" },
    signal: AbortSignal.timeout(6_000),
  }).catch(() => null);
  if (!r?.ok) return null;
  const wallets = walletsFromPrivyUser(await r.json().catch(() => null));
  userCache.set(userId, { at: Date.now(), wallets });
  if (userCache.size > 2000) userCache.clear();
  return wallets;
}

let privyJwks: JWTVerifyGetKey | null = null;
let fcJwks: JWTVerifyGetKey | null = null;

const real: LinkVerifiers = {
  async privy(token) {
    const appId = clientEnv.privyAppId;
    if (!appId) return null;
    privyJwks ??= createRemoteJWKSet(new URL(`https://auth.privy.io/api/v1/apps/${appId}/jwks.json`), { cacheMaxAge: 3_600_000, cooldownDuration: 60_000 });
    const v = await verifyPrivyJwt(token, appId, privyJwks);
    if (!v) return null;
    const wallets = await privyUserWallets(v.userId);
    return wallets ? { subject: v.userId, wallets } : null;
  },
  async farcaster(token, domain) {
    fcJwks ??= createRemoteJWKSet(new URL(`${FC_ORIGIN}/.well-known/jwks.json`), { cacheMaxAge: 3_600_000, cooldownDuration: 60_000 });
    const v = await verifyQuickAuthJwt(token, domain, fcJwks);
    if (!v) return null;
    const a = await farcasterAddresses({ fid: v.fid }).catch(() => null);
    return a ? { subject: `fid:${v.fid}`, wallets: a.evm.map((x) => x.toLowerCase()) } : null;
  },
};

let verifiers: LinkVerifiers = real;
/** Tests only. */
export function _setLinkVerifiers(v: LinkVerifiers | null) { verifiers = v ?? real; }

export type LinkResult = { ok: true; address: string; subject: string; wallets: number } | { ok: false; status: 401 | 403 | 503; error: string };

/** Verifies the proof and returns the lowercase wallet to open a session for, only if that wallet belongs to the proven identity. */
export async function authorizeLink(p: { kind: LinkKind; token: string; address: string; domain: string }): Promise<LinkResult> {
  if (!isAddress(p.address, { strict: false })) return { ok: false, status: 401, error: "Invalid wallet" };
  const proof = p.kind === "privy" ? await verifiers.privy(p.token) : await verifiers.farcaster(p.token, p.domain);
  if (!proof) return { ok: false, status: 401, error: "Couldn't verify your sign-in" };
  const want = p.address.toLowerCase();
  if (!proof.wallets.includes(want)) return { ok: false, status: 403, error: "That wallet isn't linked to this account" };
  return { ok: true, address: want, subject: proof.subject, wallets: proof.wallets.length };
}
