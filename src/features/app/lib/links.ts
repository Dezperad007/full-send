
/**
 * Payment request & split links: /r/<payload>.<hmac>
 *  - payload is canonical JSON (base64url); hmac = HMAC-SHA256(LINK_SECRET)
 *  - minted only after the payee signs `linkMessage(payload)` with the receiving
 *    wallet, so a link can't name someone else's address as payee
 *  - opening one only PREFILLS a send; the payer still reviews + signs.
 */
export type { LinkPayload } from "@/features/app/lib/links-schema";
import type { LinkPayload } from "@/features/app/lib/links-schema";

export const MAX_LINK_TTL = 30 * 86400;

/** Removes control/bidi chars and anything URL-like from memos (anti-phishing). */
export function sanitizeMemo(m: string): string {
  return m
    // eslint-disable-next-line no-control-regex -- intentionally stripping control chars
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[link removed]")
    .replace(/\b[a-z0-9-]+\.(?:com|xyz|io|app|net|org|co|gg|me|link|site|online)\b\S*/gi, "[link removed]")
    .trim()
    .slice(0, 80);
}

export function canonical(p: LinkPayload): string {
  // fixed key order
  return JSON.stringify({ v: p.v, k: p.k, to: p.to.toLowerCase(), chainId: p.chainId, token: p.token ? p.token.toLowerCase() : null, sym: p.sym, dec: p.dec, amt: p.amt, n: p.n, memo: p.memo, iat: p.iat, exp: p.exp });
}

export function linkMessage(p: LinkPayload): string {
  return `SEND IT payment ${p.k}\nPay to: ${p.to.toLowerCase()}\nAmount each: ${p.amt} (${p.sym}, ${p.dec} decimals)\nChain: ${p.chainId}\nMemo: ${p.memo}\nExpires: ${p.exp}\nThis only creates a link. It is not a transaction.`;
}

export function b64urlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
