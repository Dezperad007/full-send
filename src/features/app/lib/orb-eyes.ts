"use client";
/**
 * v3.26 "living eyes": one shared controller for every black orb's white highlight.
 * - Each orb registers an element; the controller writes only three CSS custom properties on it
 *   (--ex, --ey in −1…1 and --eb blink scale). CSS turns them into a transform on the highlight, so
 *   no layout is touched. Element rects are read in one batch at the start of a frame, only when needed.
 * - "idle" eyes (radar core) wander with random saccades + occasional blinks.
 * - "follow" eyes also look toward the pointer and toward taps/focus on cards and buttons, then ease back.
 * - One pointer/focus listener set for the whole page, rAF-driven, sleeps when every eye has settled,
 *   stops while the tab is hidden, and does nothing under prefers-reduced-motion (orbs stay static).
 * Never reads or writes anything inside Privy's dialog.
 */
export type EyeMode = "idle" | "follow";

type Eye = {
  el: HTMLElement | SVGElement;
  mode: EyeMode;
  x: number; y: number;          // current gaze
  ix: number; iy: number;        // idle target
  cx: number; cy: number;        // cached centre (client px)
  nextSaccade: number; nextBlink: number; blinkAt: number;
  wx: string; wy: string; wb: string; // last written values (skip redundant writes)
};

const eyes = new Set<Eye>();
let attn: { x: number; y: number; until: number; strong: boolean } | null = null;
let raf = 0, sleepTimer: ReturnType<typeof setTimeout> | null = null, rectsDirty = true, wired = false, reduced = false;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const BLINK_MS = 170;

/** Pure: where an eye at (cx,cy) should look for an attention point (ax,ay). Unit-circle vector, saturating at ~180px. */
export function gazeToward(cx: number, cy: number, ax: number, ay: number): [number, number] {
  const dx = ax - cx, dy = ay - cy, d = Math.hypot(dx, dy);
  if (d < 1) return [0, 0];
  const m = Math.min(1, d / 180) * 0.95;
  return [(dx / d) * m, (dy / d) * m];
}

/** Pure: random idle look target inside the unit circle (biased away from dead centre so motion reads). */
export function idleTarget(r = Math.random, s = Math.random): [number, number] {
  const a = r() * Math.PI * 2, m = 0.25 + s() * 0.55;
  return [Math.cos(a) * m, Math.sin(a) * m];
}

/** Pure: blink scale for a blink that started at t0 (1 = open). */
export function blinkScale(now: number, t0: number): number {
  const p = (now - t0) / BLINK_MS;
  return p <= 0 || p >= 1 ? 1 : 1 - 0.85 * Math.sin(Math.PI * p);
}

function inPrivy(t: EventTarget | null): boolean {
  return t instanceof Element && !!t.closest('#privy-dialog, [id^="privy-"], [data-privy-dialog]');
}

function wake() {
  if (reduced || document.visibilityState === "hidden" || raf || eyes.size === 0) return;
  if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null; }
  raf = requestAnimationFrame(frame);
}

function frame(now: number) {
  raf = 0;
  const attnLive = attn && now < attn.until ? attn : null;
  if (!attnLive) attn = null;
  if (rectsDirty && attnLive) {
    rectsDirty = false;
    for (const e of eyes) if (e.mode === "follow") { const r = e.el.getBoundingClientRect(); e.cx = r.left + r.width / 2; e.cy = r.top + r.height / 2; }
  }
  let busy = false, nextWake = Infinity;
  for (const e of eyes) {
    if (now >= e.nextSaccade) { [e.ix, e.iy] = idleTarget(); e.nextSaccade = now + rand(900, 3800); }
    if (now >= e.nextBlink) { e.blinkAt = now; e.nextBlink = now + rand(3500, 9000); }
    let gx = e.ix, gy = e.iy, k = 0.2;
    if (attnLive && e.mode === "follow" && (e.cx || e.cy)) { [gx, gy] = gazeToward(e.cx, e.cy, attnLive.x, attnLive.y); k = attnLive.strong ? 0.24 : 0.16; }
    e.x += (gx - e.x) * k; e.y += (gy - e.y) * k;
    const b = blinkScale(now, e.blinkAt);
    const sx = e.x.toFixed(3), sy = e.y.toFixed(3), sb = b.toFixed(3);
    if (sx !== e.wx) { e.el.style.setProperty("--ex", sx); e.wx = sx; }
    if (sy !== e.wy) { e.el.style.setProperty("--ey", sy); e.wy = sy; }
    if (sb !== e.wb) { e.el.style.setProperty("--eb", sb); e.wb = sb; }
    if (Math.abs(gx - e.x) > 0.004 || Math.abs(gy - e.y) > 0.004 || b < 1) busy = true;
    nextWake = Math.min(nextWake, e.nextSaccade, e.nextBlink);
  }
  if (busy || attnLive) { raf = requestAnimationFrame(frame); return; }
  // every eye has settled: sleep until the next saccade/blink instead of spinning rAF
  sleepTimer = setTimeout(() => { sleepTimer = null; wake(); }, Math.max(16, nextWake - now));
}

function look(x: number, y: number, ms: number, strong: boolean) {
  attn = { x, y, until: performance.now() + ms, strong };
  wake();
}

function onMove(ev: PointerEvent) {
  if (ev.pointerType === "touch" || inPrivy(ev.target)) return;
  look(ev.clientX, ev.clientY, 2200, false);
}
function onDown(ev: PointerEvent) {
  if (inPrivy(ev.target)) return;
  look(ev.clientX, ev.clientY, 1400, true);
}
function onFocus(ev: FocusEvent) {
  const t = ev.target;
  if (!(t instanceof Element) || inPrivy(t)) return;
  const hit = t.closest("button, a, input, select, textarea, [role=button], .si-panel") ?? t;
  const r = hit.getBoundingClientRect();
  look(r.left + r.width / 2, r.top + r.height / 2, 1600, true);
}
const dirty = () => { rectsDirty = true; };
function stop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
}
function onVis() {
  if (document.visibilityState === "hidden") stop(); else wake();
}

function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  reduced = !!mq?.matches;
  mq?.addEventListener?.("change", (e) => {
    reduced = e.matches;
    if (reduced) { stop(); for (const x of eyes) reset(x); } else wake();
  });
  const o = { passive: true, capture: true } as const;
  window.addEventListener("pointermove", (ev) => { rectsDirty = rectsDirty || !attn; onMove(ev); }, o);
  window.addEventListener("pointerdown", (ev) => { rectsDirty = true; onDown(ev); }, o);
  window.addEventListener("focusin", (ev) => { rectsDirty = true; onFocus(ev); }, o);
  window.addEventListener("scroll", dirty, o);
  window.addEventListener("resize", dirty, { passive: true });
  document.addEventListener("visibilitychange", onVis);
}

function reset(e: Eye) {
  for (const p of ["--ex", "--ey", "--eb"]) e.el.style.removeProperty(p);
  e.wx = e.wy = e.wb = "";
  e.x = e.y = 0;
}

/** Registers an orb element. Returns an unregister function. */
export function registerEye(el: HTMLElement | SVGElement, mode: EyeMode): () => void {
  wire();
  const now = typeof performance !== "undefined" ? performance.now() : 0;
  const e: Eye = { el, mode, x: 0, y: 0, ix: 0, iy: 0, cx: 0, cy: 0, nextSaccade: now + rand(300, 2200), nextBlink: now + rand(2500, 8000), blinkAt: -1e9, wx: "", wy: "", wb: "" };
  eyes.add(e);
  rectsDirty = true;
  wake();
  return () => { eyes.delete(e); };
}

/** Test hook. */
export const __eyes = { count: () => eyes.size };
