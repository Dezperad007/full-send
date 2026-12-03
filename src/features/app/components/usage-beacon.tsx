"use client";

import { useEffect } from "react";
import { usageDay, type ClientUsageMetric } from "@/features/app/lib/usage";

const INSTALL_KEY = "fs-usage-install-v1";
const STANDALONE_PREFIX = "fs-usage-standalone-";

function ping(metric: ClientUsageMetric) {
  try {
    void fetch("/api/usage/event", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ metric }),
      keepalive: true,
    });
  } catch { /* ignore */ }
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

/** Fires anonymous install / standalone-open pings once per device (or per day). No addresses. */
export function UsageBeacon() {
  useEffect(() => {
    const onInstalled = () => {
      try {
        if (localStorage.getItem(INSTALL_KEY) === "1") return;
        localStorage.setItem(INSTALL_KEY, "1");
      } catch { /* still ping once this session */ }
      ping("pwa_install");
    };
    window.addEventListener("appinstalled", onInstalled);

    if (isStandalone()) {
      const day = usageDay();
      const k = STANDALONE_PREFIX + day;
      try {
        if (localStorage.getItem(k) !== "1") {
          localStorage.setItem(k, "1");
          ping("app_open_standalone");
        }
      } catch { /* skip if storage blocked */ }
    }

    return () => window.removeEventListener("appinstalled", onInstalled);
  }, []);
  return null;
}
