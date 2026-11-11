import type { MetadataRoute } from "next";
import { publicConfig } from "@/config/public-config";

export default function sitemap(): MetadataRoute.Sitemap {
  const u = publicConfig.homeUrl;
  return [
    { url: `${u}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${u}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${u}/privacy`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
