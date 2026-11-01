"use client";

import { clientEnv } from "@/config/client-env";
import { useEffect } from "react";

/** Registers /sw.js (offline shell). Skipped in dev and inside mini app iframes. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!clientEnv.isProd) return;
    if (!("serviceWorker" in navigator)) return;
    if (window.self !== window.top) return; // embedded frame: let host manage caching
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* non-fatal */
    });
  }, []);
  return null;
}
