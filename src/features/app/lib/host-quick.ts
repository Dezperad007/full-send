/**
 * Synchronous host guess used to pick the provider tree before first render.
 * Inside a mini app frame (Farcaster / Base App) or Coinbase Wallet's in-app
 * browser we skip Privy and use the host's own wallet (miniapp connector /
 * injected provider). The async detectEnvironment() refines this afterwards.
 */
export function shouldUsePrivy(appId: string): boolean {
  if (!appId || typeof window === "undefined") return false;
  const w = window as unknown as { ReactNativeWebView?: unknown; ethereum?: { isCoinbaseWallet?: boolean; isCoinbaseBrowser?: boolean } };
  let framed = false;
  try {
    framed = window.self !== window.top;
  } catch {
    framed = true;
  }
  if (framed || w.ReactNativeWebView) return false;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (w.ethereum?.isCoinbaseBrowser || (mobile && w.ethereum?.isCoinbaseWallet)) return false;
  if (new URLSearchParams(window.location.search).get("privy") === "0") return false;
  return true;
}

/**
 * Load Privy right away (not on idle) when it's likely needed at once: a Privy session or OAuth
 * redirect is present, or this is a first visit (onboarding auto-opens with Privy sign-in).
 */
export function privyEager(): boolean {
  // v3.18: deferred Privy boot rolled back — mounting Privy late let the welcome sheet open before an
  // existing session restored, so "Sign in" hit an already-authenticated Privy (no modal, no account chooser).
  return typeof window !== "undefined";
}
