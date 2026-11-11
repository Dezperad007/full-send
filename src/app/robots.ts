import type { MetadataRoute } from "next";
import { publicConfig } from "@/config/public-config";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/r/", "/launch"] }],
    sitemap: `${publicConfig.homeUrl}/sitemap.xml`,
    host: publicConfig.homeUrl,
  };
}
