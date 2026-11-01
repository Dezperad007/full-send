"use client";

import { isFramedHost, loadFcSdk } from "@/features/app/lib/fc-sdk";

/** Where Full Send is running. Drives connector choice + feature gating. */
export type HostKind =
  | "farcaster" // Warpcast / Farcaster client mini app frame
  | "base-app" // Base App (Coinbase) mini app frame — speaks the Farcaster mini app protocol
  | "coinbase-browser" // Coinbase Wallet in-app dapp browser (injected provider)
  | "injected-browser" // Desktop/mobile browser with an injected wallet (MetaMask, Rabby…)
  | "browser"; // Plain browser — use connect modal

export type HostEnvironment = {
  kind: HostKind;
  isMiniApp: boolean;
  /** Farcaster-only social features (share/cast, compose) */
  canCast: boolean;
  clientFid: number | null;
  /** The signed-in Farcaster user's FID (mini app context) — used to find all their verified wallets. */
  userFid?: number | null;
  platform: "mobile" | "desktop";
  /** Farcaster profile from the mini app context (username / avatar), when available. */
  fcUser?: FcUser | null;
};

export type FcUser = { fid: number; username?: string; displayName?: string; pfpUrl?: string };
type CtxLike = { client?: { clientFid?: number }; user?: { fid?: number; username?: string; displayName?: string; pfpUrl?: string } } | null | undefined;
type SdkLike = { isInMiniApp: () => Promise<boolean>; context: Promise<CtxLike> | CtxLike };

export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((res) => {
    const t = setTimeout(() => res(fallback), ms);
    p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); });
  });
}

/**
 * Mini app probe. `isInMiniApp()` alone can time out on the desktop web client (iframe handshake is slow),
 * so a valid `sdk.context` with a user fid also counts — awaited longer (`slowMs`).
 */
export async function probeMiniApp(sdk: SdkLike, quickMs = 1500, slowMs = 6000): Promise<{ isMiniApp: boolean; ctx: CtxLike }> {
  const quick = await withTimeout(Promise.resolve().then(() => sdk.isInMiniApp()), quickMs, false);
  const ctx = await withTimeout(Promise.resolve(sdk.context), quick ? slowMs : slowMs, null);
  const hasUser = typeof ctx?.user?.fid === "number" && ctx.user.fid > 0;
  return { isMiniApp: quick || hasUser, ctx: quick || hasUser ? ctx : null };
}

export function fcUserFrom(ctx: CtxLike): FcUser | null {
  const u = ctx?.user;
  if (!u || typeof u.fid !== "number") return null;
  return { fid: u.fid, username: u.username, displayName: u.displayName, pfpUrl: u.pfpUrl };
}

/** FID of the Base App client (as reported in mini app context.client.clientFid). */
const BASE_APP_CLIENT_FID = 309857;

type InjectedFlags = {
  isCoinbaseWallet?: boolean;
  isCoinbaseBrowser?: boolean;
  isMetaMask?: boolean;
};

function injected(): InjectedFlags | null {
  if (typeof window === "undefined") return null;
  const eth = (window as unknown as { ethereum?: InjectedFlags }).ethereum;
  return eth ?? null;
}

function detectPlatform(): "mobile" | "desktop" {
  if (typeof navigator === "undefined") return "desktop";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    ? "mobile"
    : "desktop";
}

export const SSR_ENVIRONMENT: HostEnvironment = {
  kind: "browser",
  isMiniApp: false,
  canCast: false,
  clientFid: null,
  platform: "desktop",
};

/**
 * Fast first answer; inside an iframe/webview where the quick probe failed, keeps probing in the background
 * and calls `onLate` if the frame turns out to be a Farcaster / Base App mini app after all.
 */
export async function detectEnvironment(onLate?: (env: HostEnvironment) => void): Promise<HostEnvironment> {
  const platform = detectPlatform();
  if (isFramedHost()) {
    try {
      const sdk = await loadFcSdk();
      const quick = await withTimeout(Promise.resolve().then(() => sdk.isInMiniApp()), 1500, false);
      if (quick) {
        const ctx = await withTimeout(Promise.resolve(sdk.context as Promise<CtxLike>), 4000, null);
        return miniEnv(ctx, platform);
      }
      if (onLate) void probeMiniApp(sdk as unknown as SdkLike, 300, 8000).then((r) => { if (r.isMiniApp) onLate(miniEnv(r.ctx, platform)); });
    } catch { /* not a mini app */ }
  }
  return browserEnv(platform);
}

export function miniEnv(ctx: CtxLike, platform: "mobile" | "desktop"): HostEnvironment {
  const clientFid = ctx?.client?.clientFid ?? null;
  return {
    kind: clientFid === BASE_APP_CLIENT_FID ? "base-app" : "farcaster",
    isMiniApp: true,
    canCast: true,
    clientFid,
    userFid: ctx?.user?.fid ?? null,
    fcUser: fcUserFrom(ctx),
    platform,
  };
}

function browserEnv(platform: "mobile" | "desktop"): HostEnvironment {
  const eth = injected();
  if (eth?.isCoinbaseBrowser || (eth?.isCoinbaseWallet && platform === "mobile")) {
    return { kind: "coinbase-browser", isMiniApp: false, canCast: false, clientFid: null, platform };
  }
  if (eth) return { kind: "injected-browser", isMiniApp: false, canCast: false, clientFid: null, platform };
  return { kind: "browser", isMiniApp: false, canCast: false, clientFid: null, platform };
}

export function hostLabel(kind: HostKind): string {
  switch (kind) {
    case "farcaster":
      return "Farcaster";
    case "base-app":
      return "Base App";
    case "coinbase-browser":
      return "Coinbase Wallet";
    case "injected-browser":
      return "Browser wallet";
    default:
      return "Web";
  }
}
