"use client";

import { useEffect, useRef } from "react";

/**
 * Deep-space backdrop — one 2D canvas rendered at devicePixelRatio (cap 2 on touch, 2.5 desktop):
 *  - 3 depth-of-field star layers: far = tiny/sharp, near = larger soft glow; colour temperature
 *    from warm white → ice → violet; individual twinkle phases; pointer/scroll parallax
 *  - drifting violet/blue nebula (pre-rendered once, slow Lissajous drift)
 *  - ringed gas giant: banded surface texture that scrolls (rotation), terminator shading,
 *    atmospheric rim light, ring with Cassini gaps + ring shadow on the planet
 *  - 2 satellites on tilted orbits with blinking nav lights, occasional shooting stars
 * Pauses when the tab is hidden; prefers-reduced-motion → one static frame.
 * Film grain + vignette are a CSS overlay (see .si-grain / .si-vignette).
 */

type Star = { x: number; y: number; z: number; r: number; tw: number; ts: number; c: string };
type Meteor = { x: number; y: number; vx: number; vy: number; life: number };

// colour temperature: warm → neutral → ice → blue → violet
const TEMPS = ["#fff4e0", "#ffffff", "#e6f0ff", "#c4defd", "#a9d8ff", "#c7b8ff"];

function makeSurface(R: number, dpr: number) {
  // seamless horizontal band texture, 2× circumference wide so it can scroll
  const W = Math.ceil(R * 4 * dpr), H = Math.ceil(R * 2 * dpr);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  if (!g) return c;
  const base = g.createLinearGradient(0, 0, 0, H);
  const stops: [number, string][] = [
    [0, "#9cc6f5"], [0.12, "#5d8fd2"], [0.2, "#7ea9e4"], [0.31, "#3b679f"], [0.4, "#6a98d6"],
    [0.47, "#c8def7"], [0.53, "#7aa3d8"], [0.62, "#2f5487"], [0.7, "#5b86c2"], [0.8, "#2a4877"],
    [0.9, "#4d77b0"], [1, "#1d355d"],
  ];
  for (const [o, col] of stops) base.addColorStop(o, col);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  // turbulent streaks (periodic in x so the seam is invisible)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) {
    const y = rnd() * H, hgt = (0.004 + rnd() * 0.02) * H, a = 0.04 + rnd() * 0.1;
    const light = rnd() > 0.5;
    g.fillStyle = light ? `rgba(230,242,255,${a})` : `rgba(10,24,52,${a})`;
    g.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const yy = y + Math.sin((x / W) * Math.PI * 2 * (1 + ((i % 3)))) * hgt * 1.5;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    for (let x = W; x >= 0; x -= 8) {
      const yy = y + hgt + Math.sin((x / W) * Math.PI * 2 * (1 + ((i % 3))) + 1) * hgt * 1.5;
      g.lineTo(x, yy);
    }
    g.fill();
  }
  // a storm oval
  g.fillStyle = "rgba(220,236,255,0.35)";
  g.beginPath(); g.ellipse(W * 0.3, H * 0.64, R * 0.22 * dpr, R * 0.07 * dpr, 0, 0, 6.283); g.fill();
  g.fillStyle = "rgba(40,80,140,0.45)";
  g.beginPath(); g.ellipse(W * 0.3, H * 0.64, R * 0.12 * dpr, R * 0.035 * dpr, 0, 0, 6.283); g.fill();
  g.fillStyle = "rgba(220,236,255,0.35)";
  g.beginPath(); g.ellipse(W * 0.8, H * 0.64, R * 0.22 * dpr, R * 0.07 * dpr, 0, 0, 6.283); g.fill();
  return c;
}

export function AnimatedBg() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    let w = 0, h = 0, raf = 0, t = 0, last = 0;
    let stars: Star[] = [];
    let meteors: Meteor[] = [];
    let haze: HTMLCanvasElement | null = null;
    let surface: HTMLCanvasElement | null = null;
    let R = 0;
    let px = 0, py = 0, tx = 0, ty = 0;

    const buildHaze = () => {
      const c = document.createElement("canvas");
      const s = 0.5; // nebula is soft by nature; half-res is invisible
      c.width = Math.max(1, Math.floor(w * 1.2 * s)); c.height = Math.max(1, Math.floor(h * 1.2 * s));
      const g = c.getContext("2d");
      if (!g) return null;
      const W = c.width, H = c.height;
      const blob = (x: number, y: number, r: number, col: string) => {
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, col); gr.addColorStop(0.5, col.replace(/[\d.]+\)$/, (m) => `${parseFloat(m) * 0.4})`)); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      };
      blob(W * 0.15, H * 0.25, W * 0.5, "rgba(124, 92, 255, 0.17)");
      blob(W * 0.32, H * 0.12, W * 0.25, "rgba(190, 120, 255, 0.08)");
      blob(W * 0.85, H * 0.7, W * 0.55, "rgba(40, 120, 255, 0.15)");
      blob(W * 0.55, H * 1.0, W * 0.6, "rgba(80, 200, 255, 0.08)");
      return c;
    };

    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(coarse ? 260 : 420, Math.floor((w * h) / 3600));
      stars = Array.from({ length: n }, () => {
        const roll = Math.random();
        const z = roll < 0.62 ? 0 : roll < 0.9 ? 1 : 2;
        return {
          x: Math.random() * w, y: Math.random() * h, z,
          r: z === 0 ? 0.35 + Math.random() * 0.35 : z === 1 ? 0.6 + Math.random() * 0.45 : 1 + Math.random() * 0.7,
          tw: Math.random() * 6.28, ts: 0.6 + Math.random() * 1.8,
          c: TEMPS[(Math.random() * TEMPS.length) | 0],
        };
      });
      haze = buildHaze();
      R = Math.round(Math.min(w, h) * (w > 900 ? 0.15 : 0.2));
      surface = makeSurface(R, dpr);
    };

    const ringPath = (rx: number, ry: number, front: boolean) => {
      ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, front ? 0 : Math.PI, front ? Math.PI : 2 * Math.PI);
    };
    const RINGS: [number, number, string][] = [ // radius factor, width, colour
      [1.45, 3, "rgba(150,195,245,0.28)"], [1.55, 5, "rgba(190,225,255,0.42)"], [1.66, 2, "rgba(140,180,230,0.18)"],
      [1.74, 6, "rgba(205,232,255,0.5)"], [1.86, 2.5, "rgba(167,139,250,0.28)"], [1.95, 1, "rgba(200,225,255,0.25)"],
    ];
    const TILT = -0.36, FLAT = 0.24;

    const drawRing = (cx: number, cy: number, front: boolean) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(TILT);
      for (const [f, lw, col] of RINGS) {
        ctx.strokeStyle = col; ctx.lineWidth = lw * (R / 90);
        ringPath(R * f, R * f * FLAT, front); ctx.stroke();
      }
      ctx.restore();
    };

    const drawPlanet = () => {
      if (!surface) return;
      const cx = w * (w > 900 ? 0.84 : 0.86) + px * 8, cy = h * 0.2 + py * 8;
      // halo
      const atm = ctx.createRadialGradient(cx, cy, R * 0.95, cx, cy, R * 1.7);
      atm.addColorStop(0, "rgba(110,180,255,0.24)"); atm.addColorStop(0.4, "rgba(90,150,255,0.07)"); atm.addColorStop(1, "rgba(90,150,255,0)");
      ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, R * 1.7, 0, 6.283); ctx.fill();
      drawRing(cx, cy, false);
      // body: scrolling band texture inside the disc, axis tilted to match ring
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.clip();
      ctx.translate(cx, cy); ctx.rotate(TILT);
      const sw = R * 4, off = ((t * 0.006 * R) % (sw / 2));
      ctx.drawImage(surface, -R - off, -R, sw, R * 2);
      ctx.rotate(-TILT); ctx.translate(-cx, -cy);
      // spherical shading: lit from upper-left
      const lit = ctx.createRadialGradient(cx - R * 0.45, cy - R * 0.5, R * 0.05, cx - R * 0.1, cy - R * 0.1, R * 1.25);
      lit.addColorStop(0, "rgba(255,255,255,0.35)"); lit.addColorStop(0.35, "rgba(255,255,255,0)");
      lit.addColorStop(0.7, "rgba(3,6,15,0.55)"); lit.addColorStop(1, "rgba(3,6,15,0.96)");
      ctx.fillStyle = lit; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      // ring shadow band across the disc
      ctx.translate(cx, cy); ctx.rotate(TILT);
      ctx.strokeStyle = "rgba(3,6,15,0.45)"; ctx.lineWidth = R * 0.09;
      ctx.beginPath(); ctx.ellipse(R * 0.05, R * 0.16, R * 1.62, R * 1.62 * FLAT, 0, 0, Math.PI); ctx.stroke();
      ctx.restore();
      // atmospheric rim light (fresnel) on the lit limb
      const rim = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R * 1.02);
      rim.addColorStop(0, "rgba(127,220,255,0)"); rim.addColorStop(0.85, "rgba(150,215,255,0.35)"); rim.addColorStop(1, "rgba(150,215,255,0)");
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, 6.283); ctx.clip();
      ctx.fillStyle = rim; ctx.globalAlpha = 1; ctx.fillRect(cx - R * 1.1, cy - R * 1.1, R * 2.2, R * 2.2);
      ctx.restore();
      drawRing(cx, cy, true);
      // satellites
      for (let i = 0; i < 2; i++) {
        const a = t * (i ? -0.004 : 0.0062) + i * 2.4;
        const orx = R * (i ? 2.35 : 1.25), ory = orx * (i ? 0.38 : 0.55);
        const tilt = i ? 0.5 : -0.9;
        const ox = Math.cos(a) * orx, oy = Math.sin(a) * ory;
        const sx = cx + ox * Math.cos(tilt) - oy * Math.sin(tilt), sy = cy + ox * Math.sin(tilt) + oy * Math.cos(tilt);
        const behind = Math.sin(a) < 0 && Math.hypot(sx - cx, sy - cy) < R;
        if (behind) continue;
        ctx.fillStyle = "#e9f4ff"; ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 2, 2);
        ctx.fillStyle = "rgba(157,183,217,0.85)";
        ctx.fillRect(Math.round(sx) - 4, Math.round(sy) - 0.5, 2.5, 1); ctx.fillRect(Math.round(sx) + 1.5, Math.round(sy) - 0.5, 2.5, 1);
        if (((t + i * 37) % 90) < 8) {
          ctx.fillStyle = i ? "rgba(255,107,138,0.95)" : "rgba(127,220,255,0.95)";
          ctx.beginPath(); ctx.arc(sx, sy, 2.2, 0, 6.283); ctx.fill();
        }
      }
    };

    const frame = (now = 0) => {
      // Touch devices: ~30fps is plenty for a backdrop and halves battery/CPU cost.
      if (coarse && !reduce && last && now - last < 31) { raf = requestAnimationFrame(frame); return; }
      // fixed ~60fps step so 120Hz screens don't double speed
      const dt = last ? Math.min(3, (now - last) / 16.67) : 1; last = now; t += dt;
      px += (tx - px) * 0.04; py += (ty - py) * 0.04;
      ctx.fillStyle = "#03060f"; ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "rgba(10,22,52,0.55)"); g.addColorStop(0.6, "rgba(3,6,15,0)"); g.addColorStop(1, "rgba(14,12,40,0.4)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      if (haze) {
        const dx = Math.sin(t * 0.0011) * w * 0.05 - px * 12 - w * 0.1, dy = Math.cos(t * 0.0008) * h * 0.04 - py * 12 - h * 0.1;
        ctx.drawImage(haze, dx, dy, w * 1.2, h * 1.2);
      }
      for (const s of stars) {
        if (!reduce) { s.y += (s.z + 1) * 0.04 * dt; if (s.y > h + 3) { s.y = -3; s.x = Math.random() * w; } }
        const k = (s.z + 1) * 7;
        const x = s.x + px * k, y = s.y + py * k;
        const tw = 0.5 + 0.5 * Math.sin(t * 0.035 * s.ts + s.tw);
        const a = (s.z === 0 ? 0.45 : s.z === 1 ? 0.65 : 0.85) * (0.55 + 0.45 * tw);
        ctx.globalAlpha = a; ctx.fillStyle = s.c;
        if (s.z === 0) ctx.fillRect(x, y, s.r * 1.6, s.r * 1.6); // sub-pixel crisp dots
        else { ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.283); ctx.fill(); }
        if (s.z === 2) {
          ctx.globalAlpha = a * 0.18; ctx.beginPath(); ctx.arc(x, y, s.r * 3.5, 0, 6.283); ctx.fill();
          if (tw > 0.85) { // diffraction spikes on the brightest
            ctx.globalAlpha = (tw - 0.85) * 3; ctx.fillRect(x - s.r * 5, y - 0.25, s.r * 10, 0.5); ctx.fillRect(x - 0.25, y - s.r * 5, 0.5, s.r * 10);
          }
        }
      }
      ctx.globalAlpha = 1;
      drawPlanet();
      if (!reduce) {
        if (Math.random() < 0.0035 * dt && meteors.length < 2) {
          const ang = Math.PI * (0.12 + Math.random() * 0.16), sp = 10 + Math.random() * 6;
          meteors.push({ x: Math.random() * w * 0.8, y: Math.random() * h * 0.4, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1 });
        }
        meteors = meteors.filter((m) => m.life > 0);
        for (const m of meteors) {
          m.x += m.vx * dt; m.y += m.vy * dt; m.life -= 0.022 * dt;
          const tail = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 10, m.y - m.vy * 10);
          tail.addColorStop(0, `rgba(240,248,255,${m.life})`); tail.addColorStop(1, "rgba(127,220,255,0)");
          ctx.strokeStyle = tail; ctx.lineWidth = 1.2; ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - m.vx * 10, m.y - m.vy * 10); ctx.stroke();
        }
        raf = requestAnimationFrame(frame);
      }
    };

    const onMove = (e: PointerEvent) => { tx = e.clientX / Math.max(w, 1) - 0.5; ty = e.clientY / Math.max(h, 1) - 0.5; };
    const onScroll = () => { ty = Math.min(1, window.scrollY / 1200) - 0.5; };
    const onVis = () => { cancelAnimationFrame(raf); last = 0; if (started && !document.hidden && !reduce) raf = requestAnimationFrame(frame); };

    // Defer the backdrop until the page is idle so it never competes with first paint / hydration.
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      resize();
      frame();
      canvas.style.opacity = "1";
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    // Phones: wait for the load event + a longer idle window (or the first touch/scroll) so the one-off
    // texture build never lands inside hydration. Desktop keeps the quicker reveal.
    const kick = () => { clearTimeout(idleId); if (ric) ric(start, { timeout: 1500 }); else start(); };
    const delay = coarse ? 3500 : 1200;
    let idleId = 0;
    const arm = () => { idleId = window.setTimeout(kick, delay); };
    if (document.readyState === "complete") arm(); else window.addEventListener("load", arm, { once: true });
    if (coarse) { window.addEventListener("touchstart", kick, { once: true, passive: true }); window.addEventListener("scroll", kick, { once: true, passive: true }); }
    const ro = new ResizeObserver(() => { if (!started) return; resize(); if (reduce) frame(); });
    ro.observe(canvas);
    if (!reduce) {
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("scroll", onScroll, { passive: true });
      document.addEventListener("visibilitychange", onVis);
    }
    return () => {
      clearTimeout(idleId); cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener("load", arm); window.removeEventListener("touchstart", kick); window.removeEventListener("scroll", kick);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0" style={{ zIndex: 0 }} aria-hidden>
      <canvas ref={ref} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, transition: "opacity 900ms cubic-bezier(.2,.8,.2,1)" }} />
      <div className="si-vignette absolute inset-0" />
      <div className="si-grain absolute inset-0" />
    </div>
  );
}
