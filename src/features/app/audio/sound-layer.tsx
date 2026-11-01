"use client";

/**
 * Wires the sound bus to the whole app in one place so every control sounds consistent:
 * - first pointerdown/keydown unlocks audio (nothing loads or plays before)
 * - delegated clicks: buttons/links → tap, tabs → nav, checkboxes/switches → chimes,
 *   Review/Confirm-style buttons → lockIn; any element can override with data-sfx="<id>|off"
 * - a MutationObserver plays open/close for dialogs & sheets and success/error for toasts
 */
import { useEffect, useSyncExternalStore } from "react";
import { getSettings, setSettings, sfx, subscribe, unlock, DEFAULT_VOLUME } from "@/features/app/audio/sound-engine";
import type { SoundId } from "@/features/app/audio/asmr-synth";

const LOCK_RE = /^(review|confirm|send it|full send|launch|sign|approve|swap now|send now)\b/i;
const SOFT_RE = /^(cancel|close|back|dismiss|show (all|less)|hide)\b/i;

/** Decide which sound an interaction should make. Exported for tests. */
export function classify(el: Element): SoundId | null {
  const o = el.closest("[data-sfx]")?.getAttribute("data-sfx");
  if (o === "off") return null;
  if (o) return o as SoundId;
  const t = el.closest("button,a[href],[role=tab],[role=switch],[role=checkbox],[role=menuitem],[role=option],input[type=checkbox],input[type=radio],summary,label");
  if (!t || (t as HTMLButtonElement).disabled || t.getAttribute("aria-disabled") === "true") return null;
  const role = t.getAttribute("role");
  if (t instanceof HTMLInputElement) return t.checked ? "select" : "deselect";
  if (t.tagName === "LABEL") return t.querySelector("input[type=checkbox]") ? null : "tapSoft"; // the input fires its own click
  if (role === "tab" || role === "option" || t.hasAttribute("aria-selected")) return "nav";
  if (role === "switch" || t.hasAttribute("aria-pressed")) {
    const on = t.getAttribute("aria-checked") ?? t.getAttribute("aria-pressed");
    return on === "true" ? "toggleOff" : "toggleOn"; // state before the click flips it
  }
  if (role === "checkbox") return t.getAttribute("aria-checked") === "true" ? "deselect" : "select";
  const text = ((t as HTMLElement).innerText || t.getAttribute("aria-label") || "").trim();
  if (LOCK_RE.test(text)) return "lockIn";
  if (SOFT_RE.test(text)) return "tapSoft";
  return "tap";
}

export function SoundLayer() {
  useEffect(() => {
    const onGesture = () => { void unlock(); };
    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      const id = classify(e.target);
      if (id) sfx(id);
    };
    const opts = { capture: true, passive: true } as const;
    window.addEventListener("pointerdown", onGesture, { ...opts, once: true });
    window.addEventListener("keydown", onGesture, { ...opts, once: true });
    document.addEventListener("click", onClick, opts);

    const seen = new WeakSet<Element>();
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "attributes") {
          const el = m.target as Element;
          if (el.tagName === "DIALOG") sfx(el.hasAttribute("open") ? "open" : "close");
          continue;
        }
        for (const n of m.addedNodes) {
          if (!(n instanceof Element)) continue;
          const dlg = n.matches("[role=dialog],[role=alertdialog],[data-sheet]") ? n : n.querySelector("[role=dialog],[role=alertdialog],[data-sheet]");
          if (dlg && !seen.has(dlg)) { seen.add(dlg); sfx("open"); }
          const toast = n.matches("[data-sonner-toast]") ? n : n.querySelector("[data-sonner-toast]");
          const type = toast?.getAttribute("data-type");
          if (type === "success") sfx("success");
          else if (type === "error") sfx("error");
        }
        for (const n of m.removedNodes) {
          if (n instanceof Element && (n.matches("[role=dialog],[role=alertdialog],[data-sheet]") || n.querySelector("[role=dialog],[role=alertdialog],[data-sheet]"))) sfx("close");
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      window.removeEventListener("pointerdown", onGesture, opts);
      window.removeEventListener("keydown", onGesture, opts);
      document.removeEventListener("click", onClick, opts);
      mo.disconnect();
    };
  }, []);
  return null;
}

const serverSnap = { on: false, volume: DEFAULT_VOLUME, ambient: false };
export function useSoundSettings() {
  const s = useSyncExternalStore(subscribe, getSettings, () => serverSnap);
  return [s, setSettings] as const;
}
