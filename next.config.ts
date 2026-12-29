import type { NextConfig } from "next";
import { CANONICAL_HOST, hostOf, WWW_HOST } from "./src/config/domains";
import { miniappHost } from "./src/config/farcaster-associations";

/**
 * Security headers. No X-Frame-Options: the app MUST be embeddable by
 * Farcaster / Coinbase (Base app) clients — frame-ancestors allowlists them.
 * connect-src/frame-src stay https-wide because wallets (Privy, WalletConnect,
 * Coinbase) and per-chain RPCs are dynamic; scripts are first-party only.
 */
const FRAME_ANCESTORS = [
  "'self'",
  "https://farcaster.xyz",
  "https://*.farcaster.xyz",
  "https://warpcast.com",
  "https://*.warpcast.com",
  "https://*.coinbase.com",
  "https://base.app",
  "https://*.base.app",
  "https://*.base.org",
  "https://*.neynar.com",
].join(" ");

const vercelLive = process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development" ? " https://vercel.live" : "";

const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}${vercelLive}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https:",
  "worker-src 'self' blob:",
  "media-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${FRAME_ANCESTORS}`,
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

const nextConfig: NextConfig = {
  // Share-card fonts are read from disk by the OG route.
  outputFileTracingIncludes: { "/api/share/image/[type]": ["./src/assets/fonts/**", "./src/assets/logos/**", "./src/assets/bg/**"] },
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Every API response is private/no-store except the public token list, which the CDN caches (see /api/tokens).
      { source: "/api/:path((?!tokens).*)", headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      { source: "/.well-known/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    ];
  },
  // Expose VERCEL_PROJECT_PRODUCTION_URL to client-side code, and the host Farcaster embeds launch on
  // (the canonical host once it has a signed accountAssociation, else full-send.vercel.app).
  env: {
    NEXT_PUBLIC_VERCEL_PRODUCTION_URL:
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    NEXT_PUBLIC_MINIAPP_HOST: miniappHost(hostOf(process.env.NEXT_PUBLIC_BASE_URL || CANONICAL_HOST), process.env),
  },
  // www → apex, keeping path and query. full-send.vercel.app is NOT redirected (mini app + old links).
  async redirects() {
    return [{ source: "/:path*", has: [{ type: "host", value: WWW_HOST }], destination: `https://${CANONICAL_HOST}/:path*`, permanent: true }];
  },
  allowedDevOrigins: [
    "*.ngrok.app",
    "*.neynar.com",
    "*.neynar.app",
    "*.studio.neynar.com",
    "*.dev-studio.neynar.com",
    "*.nip.io",
  ],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "i.imgur.com",
      },
      {
        protocol: "https",
        hostname: "neynar-public.s3.us-east-1.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "cdn.neynar.com",
      },
    ],
  },
  devIndicators: false,
  productionBrowserSourceMaps: process.env.SRC_MAPS === "1",
  // Inline the CSS into the HTML: removes a render-blocking request on slow mobile links.
  // v3.63 measured turning this off: HTML 705KB→27KB raw (61KB→6KB brotli), but first paint went 1.4s→3.5s on a throttled
  // phone because the stylesheet queues behind the JS preloads. Kept on; shrinking the CSS itself is the better lever.
  experimental: { inlineCss: true },
  reactCompiler: true,
};

export default nextConfig;
