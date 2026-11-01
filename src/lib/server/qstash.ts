import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const strip = (s: string) => s.replace(/=+$/, "");

/**
 * Verify an `Upstash-Signature` JWT (HS256) against the raw body. Tries the current key, then the next key
 * (rotation). Checks iss, exp/nbf (60s skew), body hash, and optionally that `sub` targets our path.
 */
export function verifyQstash(sig: string | null, rawBody: string, keys: string[], opts: { now?: number; path?: string } = {}): boolean {
  if (!sig) return false;
  const parts = sig.split(".");
  if (parts.length !== 3) return false;
  const [h, p, s] = parts;
  const ok = keys.filter(Boolean).some((k) => {
    const want = Buffer.from(b64url(createHmac("sha256", k).update(`${h}.${p}`).digest()));
    const got = Buffer.from(strip(s));
    return want.length === got.length && timingSafeEqual(want, got);
  });
  if (!ok) return false;
  let c: { iss?: string; sub?: string; exp?: number; nbf?: number; body?: string };
  try { c = JSON.parse(Buffer.from(p, "base64url").toString("utf8")); } catch { return false; }
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (c.iss !== "Upstash") return false;
  if (typeof c.exp === "number" && now > c.exp + 60) return false;
  if (typeof c.nbf === "number" && now < c.nbf - 60) return false;
  if (strip(c.body ?? "") !== b64url(createHash("sha256").update(rawBody).digest())) return false;
  if (opts.path && c.sub) { try { if (new URL(c.sub).pathname !== opts.path) return false; } catch { return false; } }
  return true;
}
