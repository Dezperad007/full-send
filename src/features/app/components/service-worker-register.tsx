"use client";

import { clientEnv } from "@/config/client-env";
import { useEffect } from "react";
import { PushListener } from "@/features/app/components/push-listener";

/** Registers /sw.js (offline shell). Skipped in dev and inside mini app iframes. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (window.self !== window.top) return; // embedded frame: let host manage caching
    if (!clientEnv.isProd) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
      return;
    }
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* non-fatal */
    });
  }, []);
  return <PushListener />;
}
