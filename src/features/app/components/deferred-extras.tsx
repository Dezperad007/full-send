"use client";

import { useEffect, useState } from "react";
import { Analytics } from "@vercel/analytics/react";
import { UsageBeacon } from "@/features/app/components/usage-beacon";

/** v3.67: anonymous page-view + usage pings are not needed for first paint. Mount them once the main thread is idle
 *  (or after 4 s), so they never compete with hydration. Privy is NOT deferred anywhere. */
export function DeferredExtras() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const go = () => setOn(true);
    const w = window as Window & typeof globalThis;
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(go, { timeout: 4000 });
      return () => w.cancelIdleCallback(id);
    }
    const t = setTimeout(go, 2500);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (<><UsageBeacon /><Analytics /></>);
}
