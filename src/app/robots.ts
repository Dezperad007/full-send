import type { MetadataRoute } from "next";
import { publicConfig } from "@/config/public-config";

/**
 * Link-preview crawlers (X/Twitterbot, Facebook, LinkedIn, Slack, Discord, Telegram, WhatsApp, …) obey robots.txt. v3.38 and older
 * disallowed /launch, /r/ and /api/ for everyone, which also blocked the share PAGE and its og:image (/api/share/image/…) — so X
 * showed a plain link. These crawlers get a rule of their own (a named group beats `*`); search engines still skip those paths
 * (the pages are also `noindex`).
 */
const PREVIEW_BOTS = [
  "Twitterbot", "facebookexternalhit", "Facebot", "LinkedInBot", "Slackbot", "Slack-ImgProxy", "Discordbot", "TelegramBot",
  "WhatsApp", "redditbot", "Pinterestbot", "SkypeUriPreview", "Mastodon", "Bluesky", "Applebot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: PREVIEW_BOTS, allow: "/" },
      { userAgent: "*", allow: "/", disallow: ["/api/", "/r/", "/launch", "/receipt/"] },
    ],
    sitemap: `${publicConfig.homeUrl}/sitemap.xml`,
    host: publicConfig.homeUrl,
  };
}
