"use client";

import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { captureReferral } from "@/features/app/components/invite";
import { useAtom, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { screenAtom, tabAtom } from "@/features/app/state/atoms";
import { Btn } from "@/features/app/components/ui";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
const dismissedAtom = atomWithStorage("sendit:installDismissed", 0);
const TABS = ["portfolio", "history", "contacts", "scheduled"] as const;

/** PWA deep links from manifest shortcuts / push clicks: ?tab=scheduled, ?go=send|swap|trade. */
export function DeepLinks() {
  const setTab = useSetAtom(tabAtom);
  const setScreen = useSetAtom(screenAtom);
  useEffect(() => {
    captureReferral();
    const u = new URL(window.location.href);
    const tab = u.searchParams.get("tab");
    const go = u.searchParams.get("go");
    if (tab && (TABS as readonly string[]).includes(tab)) setTab(tab as (typeof TABS)[number]);
    if (go === "send") setScreen({ name: "send" });
    else if (go === "swap") setScreen({ name: "swap" });
    else if (go === "trade") setScreen({ name: "trade" });
    else if (go === "dca" || tab === "dca") setScreen({ name: "dca" });
    if (tab || go) { u.searchParams.delete("tab"); u.searchParams.delete("go"); window.history.replaceState(null, "", u.toString()); }
  }, [setTab, setScreen]);
  return null;
}

/** "Install Full Send" chip: native prompt on Chromium, Share → Add to Home Screen hint on iOS Safari. Hidden in mini apps / when installed. */
export function InstallPrompt() {
  const [evt, setEvt] = useState<BIP | null>(null);
  const [ios, setIos] = useState(false);
  const [dismissed, setDismissed] = useAtom(dismissedAtom);
  useEffect(() => {
    if (window.self !== window.top) return;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (standalone) return;
    const onBip = (e: Event) => { e.preventDefault(); setEvt(e as BIP); };
    const onInstalled = () => setEvt(null);
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onInstalled);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && /safari/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent));
    return () => { window.removeEventListener("beforeinstallprompt", onBip); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if ((!evt && !ios) || Date.now() - dismissed < 14 * 864e5) return null;
  return (
    <div className="flex bg-[rgba(4,10,24,.55)] backdrop-blur items-center gap-2 rounded-xl border border-[var(--si-line)] px-3 py-2 text-xs" role="region" aria-label="Install app">
      <Download className="size-4 shrink-0 text-[var(--si-cyan)]" />
      <span className="min-w-0 flex-1">{evt ? "Install Full Send for full-screen launches + due-payment alerts." : <>Install: tap <b>Share</b> → <b>Add to Home Screen</b>.</>}</span>
      {evt && <Btn size="sm" onClick={async () => { await evt.prompt(); await evt.userChoice.catch(() => undefined); setEvt(null); }}>Install</Btn>}
      <button aria-label="Dismiss install tip" className="text-[var(--si-dim)]" onClick={() => setDismissed(Date.now())}><X className="size-3.5" /></button>
    </div>
  );
}
