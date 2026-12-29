import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sessionMessage } from "@/features/app/lib/session-message";
import { getAuthStore } from "@/lib/server/auth-store";

export { sessionMessage };

/**
 * Wallet sessions (SIWE-lite):
 *   1. GET  /api/auth/nonce   → HMAC-signed, 5-minute, single-use nonce
 *   2. user signs `sessionMessage(...)` in their wallet (no tx, no gas)
 *   3. POST /api/auth/session → verifies the signature (EOA, ERC-1271, ERC-6492)
 *      and returns a 7-day HMAC bearer token bound to the address and session version.
 *      Automatic sends and Fast DCA need a separate EIP-712 plan signature.
 */

export const SESSION_TTL = 7 * 24 * 3600;
const NONCE_TTL = 5 * 60;

function mac(secret: string, data: string) {
  return createHmac("sha256", secret).update(data).digest("base64url");
}
function safeEq(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function issueNonce(secret: string, now = Date.now()): string {
  const body = `${Math.floor(now / 1000)}.${randomBytes(12).toString("base64url")}`;
  return `${body}.${mac(secret, "nonce:" + body)}`;
}

export function checkNonce(secret: string, nonce: string, now = Date.now()): boolean {
  const parts = nonce.split(".");
  if (parts.length !== 3) return false;
  const body = `${parts[0]}.${parts[1]}`;
  if (!safeEq(parts[2], mac(secret, "nonce:" + body))) return false;
  const age = Math.floor(now / 1000) - Number(parts[0]);
  return age >= 0 && age <= NONCE_TTL;
}

export function nonceExpiresAt(now = Date.now()): number {
  return now + NONCE_TTL * 1000;
}

/** `address.expiry.mac` (legacy v0) or `address.expiry.version.mac`. */
export function issueSession(secret: string, address: string, now = Date.now(), version = 0): string {
  const exp = Math.floor(now / 1000) + SESSION_TTL;
  const body = version > 0
    ? `${address.toLowerCase()}.${exp}.${version}`
    : `${address.toLowerCase()}.${exp}`;
  return `${body}.${mac(secret, "sess:" + body)}`;
}

export type ParsedSession = { address: string; expiresAt: number; version: number };

export function parseSession(secret: string, token: string | undefined | null, now = Date.now()): ParsedSession | null {
  if (!token || secret.length < 32) return null;
  const parts = token.split(".");
  if (parts.length !== 3 && parts.length !== 4) return null;
  if (!/^0x[0-9a-f]{40}$/.test(parts[0])) return null;
  const version = parts.length === 4 ? Number(parts[2]) : 0;
  if (!Number.isInteger(version) || version < 0) return null;
  const body = parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}` : `${parts[0]}.${parts[1]}`;
  const macPart = parts[parts.length - 1];
  if (!safeEq(macPart, mac(secret, "sess:" + body))) return null;
  const expiresAt = Number(parts[1]);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(now / 1000)) return null;
  return { address: parts[0], expiresAt, version };
}

/** Returns the lowercase address if the token HMAC and expiry are valid. Does not check revocation. */
export function readSession(secret: string, token: string | undefined | null, now = Date.now()): string | null {
  return parseSession(secret, token, now)?.address ?? null;
}

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

/** Address of the signed-in wallet, or null. Rejects revoked session versions. */
export async function sessionAddress(req: Request, secret: string): Promise<string | null> {
  const parsed = parseSession(secret, bearer(req));
  if (!parsed) return null;
  const current = await (await getAuthStore()).version(parsed.address);
  if (parsed.version < current) return null;
  return parsed.address;
}

export async function mintSession(secret: string, address: string, now = Date.now()): Promise<string> {
  const version = await (await getAuthStore()).version(address);
  return issueSession(secret, address, now, version);
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Constant-time compare. */
export function cronAuthorized(req: Request, secret: string): boolean {
  if (secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
