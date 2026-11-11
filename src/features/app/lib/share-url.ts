import { miniappUrl, publicConfig } from "@/config/public-config";
import { APP_HOSTS, hostOf } from "@/config/domains";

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
