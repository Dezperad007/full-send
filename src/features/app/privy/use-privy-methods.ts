"use client";

import { useEffect, useState } from "react";
import { clientEnv } from "@/config/client-env";

export type PrivyMethods = { email: boolean; sms: boolean; google: boolean; apple: boolean; twitter: boolean; farcaster: boolean; passkey: boolean; wallet: boolean; fiat: boolean };
const FALLBACK: PrivyMethods = { email: true, sms: false, google: false, apple: false, twitter: false, farcaster: false, passkey: false, wallet: true, fiat: false };
let cache: Promise<PrivyMethods> | null = null;

/** Login methods enabled in the Privy dashboard (public app config), so we never show a button that would fail. */
export function usePrivyMethods(): PrivyMethods {
  const [m, setM] = useState<PrivyMethods>(FALLBACK);
  useEffect(() => {
    const id = clientEnv.privyAppId;
    if (!id) return;
    cache ??= fetch(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(id)}`, { headers: { "privy-app-id": id } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Record<string, unknown>) => ({ email: d.email_auth !== false, google: d.google_oauth === true, apple: d.apple_oauth === true, sms: d.sms_auth === true, twitter: d.twitter_oauth === true, farcaster: d.farcaster_auth === true, passkey: d.passkey_auth === true, wallet: d.wallet_auth !== false, fiat: fiatOn(d) }))
      .catch(() => FALLBACK);
    let live = true;
    void cache.then((v) => live && setM(v));
    return () => { live = false; };
  }, []);
  return m;
}

/** Funding counts as on when the legacy flag is set or the dashboard lists any funding method (e.g. MoonPay card). */
export function fiatOn(d: Record<string, unknown>): boolean {
  if (d.fiat_on_ramp_enabled === true) return true;
  const m = (d.funding_config as { methods?: unknown } | null | undefined)?.methods;
  return Array.isArray(m) && m.length > 0;
}
