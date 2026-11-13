import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Full Send",
    short_name: "Full Send",
    description: "One tap. Every chain. Full Send. Batch-send and swap across 16 EVM chains.",
    id: "/?source=pwa",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    orientation: "portrait",
    background_color: "#000000",
    theme_color: "#03060f",
    categories: ["finance", "utilities"],
    icons: [
      { src: "/icons/icon-192.png?v=339", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png?v=339", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png?v=339", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png?v=339", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Send", short_name: "Send", url: "/?go=send&source=pwa", icons: [{ src: "/icons/icon-192.png?v=339", sizes: "192x192" }] },
      { name: "Swap", short_name: "Swap", url: "/?go=swap&source=pwa", icons: [{ src: "/icons/icon-192.png?v=339", sizes: "192x192" }] },
      { name: "Due payments", short_name: "Plans", url: "/?tab=scheduled&source=pwa", icons: [{ src: "/icons/icon-192.png?v=339", sizes: "192x192" }] },
    ],
    screenshots: [
      { src: "/screenshots/mobile.png", sizes: "390x844", type: "image/png", form_factor: "narrow", label: "Portfolio across 16 chains" },
      { src: "/screenshots/desktop.png", sizes: "1440x900", type: "image/png", form_factor: "wide", label: "Batch send & swap" },
    ],
  };
}
