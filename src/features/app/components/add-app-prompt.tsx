"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAtomValue } from "jotai";
import { demoModeAtom, environmentAtom, selectionAtom } from "@/features/app/state/atoms";
import { loadFcSdk } from "@/features/app/lib/fc-sdk";
import { sfx } from "@/features/app/audio/sound-engine";
import { Btn } from "@/features/app/components/ui";

const KEY = "sendit:addAppDismissed";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const DELAY_MS = 4000;

/** Pure: should we show the prompt? Exported for tests. */
export function shouldPrompt(o: { isMiniApp: boolean; added: boolean | undefined; dismissedAt: number | null; now: number }): boolean {
  if (!o.isMiniApp || o.added) return false;
  return !(o.dismissedAt && o.now - o.dismissedAt < SNOOZE_MS);
}

/** Maps addMiniApp() failures to user-facing copy. Exported for tests. */
export function addErrorMessage(e: unknown): string | null {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (/RejectedByUser/i.test(name)) return null; // user said no — just close
  if (/InvalidDomainManifest/i.test(name)) return "This client couldn't verify the app manifest. Try again later.";
  return "Couldn't add the app right now. You can add it from the ··· menu.";
}

function readDismissed(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

type Phase = "hidden" | "ask" | "busy" | "done" | "error";

/** "Save Full Send to your Farcaster apps" — only inside a Farcaster/Base mini app host, only if not added. */
export function AddAppPrompt() {
  const env = useAtomValue(environmentAtom);
  const demo = useAtomValue(demoModeAtom);
  const selecting = Object.keys(useAtomValue(selectionAtom)).length > 0;
  const [phase, setPhase] = useState<Phase>("hidden");
  const [msg, setMsg] = useState("");
  // ?fcsim=1 in demo mode simulates a Farcaster host for screenshots / QA (no SDK calls).
  const [sim] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fcsim") === "1");
  const simulate = sim && demo;

  useEffect(() => {
    if (!env.isMiniApp && !simulate) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      let added: boolean | undefined;
      if (!simulate) {
        try {
          const ctx = await (await loadFcSdk()).context;
          added = ctx?.client?.added;
        } catch {
          return;
        }
      }
      if (!cancelled && shouldPrompt({ isMiniApp: true, added, dismissedAt: simulate ? null : readDismissed(), now: Date.now() })) setPhase("ask");
    }, DELAY_MS);
    return () => { cancelled = true; clearTimeout(t); };
  }, [env.isMiniApp, simulate]);

  const dismiss = () => {
    try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
    setPhase("hidden");
  };

  const add = async () => {
    setPhase("busy");
    try {
      if (!simulate) await (await loadFcSdk()).actions.addMiniApp(); // notifications: none requested (no webhook configured)
      sfx("success");
      setPhase("done");
      setTimeout(() => setPhase("hidden"), 2500);
    } catch (e) {
      const m = addErrorMessage(e);
      if (!m) return dismiss();
      sfx("error");
      setMsg(m);
      setPhase("error");
    }
  };

  if (phase === "hidden" || selecting || typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-label="Add Full Send to your apps" className="si-actionbar si-sheet fixed inset-x-0 bottom-0 z-[55] px-3 pt-2">
      <div className="si-actionbar-glass mx-auto flex max-w-[424px] items-center gap-3 rounded-2xl px-3 py-3 lg:max-w-2xl">
        <span className="si-planet si-planet-icon size-8 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1" aria-live="polite">
          {phase === "done" ? (
            <span className="si-display si-metal block text-xs font-bold tracking-[0.15em]">ADDED ✓ — find it in your apps</span>
          ) : phase === "error" ? (
            <span className="block text-[11px] text-[var(--si-text)]">{msg}</span>
          ) : (
            <>
              <span className="si-display si-metal block text-xs font-bold tracking-[0.15em]">SAVE FULL SEND</span>
              <span className="block text-[11px] leading-snug text-[var(--si-muted)]">Add it to your Farcaster apps for quick access.</span>
            </>
          )}
        </span>
        {phase === "ask" || phase === "busy" ? (
          <>
            <button className="text-[10px] uppercase tracking-wider text-[var(--si-dim)] hover:text-[var(--si-text)]" onClick={dismiss}>Not now</button>
            <Btn onClick={add} loading={phase === "busy"}>Add app</Btn>
          </>
        ) : phase === "error" ? (
          <button className="text-[10px] uppercase tracking-wider text-[var(--si-dim)] hover:text-[var(--si-text)]" onClick={dismiss}>Close</button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
