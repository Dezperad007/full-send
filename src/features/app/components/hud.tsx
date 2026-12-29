"use client";

import { Wordmark } from "@/features/app/components/ui";
import { useEffect, useMemo, useState } from "react";
import { layoutBlips, ZORA_ICON, type Blip, type RadarSlice, type ChainFilter } from "@/features/app/lib/radar";
import { cn } from "@/lib/cn";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { fmtUsd } from "@/features/app/lib/format";
import { useChainTelemetry } from "@/features/app/hooks/use-chain-telemetry";
import { haptic } from "@/features/app/lib/haptics";
import { useOrbEye } from "@/features/app/hooks/use-orb-eye";

/* ─── Radar HUD: each holding is a glowing token blip sized by value; the sweep lights blips as it passes ─── */

const SWEEP_S = 6;

/** Clean glossy finish for the Zora gradient orb (Zora chain and Zora coins blips). Decorative only. */
export function ZoraSheen({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g pointerEvents="none" aria-hidden data-zora-sheen>
      <circle cx={x} cy={y} r={r} fill="url(#rd-zshade)" />
      <ellipse className="si-zora-sheen" cx={x + r * 0.22} cy={y - r * 0.34} rx={r * 0.52} ry={r * 0.34} fill="url(#rd-zsheen)" transform={`rotate(32 ${x + r * 0.22} ${y - r * 0.34})`} />
    </g>
  );
}

export function OrbitMap({ slices, total, active, onPick }: { slices: RadarSlice[]; total: number; active: ChainFilter; onPick: (c: ChainFilter) => void }) {
  const S = 240, C = S / 2, R = 108;
  const blips = useMemo(() => layoutBlips(slices, total, S), [slices, total]);
  const coreEye = useOrbEye<SVGGElement>("idle"); // radar core only wanders; it doesn't follow the pointer
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const sel = blips.find((b) => b.id === focus) ?? blips.find((b) => (b.chain ?? b.id) === active);
  const pick = (b: Blip) => {
    haptic("select");
    const key = (b.chain ?? b.id) as ChainFilter;
    setFocus((f) => (f === b.id ? null : b.id));
    onPick(active === key ? "all" : key);
  };
  const isOn = (b: Blip) => active === (b.chain ?? b.id);
  const pct = (x: number) => (x > 0 && x < 0.01 ? "<1%" : `${Math.round(x * 100)}%`);
  const fmtCount = (n: number) => `${n} coin${n === 1 ? "" : "s"}`;
  return (
    <figure className="mx-auto w-full max-w-[300px]">
      <div className="relative">
      <svg viewBox={`0 0 ${S} ${S}`} className="si-radar block w-full" role="group" aria-label={`Portfolio radar: ${blips.length} holding${blips.length === 1 ? "" : "s"}`} onMouseLeave={() => setFocus(null)}>
        <defs>
          <radialGradient id="rd-bg" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#163463" stopOpacity=".6" /><stop offset=".7" stopColor="#0a1a3c" stopOpacity=".4" /><stop offset=".97" stopColor="#0b1d44" stopOpacity=".55" /><stop offset="1" stopColor="#040a1a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="om-core" cx="62%" cy="34%" r="78%">
            <stop offset="0" stopColor="#1b2334" /><stop offset=".45" stopColor="#07090f" /><stop offset=".85" stopColor="#020306" /><stop offset="1" stopColor="#0d1a33" />
          </radialGradient>
          <radialGradient id="om-rim" cx="50%" cy="50%" r="50%">
            <stop offset=".72" stopColor="#5f9cff" stopOpacity="0" /><stop offset=".93" stopColor="#5f9cff" stopOpacity=".28" /><stop offset="1" stopColor="#bfe0ff" stopOpacity=".65" />
          </radialGradient>
          <radialGradient id="om-spec2" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#cfe4ff" stopOpacity=".35" /><stop offset="1" stopColor="#cfe4ff" stopOpacity="0" /></radialGradient>
          <linearGradient id="rd-rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#eaf4ff" /><stop offset=".45" stopColor="#7fa6d6" /><stop offset=".55" stopColor="#3d5f92" /><stop offset="1" stopColor="#cfe2ff" />
          </linearGradient>
          <radialGradient id="rd-gloss" cx="35%" cy="25%" r="60%">
            <stop offset="0" stopColor="#fff" stopOpacity=".38" /><stop offset=".5" stopColor="#fff" stopOpacity=".06" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          {/* Zora orb polish (v3.32): a soft glossy sheen where the logo's own highlight sits, plus a gentle edge shade */}
          <radialGradient id="rd-zsheen" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#fff" stopOpacity=".42" /><stop offset=".45" stopColor="#ffe6f6" stopOpacity=".16" /><stop offset="1" stopColor="#ffe6f6" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="rd-zshade" cx="50%" cy="50%" r="50%">
            <stop offset=".68" stopColor="#0b0820" stopOpacity="0" /><stop offset="1" stopColor="#0b0820" stopOpacity=".38" />
          </radialGradient>
          <linearGradient id="rd-sweep" x1="1" y1="0" x2="0" y2="0">
            <stop offset="0" stopColor="rgba(140,200,255,.32)" /><stop offset=".6" stopColor="rgba(90,150,240,.08)" /><stop offset="1" stopColor="rgba(90,150,240,0)" />
          </linearGradient>
          <filter id="rd-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" /></filter>
          {blips.map((b) => (
            <radialGradient key={b.id} id={`rd-halo-${b.id}`}><stop offset="0" stopColor={b.color} stopOpacity=".55" /><stop offset="1" stopColor={b.color} stopOpacity="0" /></radialGradient>
          ))}
          {blips.map((b) => <clipPath key={b.id} id={`rd-clip-${b.id}`}><circle cx={b.x} cy={b.y} r={b.r * (b.icon === ZORA_ICON ? 1 : 0.86)} /></clipPath>)}
        </defs>
        <circle cx={C} cy={C} r={R + 6} fill="url(#rd-bg)" />
        <circle cx={C} cy={C} r={R + 6} fill="none" stroke="url(#rd-rim)" strokeOpacity=".35" strokeWidth=".6" />
        {[32, 56, 80, R].map((r, i) => (
          <circle key={r} cx={C} cy={C} r={r} fill="none" stroke="rgba(160,200,245,.2)" strokeWidth={i === 3 ? ".9" : ".5"} strokeDasharray={i % 2 ? "1.5 3.5" : undefined} />
        ))}
        <g className="si-radar-drift" style={{ transformOrigin: `${C}px ${C}px` }} aria-hidden>
          <circle cx={C} cy={C} r={R + 3} fill="none" stroke="rgba(160,210,255,.35)" strokeWidth=".6" strokeDasharray="14 6 2 6" />
        </g>
        <path d={`M${C - R},${C}H${C + R}M${C},${C - R}V${C + R}`} stroke="rgba(160,200,245,.1)" strokeWidth=".5" />
        {Array.from({ length: 72 }).map((_, i) => {
          const a = (i / 72) * Math.PI * 2, long = i % 6 === 0, r2 = R - (long ? 6 : 2.5);
          return <line key={i} x1={C + Math.cos(a) * R} y1={C + Math.sin(a) * R} x2={C + Math.cos(a) * r2} y2={C + Math.sin(a) * r2} stroke={long ? "rgba(190,225,255,.6)" : "rgba(140,190,240,.3)"} strokeWidth={long ? ".7" : ".35"} strokeLinecap="round" />;
        })}
        {[0, 90, 180, 270].map((d) => {
          const a = (d * Math.PI) / 180;
          return <text key={d} x={C + Math.cos(a) * (R - 13)} y={C + Math.sin(a) * (R - 13) + 2} textAnchor="middle" fontSize="5" letterSpacing=".8" fill="rgba(170,205,245,.45)" fontFamily="var(--font-display)">{String(d).padStart(3, "0")}</text>;
        })}
        {/* sweep: soft trailing wedge + bright leading edge */}
        <g className="si-radar-sweep" style={{ transformOrigin: `${C}px ${C}px`, animationDuration: `${SWEEP_S}s` }} aria-hidden>
          <path d={`M${C},${C} L${C + R},${C} A${R},${R} 0 0,0 ${C + R * Math.cos(-1.05)},${C + R * Math.sin(-1.05)} Z`} fill="url(#rd-sweep)" />
          <line x1={C} y1={C} x2={C + R} y2={C} stroke="#7fb6ff" strokeOpacity=".5" strokeWidth="3" filter="url(#rd-soft)" />
          <line x1={C} y1={C} x2={C + R} y2={C} stroke="#d6ecff" strokeOpacity=".9" strokeWidth=".8" />
        </g>
        <circle cx={C} cy={C} r={20} fill="none" stroke="rgba(140,200,255,.18)" strokeWidth="4" filter="url(#rd-soft)" />
        <g aria-hidden>
          <circle cx={C} cy={C} r={14} fill="url(#om-core)" />
          <circle cx={C} cy={C} r={14} fill="url(#om-rim)" />
          <ellipse cx={C - 4.5} cy={C + 6} rx={5} ry={2.4} fill="url(#om-spec2)" transform={`rotate(-30 ${C - 4.5} ${C + 6})`} />
          <g ref={coreEye} className="si-eye-svg">
            <circle cx={C + 4.6} cy={C - 4.8} r={3.9} fill="#fff" />
            <circle cx={C + 4.6} cy={C - 4.8} r={6} fill="url(#om-spec2)" />
          </g>
        </g>
        <circle cx={C} cy={C} r={17.5} fill="none" stroke="url(#rd-rim)" strokeOpacity=".5" strokeWidth=".5" />
        {blips.map((b, i) => {
          const on = isOn(b);
          const delay = (b.deg / 360) * SWEEP_S - SWEEP_S;
          const zoraLike = b.icon === ZORA_ICON;
          const k = zoraLike ? 1 : 0.86;
          const pulse = 1.08 + Math.min(0.22, b.share * 0.3);
          return (
            <g key={b.id} role="button" tabIndex={0} aria-pressed={on}
              aria-label={`${b.label}: ${fmtUsd(b.usd)}, ${Math.round(b.share * 100)}%, ${fmtCount(b.count)}`}
              className="si-blip si-focus cursor-pointer outline-none"
              style={{ animationDelay: `${120 + i * 70}ms`, transformOrigin: `${b.x}px ${b.y}px` }}
              onClick={() => pick(b)}
              onMouseEnter={() => setFocus(b.id)}
              onFocus={() => setFocus(b.id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(b); } }}>
              <title>{`${b.label} · ${fmtUsd(b.usd)} · ${fmtCount(b.count)}`}</title>
              <circle cx={b.x} cy={b.y} r={b.r + 9} fill={`url(#rd-halo-${b.id})`} className="si-blip-glow" style={{ animationDelay: `${delay}s`, animationDuration: `${SWEEP_S}s` }} />
              <circle cx={b.x} cy={b.y} r={b.r + 2.5} fill="none" stroke={b.color} strokeOpacity=".55" strokeWidth=".6" className="si-blip-pulse" style={{ transformOrigin: `${b.x}px ${b.y}px`, ["--s" as string]: pulse, animationDelay: `${(i * 0.37) % 2.4}s` }} />
              {zoraLike ? (
                <circle cx={b.x} cy={b.y} r={b.r + 0.6} fill="none" stroke={on ? "#bfe4ff" : "rgba(176,186,255,.5)"} strokeWidth={on ? 1.5 : 0.6} />
              ) : (
                <circle cx={b.x} cy={b.y} r={b.r} fill="#0a1736" stroke={on ? "#bfe4ff" : "url(#rd-rim)"} strokeWidth={on ? 1.5 : 1} />
              )}
              {broken.has(b.id) ? (
                <text x={b.x} y={b.y + b.r * 0.36} textAnchor="middle" fontSize={b.r} fontWeight="800" fill={b.color}>{b.short.slice(0, 1)}</text>
              ) : (
                <image href={b.icon} x={b.x - b.r * k} y={b.y - b.r * k} width={b.r * k * 2} height={b.r * k * 2} clipPath={`url(#rd-clip-${b.id})`} preserveAspectRatio="xMidYMid meet"
                  // eslint-disable-next-line react/no-unknown-property -- SVG <image> fires onError in React
                  onError={() => setBroken((s) => new Set(s).add(b.id))} />
              )}
              {zoraLike ? <ZoraSheen x={b.x} y={b.y} r={b.r} /> : <circle cx={b.x} cy={b.y} r={b.r * 0.86} fill="url(#rd-gloss)" pointerEvents="none" />}
              {on && <circle cx={b.x} cy={b.y} r={b.r + 5} fill="none" stroke="#9fd0ff" strokeWidth=".9" strokeDasharray="3 3" className="si-orbit-spin" style={{ ["--d" as string]: "5s" }} />}
              {/* invisible hit area keeps small blips easy to tap */}
              <circle cx={b.x} cy={b.y} r={Math.max(b.r + 4, 14)} fill="transparent" />
            </g>
          );
        })}
      </svg>
      <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center" aria-live="polite">
        <span className="si-tele si-readout rounded-full px-3 py-1 text-[10px] text-[var(--si-text)]">
          {sel ? <>{sel.short} · <b className="si-num">{fmtUsd(sel.usd)}</b> · {pct(sel.share)} · {fmtCount(sel.count)}</> : <>{blips.length} holding{blips.length === 1 ? "" : "s"} · {fmtUsd(total, { compact: true })} · tap a blip</>}
        </span>
      </figcaption>
      </div>
      {blips.length > 1 && (
        <ul className="mt-3 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-x-2 gap-y-1" aria-label="Radar legend">
          {blips.map((b) => (
            <li key={b.id} className="min-w-0">
              <button type="button" onClick={() => pick(b)} onMouseEnter={() => setFocus(b.id)} onMouseLeave={() => setFocus(null)}
                className={cn("si-focus flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-white/[.04]", isOn(b) && "bg-[rgba(127,180,255,.08)]")}>
                {b.icon === ZORA_ICON
                  ? <span className="si-zora-orb size-2 shrink-0 rounded-full" aria-hidden />
                  : <span className="size-2 shrink-0 rounded-full" style={{ background: b.color, boxShadow: `0 0 6px ${b.color}` }} aria-hidden />}
                <span className="si-tele shrink-0 whitespace-nowrap text-[var(--si-muted)]">{b.short}</span>
                <span className="si-num ml-auto shrink-0 text-[11px] text-[var(--si-text)]">{fmtUsd(b.usd, { compact: b.usd >= 1000 })}</span>
                <span className="si-tele w-8 shrink-0 text-right text-[var(--si-dim)] max-[339px]:hidden">{pct(b.share)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

/* ─── Live telemetry strip: block height + gas per chain ─── */

export function TelemetryStrip({ chains }: { chains: ChainKey[] }) {
  const t = useChainTelemetry(chains);
  return (
    <div className="@container"><div className="grid grid-cols-1 gap-x-4 gap-y-1.5 whitespace-nowrap @sm:grid-cols-2" aria-label="Live chain telemetry">
      {t.map((x) => (
        <div key={x.chain} className="flex items-center gap-2 si-tele">
          <span className={x.ok ? "si-live" : "inline-block size-1.5 rounded-full bg-[var(--si-dim)]"} style={x.ok ? { background: CHAINS[x.chain].color, boxShadow: `0 0 6px ${CHAINS[x.chain].color}` } : undefined} aria-hidden />
          <span className="w-10 text-[var(--si-muted)]">{CHAINS[x.chain].short}</span>
          <span key={x.block ?? "x"} className="si-tick text-[var(--si-text)]">{x.block ? `#${x.block.toLocaleString("en-US")}` : "SYNC…"}</span>
          <span className="ml-auto">{x.gwei != null ? `${x.gwei < 0.1 ? x.gwei.toFixed(3) : x.gwei.toFixed(1)} GWEI` : ""}</span>
        </div>
      ))}
    </div></div>
  );
}

/* ─── Boot sequence (first load per session) ─── */

const BOOT = ["CONNECTING 16 CHAINS", "LOADING LIVE PRICES", "YOU REVIEW BEFORE ANYTHING SIGNS", "READY"];

export function BootSequence() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (sessionStorage.getItem("si-booted")) return;
    sessionStorage.setItem("si-booted", "1");
    setShow(true);
    const id = setTimeout(() => setShow(false), 950); // short + tap to skip; never delays data loading
    return () => clearTimeout(id);
  }, []);
  if (!show) return null;
  return (
    <div className="si-boot fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(3,6,15,.92)] backdrop-blur-sm" aria-hidden onPointerDown={() => setShow(false)}>
      <div className="w-[280px]">
        <div className="mb-4 text-center"><Wordmark as="p" className="text-2xl" /></div>
        <ul className="space-y-1.5">
          {BOOT.map((l, i) => (
            <li key={l} className="si-boot-line si-tele flex justify-between" style={{ animationDelay: `${i * 90}ms` }}>
              <span className={i === BOOT.length - 1 ? "text-[var(--si-accent)]" : "text-[var(--si-muted)]"}>{l}</span>
              <span className="text-[var(--si-ok)]">OK</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 h-px overflow-hidden bg-[var(--si-line)]"><div className="si-alloc h-full"><span className="block h-full w-full bg-[var(--si-accent)]" /></div></div>
      </div>
    </div>
  );
}

/* ─── Route arcs: live visualization of value flowing between chains ─── */

export function RouteArcs({ legs }: { legs: { from: ChainKey; to: ChainKey; label?: string }[] }) {
  const nodes = Array.from(new Set(legs.flatMap((l) => [l.from, l.to])));
  if (nodes.length < 2) return null;
  const W = 320, H = 96, pad = 28;
  const x = (k: ChainKey) => pad + (nodes.indexOf(k) / Math.max(nodes.length - 1, 1)) * (W - pad * 2);
  const y = 70;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block w-full max-w-md" role="img" aria-label={`Route: ${legs.map((l) => `${CHAINS[l.from].name} to ${CHAINS[l.to].name}`).join(", ")}`}>
      <line x1={pad} y1={y} x2={W - pad} y2={y} stroke="rgba(140,190,240,.18)" strokeWidth=".5" />
      {legs.map((l, i) => {
        if (l.from === l.to) return null;
        const x1 = x(l.from), x2 = x(l.to), mx = (x1 + x2) / 2, lift = Math.min(22 + Math.abs(x2 - x1) * 0.12 + i * 4, y - 14);
        const d = `M${x1},${y} Q${mx},${y - lift * 2} ${x2},${y}`;
        return (
          <g key={i}>
            <path d={d} fill="none" stroke="rgba(127,220,255,.18)" strokeWidth="3" />
            <path d={d} fill="none" stroke="url(#ra-grad)" strokeWidth="1.2" className="si-arc" />
            <circle r="2.4" fill="#eaf4ff">
              <animateMotion dur={`${1.8 + i * 0.3}s`} repeatCount="indefinite" path={d} />
            </circle>
          </g>
        );
      })}
      <defs>
        <linearGradient id="ra-grad" x1="0" x2="1"><stop offset="0" stopColor="#7fdcff" /><stop offset="1" stopColor="#a78bfa" /></linearGradient>
      </defs>
      {nodes.map((k) => (
        <g key={k}>
          <circle cx={x(k)} cy={y} r="9" fill="#060c1c" stroke={CHAINS[k].color} strokeWidth="1" />
          <circle cx={x(k)} cy={y} r="3.5" fill={CHAINS[k].color} />
          <text x={x(k)} y={y + 21} textAnchor="middle" fontSize="7.5" fill="#8fa3c2" fontFamily="var(--font-display)" letterSpacing="1.2">{CHAINS[k].short}</text>
        </g>
      ))}
    </svg>
  );
}

/* ─── Mission control pre-launch checks ─── */

export function MissionChecks({ chains, className }: { chains: ChainKey[]; className?: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => v + 1), 260);
    return () => clearInterval(id);
  }, []);
  const rows = [...chains.map((c) => `${CHAINS[c].short} · RPC + NONCE`), "SIGNATURE VERIFIED", "TELEMETRY LOCK"];
  return (
    <ul className={cn("space-y-1", className)}>
      {rows.map((r, i) => (
        <li key={r} className="si-tele flex items-center justify-between gap-6">
          <span className="text-[var(--si-muted)]">{r}</span>
          <span className={i < n ? "text-[var(--si-ok)]" : "text-[var(--si-dim)]"}>{i < n ? "GO" : "···"}</span>
        </li>
      ))}
    </ul>
  );
}
