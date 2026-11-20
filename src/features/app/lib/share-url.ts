import { miniappUrl, publicConfig } from "@/config/public-config";
import { APP_HOSTS, hostOf } from "@/config/domains";
import { REF_CODE } from "@/features/app/lib/referral-ref";

/** Origin for links people share: the canonical web home (full-send.tech), never a preview/deploy URL. */
export function shareOrigin(): string {
  return publicConfig.homeUrl;
}

/**
 * Farcaster casts embed the host that has a signed accountAssociation (miniappUrl), so the mini app
 * card launches verified. Rewrites any of our own hosts to it; other URLs pass through untouched.
 */
export function castUrl(url: string, target: string = miniappUrl): string {
  try {
    const u = new URL(url);
    if (!APP_HOSTS.includes(hostOf(u.host)) && hostOf(u.host) !== hostOf(publicConfig.homeUrl)) return url;
    const t = new URL(target);
    u.protocol = t.protocol;
    u.host = t.host;
    return u.toString();
  } catch {
    return url;
  }
}

/** Append (or replace) ?ref=CODE on a share URL. Invalid or missing codes leave the URL untouched. */
export function withReferral(url: string, code?: string | null): string {
  if (!code || !REF_CODE.test(code)) return url;
  try {
    const u = new URL(url, shareOrigin());
    u.searchParams.set("ref", code);
    return u.toString();
  } catch {
    return url;
  }
}

export function canNativeShare(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}
