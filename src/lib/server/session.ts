import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Stateless wallet sessions (SIWE-lite):
 *   1. GET  /api/auth/nonce   → HMAC-signed, 5-minute nonce
 *   2. user signs `sessionMessage(...)` in their wallet (no tx, no gas)
 *   3. POST /api/auth/session → verifies the signature (EOA, ERC-1271, ERC-6492)
 *      and returns a 14-day HMAC bearer token bound to the address
 *      (v3.35: the browser keeps it in localStorage so history/schedules sync without re-signing every day;
 *      it only opens that wallet's own synced app data and schedule reminders, never funds).
 */

export const SESSION_TTL = 14 * 24 * 3600;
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

export function sessionMessage(p: { domain: string; address: string; chainId: number; nonce: string }) {
  return [
    `${p.domain} wants you to sign in to Full Send with your wallet.`,
    `Address: ${p.address}`,
    `Purpose: sign in to sync your history, scheduled sends and contacts across your devices. This is NOT a transaction and costs no gas.`,
    `Chain ID: ${p.chainId}`,
    `Nonce: ${p.nonce}`,
  ].join("\n");
}

export function issueSession(secret: string, address: string, now = Date.now()): string {
  const body = `${address.toLowerCase()}.${Math.floor(now / 1000) + SESSION_TTL}`;
  return `${body}.${mac(secret, "sess:" + body)}`;
}

/** Returns the lowercase address if the cookie is valid. */
export function readSession(secret: string, token: string | undefined | null, now = Date.now()): string | null {
  if (!token || secret.length < 32) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !/^0x[0-9a-f]{40}$/.test(parts[0])) return null;
  const body = `${parts[0]}.${parts[1]}`;
  if (!safeEq(parts[2], mac(secret, "sess:" + body))) return null;
  if (Number(parts[1]) < Math.floor(now / 1000)) return null;
  return parts[0];
}

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

/** Address of the signed-in wallet, or null. */
export function sessionAddress(req: Request, secret: string): string | null {
  return readSession(secret, bearer(req));
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Constant-time compare. */
export function cronAuthorized(req: Request, secret: string): boolean {
  if (secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
