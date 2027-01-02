/** Shared CSP pieces. Scripts use a per-request nonce from proxy.ts. */

export const FRAME_ANCESTORS = [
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

export function contentSecurityPolicy(opts: { nonce: string; isDev?: boolean; vercelLive?: boolean }): string {
  const vercelLive = opts.vercelLive ? " https://vercel.live" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${opts.nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${opts.isDev ? " 'unsafe-eval'" : ""}${vercelLive}`,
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
}
