import "server-only";
import { privateConfig } from "@/config/private-config";

/** Headers for every LI.FI API call. The API key is server-only (LIFI_API_KEY, never NEXT_PUBLIC) and raises the rate limit. */
export function lifiHeaders(key: string = privateConfig.lifiApiKey): Record<string, string> {
  return key ? { "x-lifi-api-key": key } : {};
}

/** LI.FI's own rate-limit headers (not secret), forwarded so we can confirm the API key's higher limit is in effect. */
export function upstreamRateLimit(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["ratelimit-limit", "ratelimit-remaining"]) { const v = h.get(k); if (v && /^\d{1,9}$/.test(v)) out[`x-lifi-${k}`] = v; }
  return out;
}
