/**
 * Hosts Full Send is served on. Pure (no env reads) so it's shared by next.config, server routes, the
 * client bundle and tests.
 * - full-send.tech is the canonical web home (links, OG images, sitemap).
 * - www.full-send.tech 308-redirects to the apex (next.config redirects).
 * - full-send.vercel.app keeps working forever: old links, the cron target, and the Farcaster mini app
 *   until full-send.tech has its own signed accountAssociation.
 */
export const CANONICAL_HOST = "full-send.tech";
export const WWW_HOST = `www.${CANONICAL_HOST}`;
export const LEGACY_HOSTS = ["full-send.vercel.app"] as const;
export const APP_HOSTS: readonly string[] = [CANONICAL_HOST, WWW_HOST, ...LEGACY_HOSTS];

/** "https://Full-Send.tech/x" | "full-send.tech:443" → "full-send.tech" */
export function hostOf(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");
}

/** Production hosts we answer for (not previews or localhost). */
export const isAppHost = (host: string) => APP_HOSTS.includes(hostOf(host));

/** www → apex; anything else unchanged. */
export const apexOf = (host: string) => (hostOf(host) === WWW_HOST ? CANONICAL_HOST : hostOf(host));
