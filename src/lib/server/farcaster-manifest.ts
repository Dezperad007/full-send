import { publicConfig } from "@/config/public-config";
import { privateConfig } from "@/config/private-config";
import { apexOf, isAppHost } from "@/config/domains";
import { associationFor } from "@/config/farcaster-associations";

/** Portrait 1284x2778 store screenshots (public/screenshots/fc-*.png): radar home, Trade, batch Send review. */
export const MINIAPP_SCREENSHOTS = ["/screenshots/fc-1-home.png", "/screenshots/fc-2-trade.png", "/screenshots/fc-3-send-review.png"] as const;
/** Share-extension target: Farcaster opens it with ?castHash=&castFid=&viewerFid= when a cast is shared to the app. */
export const CAST_SHARE_PATH = "/share";

/** Swap the canonical origin for this host's origin, so a host's manifest only references itself. */
const rehost = (url: string, base: string) => (url.startsWith(publicConfig.homeUrl) ? base + url.slice(publicConfig.homeUrl.length) : url);

/**
 * Per-host manifest: each production host (see APP_HOSTS in config/domains.ts) serves its own
 * homeUrl/images and the accountAssociation signed for that exact domain. A host with no signature yet
 * serves the manifest without one (Farcaster treats it as unverified) rather than another domain's.
 * Previews / unknown hosts describe the canonical host.
 */
export function manifestFor(rawHost: string, env: Record<string, string | undefined> = { FARCASTER_ASSOCIATION_FULL_SEND_TECH: privateConfig.farcasterAssociationFullSendTech }) {
  const host = isAppHost(rawHost) ? apexOf(rawHost) : publicConfig.canonicalDomain;
  const base = `https://${host}`;
  const accountAssociation = associationFor(host, env);
  return {
    ...(accountAssociation ? { accountAssociation } : {}),
    miniapp: {
      version: "1",
      name: publicConfig.name.slice(0, 32),
      homeUrl: base,
      iconUrl: rehost(publicConfig.iconUrl, base),
      imageUrl: rehost(publicConfig.imageUrl, base),
      buttonTitle: publicConfig.shareButtonTitle.slice(0, 32),
      splashImageUrl: rehost(publicConfig.splashImageUrl, base),
      splashBackgroundColor: publicConfig.splashBackgroundColor,
      subtitle: publicConfig.subtitle.slice(0, 30),
      description: publicConfig.description.slice(0, 170),
      screenshotUrls: MINIAPP_SCREENSHOTS.map((p) => base + p),
      primaryCategory: publicConfig.primaryCategory,
      tags: publicConfig.tags.slice(0, 5).map((tag) => tag.slice(0, 20)),
      heroImageUrl: rehost(publicConfig.heroImageUrl, base),
      tagline: publicConfig.tagline.slice(0, 30),
      ogTitle: publicConfig.ogTitle.slice(0, 30),
      ogDescription: publicConfig.shortDescription.slice(0, 100),
      ogImageUrl: rehost(publicConfig.heroImageUrl, base),
      canonicalDomain: host.slice(0, 1024),
      requiredChains: publicConfig.requiredChains,
      noindex: false,
      castShareUrl: `${base}${CAST_SHARE_PATH}`,
      ...(publicConfig.webhookUrl ? { webhookUrl: rehost(publicConfig.webhookUrl, base) } : {}),
    },
    // Base App / Base Build: verifies ownership when BASE_BUILDER_ADDRESS is set (Base reads this same manifest)
    ...(privateConfig.baseBuilderAddress
      ? { baseBuilder: { ownerAddress: privateConfig.baseBuilderAddress, allowedAddresses: [privateConfig.baseBuilderAddress] } }
      : {}),
  };
}
