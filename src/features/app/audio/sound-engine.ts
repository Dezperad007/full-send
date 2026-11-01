/**
 * Central sound bus. Every interaction sound goes through `sfx(id)`:
 * - nothing plays before the first user gesture (and the synth module isn't even loaded until then)
 * - settings (on, volume, ambient) persist in localStorage; default on at low volume,
 *   but off by default under prefers-reduced-motion
 * - rapid repeats are throttled per sound; pitch varies slightly per play (see asmr-synth)
 * - if the AudioContext can't run (e.g. blocked in a Farcaster/Coinbase webview) it stays silent
 * - paired haptics for the sounds that carry meaning
 */
import { haptic } from "@/features/app/lib/haptics";
import type { SoundId } from "@/features/app/audio/asmr-synth";

export type SoundSettings = { on: boolean; volume: number; ambient: boolean };
const KEY = "sendit:sound";
export const DEFAULT_VOLUME = 0.35;

/** Minimum ms between two plays of the same sound, and between any two sounds. */
export const THROTTLE_MS: Partial<Record<SoundId, number>> = { tap: 70, tapSoft: 70, nav: 140, select: 45, deselect: 45, open: 150, close: 150 };
const GLOBAL_GAP_MS = 25;

const HAPTIC: Partial<Record<SoundId, Parameters<typeof haptic>[0]>> = { success: "success", error: "error", toggleOn: "select", toggleOff: "select" };

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function readSettings(storage: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage, reduced = reducedMotion()): SoundSettings {
  const base: SoundSettings = { on: !reduced, volume: DEFAULT_VOLUME, ambient: false };
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<SoundSettings>;
    return {
      on: typeof p.on === "boolean" ? p.on : base.on,
      volume: typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1 ? p.volume : base.volume,
      ambient: p.ambient === true,
    };
  } catch {
    return base;
  }
}

let settings: SoundSettings = { on: false, volume: DEFAULT_VOLUME, ambient: false };
let loaded = false;
const listeners = new Set<() => void>();

export function getSettings(): SoundSettings {
  if (!loaded && typeof window !== "undefined") { settings = readSettings(); loaded = true; }
  return settings;
}
export function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function setSettings(patch: Partial<SoundSettings>) {
  settings = { ...getSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  if (master && ctx) master.gain.setTargetAtTime(settings.on ? settings.volume : 0, ctx.currentTime, 0.03);
  syncAmbient();
  listeners.forEach((l) => l());
}

/** Pure throttle so it can be unit-tested. */
export function createThrottle(now: () => number = () => performance.now()) {
  const last = new Map<string, number>();
  let lastAny = -Infinity;
  return (id: SoundId) => {
    const t = now();
    if (t - lastAny < GLOBAL_GAP_MS) return false;
    if (t - (last.get(id) ?? -Infinity) < (THROTTLE_MS[id] ?? 90)) return false;
    last.set(id, t);
    lastAny = t;
    return true;
  };
}
const allow = createThrottle();

let gestured = false;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let synth: typeof import("@/features/app/audio/asmr-synth") | null = null;
let stopAmbient: (() => void) | null = null;

/** Call from a real user gesture (pointerdown/keydown). Loads the synth and creates the context. */
export async function unlock() {
  if (typeof window === "undefined") return;
  gestured = true;
  try {
    synth ??= await import("@/features/app/audio/asmr-synth");
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.gain.value = getSettings().on ? getSettings().volume : 0;
      // gentle lowpass keeps everything soft on phone speakers
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 7000;
      master.connect(lp).connect(ctx.destination);
    }
    if (ctx.state !== "running") await ctx.resume().catch(() => undefined);
    syncAmbient();
  } catch {
    ctx = null; // audio is decorative; stay silent
  }
}

function running() { return !!ctx && ctx.state === "running" && !!master && !!synth; }

function syncAmbient() {
  const s = getSettings();
  const want = s.on && s.ambient && gestured && running() && !reducedMotion();
  if (want && !stopAmbient && ctx && master && synth) stopAmbient = synth.startAmbient(ctx, master);
  if (!want && stopAmbient) { stopAmbient(); stopAmbient = null; }
}

/** Play an interaction sound (and its paired haptic). Safe to call anywhere; never throws. */
export function sfx(id: SoundId, opts: { haptic?: boolean } = {}) {
  if (typeof window === "undefined" || !gestured) return;
  if (opts.haptic !== false && HAPTIC[id]) haptic(HAPTIC[id]);
  const s = getSettings();
  if (!s.on || s.volume <= 0 || !allow(id)) return;
  if (!running()) { void unlock(); return; }
  try { synth!.renderSound(ctx!, master!, id, ctx!.currentTime + 0.005); } catch { /* ignore */ }
}

/** Gain multiplier for the legacy Tone.js launch sequence so it follows the same settings. */
export function legacyGate(): number | null {
  const s = getSettings();
  return gestured && s.on && s.volume > 0 ? s.volume : null;
}
