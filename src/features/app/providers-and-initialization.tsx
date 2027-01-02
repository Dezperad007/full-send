"use client";
import "@/lib/zod";
import dynamic from "next/dynamic";
import { ConfirmHost } from "@/features/app/components/confirm-dialog";
import { Provider as JotaiProvider, useAtom, useSetAtom } from "jotai";
import { privyBootAtom, solanaReadyAtom } from "@/features/app/state/atoms";

import { clientEnv } from "@/config/client-env";
import { ReactNode, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { reconnect } from "wagmi/actions";
import { InitializeFarcasterMiniApp } from "@/neynar-farcaster-sdk/src/mini/app/initialize-farcaster-mini-app";
import { Toaster } from "sonner";
import { createWagmiConfig } from "@/features/app/lib/wagmi-config";
import { privyEager, shouldUsePrivy } from "@/features/app/lib/host-quick";
import { EnvironmentBootstrap } from "@/features/app/components/environment-bootstrap";
import { ServiceWorkerRegister } from "@/features/app/components/service-worker-register";

// v3.67: Fund sheet and sound layer are off the critical path (the sheet only opens on a tap; audio unlocks on first gesture).
const FundSheet = dynamic(() => import("@/features/app/components/fund-wallet").then((m) => m.FundSheet), { ssr: false });
const SoundLayer = dynamic(() => import("@/features/app/audio/sound-layer").then((m) => m.SoundLayer), { ssr: false });

// Privy is only loaded when NEXT_PUBLIC_PRIVY_APP_ID is set and we're in a normal browser.
type PrivyStackT = typeof import("@/features/app/privy/privy-stack").PrivyStack;
const loadPrivy = () => import("@/features/app/privy/privy-stack").then((m) => m.PrivyStack);

// Start downloading while the page hydrates, not after: the welcome sheet first (it's what a first
// visit sees), then Privy (needed once they tap "Get started"), so the two don't fight for bandwidth.
let privyPrefetch: Promise<PrivyStackT> | null = null;
if (typeof window !== "undefined" && shouldUsePrivy(clientEnv.privyAppId) && privyEager()) {
  privyPrefetch = import("@/features/app/components/onboarding").catch(() => undefined).then(loadPrivy);
}

function appUrl(): string {
  if (typeof window !== "undefined") return window.location.origin;
  return clientEnv.baseUrl ?? "https://localhost:3000";
}

export function ProvidersAndInitialization({ children }: { children: ReactNode }) {
  return (
    <JotaiProvider>
      <Stack>{children}</Stack>
    </JotaiProvider>
  );
}

function Stack({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
      }),
  );
  const [wagmiConfig] = useState(() => createWagmiConfig(appUrl()));
  // Decided after mount (window needed). Until then the plain stack renders (SSR-safe).
  // Privy (~half the first-load JS) mounts at once for first visits, signed-in users and OAuth
  // redirects; otherwise after the first paint is idle, or on the first tap/keypress, whichever is first.
  const [boot, setBoot] = useAtom(privyBootAtom);
  useEffect(() => {
    if (!shouldUsePrivy(clientEnv.privyAppId)) return;
    if (privyEager()) { setBoot("on"); return; }
    setBoot("pending");
    const go = () => setBoot("on");
    const hasRic = "requestIdleCallback" in window;
    const idle = hasRic ? window.requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 1500);
    const ev = ["pointerdown", "keydown", "touchstart"] as const;
    ev.forEach((e) => window.addEventListener(e, go, { once: true, passive: true, capture: true }));
    return () => {
      if (hasRic) window.cancelIdleCallback(idle as number); else clearTimeout(idle);
      ev.forEach((e) => window.removeEventListener(e, go, { capture: true }));
    };
  }, [setBoot]);
  // Keep the plain stack on screen while Privy downloads, then swap (no blank screen in between).
  const [PrivyStack, setPrivyStack] = useState<PrivyStackT | null>(null);
  useEffect(() => {
    if (boot !== "on" || PrivyStack) return;
    let live = true;
    void (privyPrefetch ?? loadPrivy()).then((C) => live && setPrivyStack(() => C)).catch(() => live && setBoot("off"));
    return () => { live = false; };
  }, [boot, PrivyStack, setBoot]);
  const usePrivy = Boolean(PrivyStack);
  // Targeted reconnect: only re-check the wallet used last time, after first paint. wagmi's default
  // reconnect-on-mount probes every connector (incl. loading the Coinbase SDK) — a big mobile TBT hit.
  useEffect(() => {
    if (boot !== "off") return;
    let cancelled = false;
    const run = async () => {
      const recent = await wagmiConfig.storage?.getItem("recentConnectorId");
      if (cancelled || !recent) return;
      const c = wagmiConfig.connectors.find((x) => x.id === recent);
      if (c) await reconnect(wagmiConfig, { connectors: [c] }).catch(() => undefined);
    };
    const id = window.setTimeout(() => void run(), 0);
    return () => { cancelled = true; clearTimeout(id); };
  }, [usePrivy, boot, wagmiConfig]);
  const setSolanaReady = useSetAtom(solanaReadyAtom);
  useEffect(() => setSolanaReady(usePrivy && clientEnv.solanaEnabled), [usePrivy, setSolanaReady]);

  const inner = (
    <>
      <Toaster position="top-center" richColors theme="dark" />
      <ConfirmHost />
      <FundSheet />
      <SoundLayer />
      <EnvironmentBootstrap />
      <ServiceWorkerRegister />
      {/* Initialization must be last, before children */}
      <InitializeFarcasterMiniApp />
      {children}
    </>
  );

  return (
    <>
      {PrivyStack ? (
        <PrivyStack queryProvider={(c) => <QueryClientProvider client={queryClient}>{c}</QueryClientProvider>}>
          {inner}
        </PrivyStack>
      ) : (
        <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
          <QueryClientProvider client={queryClient}>{inner}</QueryClientProvider>
        </WagmiProvider>
      )}
    </>
  );
}
