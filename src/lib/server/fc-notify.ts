import "server-only";
import { publicConfig } from "@/config/public-config";
import { getFcNotifyStore } from "@/lib/server/fc-webhook";

/** Absolute mini-app URL on the canonical host. Farcaster rejects relative targetUrl values. */
export function absoluteTargetUrl(path = "/"): string {
  const origin = publicConfig.homeUrl.replace(/\/$/, "");
  if (/^https:\/\//i.test(path)) {
    try {
      const u = new URL(path);
      if (u.origin === origin) return u.toString();
    } catch { /* fall through */ }
  }
  const p = path.startsWith("/") && !path.startsWith("//") ? path : "/";
  return `${origin}${p}`;
}

export type FcSendResult = { successful: number; invalid: number; rateLimited: number };

type TokenRow = { url: string; token: string };

/** Parse a Farcaster notification POST body. A 200 with empty success lists is not a send. */
export function parseFcNotifyResponse(httpOk: boolean, body: unknown): FcSendResult {
  if (!httpOk || !body || typeof body !== "object") return { successful: 0, invalid: 0, rateLimited: 0 };
  const j = body as { successfulTokens?: unknown; invalidTokens?: unknown; rateLimitedTokens?: unknown };
  const n = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").length : 0);
  return { successful: n(j.successfulTokens), invalid: n(j.invalidTokens), rateLimited: n(j.rateLimitedTokens) };
}

export function tokensOf(body: unknown, key: "successfulTokens" | "invalidTokens" | "rateLimitedTokens"): string[] {
  if (!body || typeof body !== "object") return [];
  const v = (body as Record<string, unknown>)[key];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** Fire-and-forget Farcaster mini-app notification for a FID (uses tokens from si_fc_notify). Never throws. */
export async function notifyFid(fid: number, title: string, body: string, targetUrl = "/"): Promise<number> {
  const store = await getFcNotifyStore();
  if (!store || !Number.isInteger(fid) || fid <= 0) return 0;
  const tokens = await store.list(fid);
  const abs = absoluteTargetUrl(targetUrl);
  let sent = 0;
  await Promise.all(tokens.map(async (t: TokenRow) => {
    try {
      const r = await fetch(t.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          notificationId: crypto.randomUUID(),
          title: title.slice(0, 32),
          body: body.slice(0, 128),
          targetUrl: abs,
          tokens: [t.token],
        }),
        signal: AbortSignal.timeout(5_000),
      });
      const json = await r.json().catch(() => null);
      const invalid = tokensOf(json, "invalidTokens");
      if (invalid.includes(t.token)) {
        if (store.removeToken) await store.removeToken(fid, t.token);
      }
      if (r.ok && tokensOf(json, "successfulTokens").includes(t.token)) sent++;
    } catch { /* ignore network errors; do not count as sent */ }
  }));
  return sent;
}
