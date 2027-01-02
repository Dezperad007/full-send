import "@/lib/zod";
import "@/app/globals.css";
import { ThemeClient } from "@/components/theme-client";
import { Geist, Geist_Mono, Orbitron } from "next/font/google";
import type { Metadata, Viewport } from "next";
import { publicConfig } from "@/config/public-config";
import { ReactNode } from "react";
import { ReferralCapture } from "@/features/app/components/invite";
import { DeferredExtras } from "@/features/app/components/deferred-extras";
import { connection } from "next/server";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], preload: false, display: "swap" });
const orbitron = Orbitron({ variable: "--font-orbitron", subsets: ["latin"], weight: ["500", "700", "900"], display: "swap" });

/** Absolute URLs in metadata resolve against the canonical home (full-send.tech). */
/** v3.39: explicit icon set (the old favicon was the generic purple grid). `?v=` busts browser / wallet icon caches. */
const V = "v=339";
export const metadata: Metadata = {
  metadataBase: new URL(publicConfig.homeUrl),
  applicationName: "Full Send",
  icons: {
    icon: [
      { url: `/favicon.ico?${V}`, sizes: "48x48" },
      { url: `/icons/favicon-32.png?${V}`, sizes: "32x32", type: "image/png" },
      { url: `/icons/icon-192.png?${V}`, sizes: "192x192", type: "image/png" },
      { url: `/icon.svg?${V}`, type: "image/svg+xml", sizes: "any" },
    ],
    shortcut: `/favicon.ico?${V}`,
    apple: [{ url: `/icons/apple-touch-icon.png?${V}`, sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#03060f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Nonce CSP needs a request; static HTML cannot carry a fresh nonce.
  await connection();
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <ThemeClient />
        <link rel="preconnect" href="https://auth.privy.io" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://auth.privy.io" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Full Send" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${orbitron.variable} antialiased`}
        suppressHydrationWarning
      >
        <a href="#main" className="si-skip">Skip to content</a>
        <ReferralCapture />
        {children}
        <DeferredExtras />
      </body>
    </html>
  );
}
