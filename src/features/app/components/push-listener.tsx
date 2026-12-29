"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** In-app banner when a push arrives while Full Send is visible. Never signs or sends. */
export function PushListener() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; title?: string; body?: string } | null;
      if (!d || d.type !== "fs-push") return;
      toast(d.title || "Full Send", { description: d.body || "Open Full Send to review." });
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []);
  return null;
}
