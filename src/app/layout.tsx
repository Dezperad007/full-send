import "@/app/globals.css";
import { ThemeClient } from "@/components/theme-client";
import { Geist, Geist_Mono, Orbitron } from "next/font/google";
import type { Metadata, Viewport } from "next";
import { publicConfig } from "@/config/public-config";
import { ReactNode } from "react";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], preload: false, display: "swap" });
const orbitron = Orbitron({ variable: "--font-orbitron", subsets: ["latin"], weight: ["500", "700", "900"], display: "swap" });

/** Absolute URLs in metadata resolve against the canonical home (full-send.tech). */
export const metadata: Metadata = { metadataBase: new URL(publicConfig.homeUrl) };

export const viewport: Viewport = {
  themeColor: "#03060f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <ThemeClient />
        <link rel="preconnect" href="https://auth.privy.io" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://auth.privy.io" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Full Send" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${orbitron.variable} antialiased`}
        suppressHydrationWarning
      >
        <a href="#main" className="si-skip">Skip to content</a>
        {children}
      </body>
    </html>
  );
}
