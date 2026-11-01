"use client";

import { useEffect, useRef } from "react";
import { useSetAtom } from "jotai";
import { useAccount, useConnect } from "wagmi";
import { detectEnvironment } from "@/features/app/lib/environment";
import {
  demoModeAtom,
  environmentAtom,
  environmentReadyAtom,
  watchAtom,
} from "@/features/app/state/atoms";

/**
 * Detects the host (Farcaster / Base App / Coinbase Wallet browser / web)
 * once on mount and auto-connects the matching connector where that is
 * the expected UX (mini app frames + wallet in-app browsers).
 * Plain browsers get the connect modal instead — no surprise popups.
 */
export function EnvironmentBootstrap() {
  const setEnv = useSetAtom(environmentAtom);
  const setReady = useSetAtom(environmentReadyAtom);
  const setDemo = useSetAtom(demoModeAtom);
  const setWatch = useSetAtom(watchAtom);
  const { connectors, connect } = useConnect();
  const { isConnected } = useAccount();
  const ran = useRef(false);
  // Latest wagmi values via a ref so a re-render (connectors announcing, connect state) never cancels detection.
  const live = useRef({ connectors, connect, isConnected });
  live.current = { connectors, connect, isConnected };

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") setDemo(true);
    const w = params.get("watch") ?? "";
    const fid = Number(params.get("fid"));
    if (/^0x[0-9a-fA-F]{40}$/.test(w) || (Number.isInteger(fid) && fid > 0)) {
      setWatch({ address: /^0x[0-9a-fA-F]{40}$/.test(w) ? (w as `0x${string}`) : undefined, fid: fid > 0 ? fid : undefined });
    }

    let cancelled = false;
    const autoFc = (env: { isMiniApp: boolean }) => {
      const { connectors, connect, isConnected } = live.current;
      if (!env.isMiniApp || isConnected) return;
      const fc = connectors.find((c) => c.id === "farcaster" || c.id === "farcasterMiniApp");
      if (fc) connect({ connector: fc });
    };
    // Late upgrade: the desktop web client's iframe handshake can be slower than the quick probe.
    const onLate = (env: Parameters<typeof setEnv>[0]) => { if (cancelled) return; setEnv(env); autoFc(env as { isMiniApp: boolean }); };
    detectEnvironment(onLate).then((env) => {
      if (cancelled) return;
      setEnv(env);
      setReady(true);
      const { connectors, connect, isConnected } = live.current;
      if (isConnected) return;
      const pick =
        env.isMiniApp
          ? connectors.find((c) => c.id === "farcaster" || c.id === "farcasterMiniApp")
          : env.kind === "coinbase-browser"
            ? connectors.find((c) => c.id === "injected")
            : undefined;
      if (pick) connect({ connector: pick });
    });
    const off = () => { cancelled = true; };
    window.addEventListener("pagehide", off);
    return () => window.removeEventListener("pagehide", off);
  }, [setDemo, setEnv, setReady, setWatch]);

  return null;
}
