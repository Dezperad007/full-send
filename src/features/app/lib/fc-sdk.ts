"use client";
/**
 * The Farcaster mini app SDK pulls in ~1 MB of source (incl. @solana/web3.js), so it is never in the
 * first-load bundle. `isFramedHost()` is a synchronous guess; the SDK only loads when we might be
 * inside a Farcaster / Base App frame, or when a feature (share, haptics, Solana) actually needs it.
 */
import type { sdk as SdkType } from "@farcaster/miniapp-sdk";

export type MiniAppSdk = typeof SdkType;
let p: Promise<MiniAppSdk> | null = null;

export function loadFcSdk(): Promise<MiniAppSdk> {
  p ??= import("@farcaster/miniapp-sdk").then((m) => m.sdk);
  return p;
}

/** True when we're in an iframe or a React Native webview — the only places a mini app host can exist. */
export function isFramedHost(): boolean {
  if (typeof window === "undefined") return false;
  if ((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView) return true;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
