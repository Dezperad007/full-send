/**
 * Shared API-route guards: same-origin check + per-route, per-IP rate limit.
 * Rate limits use Upstash Redis (fixed window, shared across instances) when
 * UPSTASH_REDIS_REST_URL/TOKEN are set, else a per-instance in-memory window.
 * Redis errors fail OPEN to the in-memory limiter (never take the app down).
 */
import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";

const buckets = new Map<string, number[]>();

export function clientIp(req: Request): string {
  return (
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

export function rateLimitedMemory(key: string, limit = 20, windowMs = 60_000, now = Date.now()): boolean {
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 10_000) buckets.clear();
  return arr.length > limit;
}

type Fetch = typeof fetch;
/** Upstash REST pipeline: INCR + PEXPIRE NX on a fixed-window key. Returns the count, or null on any failure. */
export async function upstashIncr(url: string, token: string, key: string, windowMs: number, f: Fetch = fetch, now = Date.now()): Promise<number | null> {
  const k = `rl:${key}:${Math.floor(now / windowMs)}`;
  try {
    const r = await f(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify([["INCR", k], ["PEXPIRE", k, String(windowMs), "NX"]]),
      signal: AbortSignal.timeout(1500),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as Array<{ result?: unknown; error?: string }>;
    const n = Number(j?.[0]?.result);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export async function rateLimited(key: string, limit = 20, windowMs = 60_000): Promise<boolean> {
  const { upstashUrl, upstashToken } = privateConfig;
  if (upstashUrl && upstashToken) {
    const n = await upstashIncr(upstashUrl, upstashToken, key, windowMs);
    if (n !== null) return n > limit;
  }
  return rateLimitedMemory(key, limit, windowMs);
}

export function rateLimitBackend(): "upstash" | "memory" {
  return privateConfig.upstashUrl && privateConfig.upstashToken ? "upstash" : "memory";
}

/** Browser requests from another site are rejected. Non-browser callers still hit the rate limit. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const o = new URL(origin);
      const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
      return o.host === host;
    } catch {
      return false;
    }
  }
  const site = req.headers.get("sec-fetch-site");
  return !site || site === "same-origin" || site === "none";
}

/** Returns an error response if the request should be refused, else null. */
export async function guard(req: Request, route: string, limit: number): Promise<NextResponse | null> {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (await rateLimited(`${route}:${clientIp(req)}`, limit)) {
    return NextResponse.json({ error: "Too many requests — try again in a minute" }, { status: 429, headers: { "retry-after": "60" } });
  }
  return null;
}

export function _resetRateLimits() {
  buckets.clear();
}
