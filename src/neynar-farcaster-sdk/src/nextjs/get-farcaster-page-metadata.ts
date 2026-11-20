import { Metadata } from "next";
import { MiniAppEmbedNext } from "@farcaster/miniapp-sdk";
import { parsePageSearchParams } from "./helpers";

/** Same shape as referralCode(): 10 alphanumerics. Kept local so this module stays free of server-only code. */
export const isReferralCode = (c: string) => /^[A-Za-z0-9]{10}$/.test(c);

type FarcasterPageMetadataProps = {
  title: string;
  description: string;
  homeUrl: string;
  /** Origin Farcaster embeds launch on (the host with a signed accountAssociation). Defaults to homeUrl. */
  miniappUrl?: string;
  path: string;
  splashImageUrl: string;
  splashBackgroundColor: string;
  buttonTitle: string;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function getFarcasterPageMetadata({
  title,
  description,
  homeUrl,
  miniappUrl = homeUrl,
  path,
  splashImageUrl,
  splashBackgroundColor,
  buttonTitle,
  searchParams,
}: FarcasterPageMetadataProps): Promise<Metadata> {
  const params = await parsePageSearchParams(searchParams);
  const paramKeys = Object.keys(params);
  const isPersonalized = paramKeys.includes("personalize");

  const conditionalQueryString =
    isPersonalized && paramKeys.length > 0
      ? `?${new URLSearchParams(params).toString()}`
      : "";

  // Remove leading slashes from path
  const cleanPath = path ? `/${path.replace(/^\/+/, "")}` : "";
  // Keep the ref on the launch URL so attribution survives the hop into the mini app.
  const launchQueryString = conditionalQueryString || (typeof params.ref === "string" && isReferralCode(params.ref) ? `?ref=${params.ref}` : "");
  const pagePath = `${miniappUrl}${cleanPath}${launchQueryString}`;

  // v3.45: referral links (/?ref=CODE) get the invite card. The code itself is never put in the image URL.
  const ref = typeof params.ref === "string" && isReferralCode(params.ref) ? params.ref : null;
  // v3.54: ?v=354 busts X / CDN caches after ETH/Base/Optimism mark corrections.
  const ogImageUrlValue = `${homeUrl}/api/share/image/${ref ? "invite?ar=og&v=354" : "og?v=354"}`;
  const farcasterImageUrlValue = `${miniappUrl}/api/share/image/${ref ? "invite?v=354" : "farcaster?v=354"}`;

  const embed: MiniAppEmbedNext = {
    version: "next",
    imageUrl: farcasterImageUrlValue,
    button: {
      title: buttonTitle,
      action: {
        type: "launch_miniapp",
        name: title,
        url: pagePath,
        splashImageUrl,
        splashBackgroundColor,
      },
    },
  };

  return {
    title,
    description,
    alternates: { canonical: `${homeUrl}${cleanPath || "/"}` },
    openGraph: {
      url: ref ? `${homeUrl}/?ref=${ref}` : params.v === "354" ? `${homeUrl}/?v=354` : `${homeUrl}${cleanPath || "/"}`,
      title,
      description,
      images: [{ url: ogImageUrlValue, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrlValue],
    },
    other: {
      "fc:miniapp": JSON.stringify(embed),
    },
  };
}
