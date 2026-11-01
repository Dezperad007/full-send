import { safeLogo } from "@/lib/server/token-index";
/* eslint-disable @next/next/no-img-element */
/**
 * Composed share cards (Chrome Orbit theme) for next/og ImageResponse.
 * Pure layout; every input is pre-validated (no free text). Logos are pre-fetched to data URIs with a hard timeout.
 */
import fs from "fs";
import path from "path";
import type { CSSProperties, ReactElement } from "react";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import type { ShareKind } from "@/features/app/lib/share-copy";

export type CardKind = ShareKind | "request" | "brand";
export type CardData = {
  kind: CardKind;
  count: number;
  chains: ChainKey[];
  target: string | null;
  from: string[];
  dest: ChainKey | null;
  cad: string | null;
  usd: number | null;
  /** Request cards only. */
  amount?: string;
  sym?: string;
  payee?: string;
  split?: number | null;
  /** data: URIs, resolved by the route. */
  logos: { target?: string; chain: Partial<Record<ChainKey, string>>; from: Record<string, string> };
  host: string;
};

// ─── palette ────────────────────────────────────────────────────────────────
const INK = "#02050D";
const ICE = "#7FDCFF";
const STEEL = "#B9CBE6";
const DIM = "#6F86A8";
const CHROME = "linear-gradient(180deg, #FFFFFF 0%, #DCE8F8 38%, #8FA6C6 52%, #E9F2FF 70%, #A9BEDB 100%)";
const BLUE_METAL = "linear-gradient(135deg, #BFE0FF 0%, #4C8DFF 35%, #1B3F9A 60%, #7FB7FF 100%)";
const ABS: CSSProperties = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, display: "flex" };

// ─── fonts (static instances, OFL) ──────────────────────────────────────────
type CardFont = { name: string; data: Buffer; weight: 500 | 700 | 800; style: "normal" };
let fontCache: CardFont[] | null = null;
export function cardFonts() {
  if (fontCache) return fontCache;
  const dir = path.join(process.cwd(), "src/assets/fonts");
  const load = (f: string) => { try { return fs.readFileSync(path.join(dir, f)); } catch { return null; } };
  const out: CardFont[] = [];
  const o = load("Orbitron-ExtraBold.ttf"), m = load("InterTight-Medium.ttf"), b = load("InterTight-Bold.ttf");
  if (o) out.push({ name: "Orbitron", data: o, weight: 800, style: "normal" });
  if (m) out.push({ name: "Body", data: m, weight: 500, style: "normal" });
  if (b) out.push({ name: "Body", data: b, weight: 700, style: "normal" });
  return (fontCache = out);
}

// ─── deterministic starfield ────────────────────────────────────────────────
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function Stars({ seed, w, h }: { seed: number; w: number; h: number }) {
  const r = rng(seed);
  const stars = Array.from({ length: 110 }, () => ({ x: r() * w, y: r() * h, s: r() < 0.08 ? 3 : r() < 0.35 ? 2 : 1, o: 0.25 + r() * 0.7 }));
  return (
    <div style={{ ...ABS }}>
      {stars.map((st, i) => (
        <div key={i} style={{ position: "absolute", left: st.x, top: st.y, width: st.s, height: st.s, borderRadius: 9, backgroundColor: st.s === 3 ? "#DDF3FF" : "#FFFFFF", opacity: st.o, boxShadow: st.s === 3 ? "0 0 8px #9FDCFF" : "none" }} />
      ))}
    </div>
  );
}

function Backdrop({ w, h, seed, planet }: { w: number; h: number; seed: number; planet: "br" | "tr" | "none" }) {
  const P = Math.round(h * 0.95);
  return (
    <div style={{ ...ABS, overflow: "hidden", backgroundColor: INK }}>
      <div style={{ ...ABS, backgroundImage: "radial-gradient(ellipse at 85% 10%, rgba(64,132,255,0.38) 0%, rgba(20,50,140,0.18) 32%, transparent 60%)" }} />
      <div style={{ ...ABS, backgroundImage: "radial-gradient(ellipse at 5% 100%, rgba(127,220,255,0.16) 0%, transparent 45%)" }} />
      <div style={{ ...ABS, backgroundImage: "radial-gradient(ellipse at 50% 55%, rgba(30,70,170,0.10) 0%, transparent 60%)" }} />
      <Stars seed={seed} w={w} h={h} />
      {planet !== "none" && (
        <div style={{ position: "absolute", display: "flex", width: P, height: P, right: -P * 0.42, ...(planet === "br" ? { bottom: -P * 0.55 } : { top: -P * 0.6 }), borderRadius: P, backgroundImage: "radial-gradient(circle at 30% 28%, #CFE4FF 0%, #6C9EF0 16%, #2A5BD7 38%, #0D2466 64%, #050C24 82%)", boxShadow: "0 0 120px rgba(76,141,255,0.45), inset -40px -40px 80px rgba(0,0,0,0.6)", opacity: 0.85 }} />
      )}
      {planet !== "none" && (
        <div style={{ position: "absolute", display: "flex", width: P * 1.7, height: P * 0.34, right: -P * 0.78, ...(planet === "br" ? { bottom: P * 0.02 } : { top: -P * 0.04 }), borderRadius: P, border: "2px solid rgba(170,210,255,0.35)", transform: "rotate(-14deg)" }} />
      )}
      {/* chrome frame */}
      <div style={{ position: "absolute", display: "flex", top: 20, left: 20, right: 20, bottom: 20, borderRadius: 30, border: "1.5px solid rgba(170,205,255,0.22)" }} />
      <div style={{ position: "absolute", display: "flex", top: 20, left: 80, right: 80, height: 1.5, backgroundImage: "linear-gradient(90deg, transparent, rgba(220,240,255,0.85), transparent)" }} />
    </div>
  );
}

// ─── atoms ──────────────────────────────────────────────────────────────────
function Wordmark({ size }: { size: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ display: "flex", width: size * 1.1, height: size * 1.1, borderRadius: size, backgroundImage: BLUE_METAL, boxShadow: `0 0 ${size}px rgba(76,141,255,0.6)`, alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", width: size * 0.42, height: size * 0.42, borderRadius: size, backgroundColor: "#EAF4FF" }} />
      </div>
      <div style={{ display: "flex", fontFamily: "Orbitron", fontWeight: 800, fontSize: size, letterSpacing: size * 0.12, backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>FULL SEND</div>
    </div>
  );
}

function KindPill({ label }: { label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 20px", borderRadius: 999, border: "1.5px solid rgba(127,220,255,0.45)", backgroundColor: "rgba(20,50,110,0.45)" }}>
      <div style={{ display: "flex", width: 9, height: 9, borderRadius: 9, backgroundColor: ICE, boxShadow: `0 0 10px ${ICE}` }} />
      <div style={{ display: "flex", fontFamily: "Body", fontWeight: 700, fontSize: 18, letterSpacing: 4, color: "#DDEBFF" }}>{label}</div>
    </div>
  );
}

function Orb({ size, label, logo, glow = ICE }: { size: number; label: string; logo?: string; glow?: string }) {
  return (
    <div style={{ display: "flex", width: size, height: size, borderRadius: size, padding: Math.max(3, size * 0.045), backgroundImage: CHROME, boxShadow: `0 0 ${size * 0.45}px ${glow}66, 0 0 ${size * 0.12}px ${glow}AA` }}>
      <div style={{ display: "flex", flex: 1, borderRadius: size, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundImage: "radial-gradient(circle at 32% 28%, #3E6FD8 0%, #12286A 55%, #070F2C 100%)" }}>
        {logo ? <img src={logo} width={size} height={size} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          : <div style={{ display: "flex", fontFamily: "Body", fontWeight: 700, fontSize: Math.max(12, size * (label.length > 4 ? 0.2 : 0.3)), color: "#EAF4FF", letterSpacing: 1 }}>{label.slice(0, 6)}</div>}
      </div>
    </div>
  );
}

function ChainChip({ c, logo }: { c: ChainKey; logo?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px 8px 8px", borderRadius: 999, backgroundColor: "rgba(10,24,60,0.7)", border: "1.5px solid rgba(150,195,255,0.28)" }}>
      {logo ? <img src={logo} width={30} height={30} alt="" style={{ borderRadius: 30 }} /> : <div style={{ display: "flex", width: 30, height: 30, borderRadius: 30, backgroundColor: CHAINS[c].color }} />}
      <div style={{ display: "flex", fontFamily: "Body", fontWeight: 500, fontSize: 22, color: "#E3EEFF" }}>{CHAINS[c].name}</div>
    </div>
  );
}

const fmtUsd = (u: number) => `$${u >= 1000 ? u.toLocaleString("en-US", { maximumFractionDigits: 0 }) : u.toFixed(2)}`;

// ─── hero visuals (each draws inside a box of `S` px) ───────────────────────
function SendVisual({ d, S }: { d: CardData; S: number }) {
  const n = d.count, shown = Math.min(n, 12), R = S * 0.42, cx = S / 2, cy = S / 2;
  const core = d.chains[0];
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="rgba(127,220,255,0.35)" strokeWidth="2" strokeDasharray="4 10" />
        <circle cx={cx} cy={cy} r={R * 0.68} fill="none" stroke="rgba(170,205,255,0.18)" strokeWidth="1.5" />
        {Array.from({ length: shown }, (_, i) => { const a = (i / shown) * Math.PI * 2 - Math.PI / 2; return <line key={i} x1={cx} y1={cy} x2={cx + Math.cos(a) * R} y2={cy + Math.sin(a) * R} stroke="rgba(127,220,255,0.22)" strokeWidth="1.5" />; })}
      </svg>
      {Array.from({ length: shown }, (_, i) => {
        const a = (i / shown) * Math.PI * 2 - Math.PI / 2, s = S * 0.075;
        return <div key={i} style={{ position: "absolute", display: "flex", left: cx + Math.cos(a) * R - s / 2, top: cy + Math.sin(a) * R - s / 2, width: s, height: s, borderRadius: s, backgroundImage: "radial-gradient(circle at 35% 30%, #FFFFFF, #8FD8FF 45%, #2F7BFF)", boxShadow: "0 0 18px rgba(127,220,255,0.9)" }} />;
      })}
      <div style={{ position: "absolute", display: "flex", left: cx - S * 0.17, top: cy - S * 0.17 }}>
        <Orb size={S * 0.34} label={core ? CHAINS[core].short : "FS"} logo={core ? d.logos.chain[core] : undefined} />
      </div>
      {n > shown && <div style={{ position: "absolute", display: "flex", right: 0, bottom: S * 0.04, fontFamily: "Body", fontWeight: 700, fontSize: 26, color: ICE }}>{`+${n - shown}`}</div>}
    </div>
  );
}

function Arc({ W, H, from, to, lift }: { W: number; H: number; from: [number, number]; to: [number, number]; lift: number }) {
  const mx = (from[0] + to[0]) / 2, my = Math.min(from[1], to[1]) - lift;
  const p = `M ${from[0]} ${from[1]} Q ${mx} ${my} ${to[0]} ${to[1]}`;
  // comet position at t=0.62 on the quadratic
  const t = 0.62, cx = (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * mx + t * t * to[0], cy = (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * my + t * t * to[1];
  return (
    <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
      <defs>
        <linearGradient id="arc" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4C8DFF" stopOpacity="0.2" />
          <stop offset="0.6" stopColor="#7FDCFF" stopOpacity="0.95" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.9" />
        </linearGradient>
      </defs>
      <path d={p} fill="none" stroke="rgba(127,220,255,0.12)" strokeWidth="14" />
      <path d={p} fill="none" stroke="url(#arc)" strokeWidth="3.5" strokeDasharray="2 9" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="9" fill="#EAF8FF" />
      <circle cx={cx} cy={cy} r="20" fill="rgba(127,220,255,0.25)" />
    </svg>
  );
}

function SwapVisual({ d, S }: { d: CardData; S: number }) {
  const W = S * 1.35, H = S;
  const froms = (d.from.length ? d.from : ["?"]).slice(0, 3);
  const fs = S * 0.2, ts = S * 0.36;
  const tx = W - ts - 8, ty = H / 2 - ts / 2;
  const ys = froms.map((_, i) => H / 2 + (i - (froms.length - 1) / 2) * fs * 1.35);
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: H }}>
      <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs>
          <linearGradient id="sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4C8DFF" stopOpacity="0.25" /><stop offset="1" stopColor="#BFF0FF" stopOpacity="0.95" /></linearGradient>
        </defs>
        {ys.map((y, i) => <path key={i} d={`M ${fs + 10} ${y} C ${W * 0.45} ${y}, ${W * 0.5} ${H / 2}, ${tx} ${H / 2}`} fill="none" stroke="url(#sw)" strokeWidth="3" strokeDasharray="2 8" strokeLinecap="round" />)}
        <circle cx={tx + ts / 2} cy={H / 2} r={ts * 0.72} fill="none" stroke="rgba(127,220,255,0.3)" strokeWidth="1.5" strokeDasharray="3 9" />
      </svg>
      {froms.map((s, i) => <div key={s + i} style={{ position: "absolute", display: "flex", left: 0, top: ys[i] - fs / 2 }}><Orb size={fs} label={s} logo={d.logos.from[s]} glow="#4C8DFF" /></div>)}
      <div style={{ position: "absolute", display: "flex", left: tx, top: ty }}><Orb size={ts} label={d.target ?? "?"} logo={d.logos.target} /></div>
    </div>
  );
}

function BridgeVisual({ d, S }: { d: CardData; S: number }) {
  const W = S * 1.35, H = S, ps = S * 0.3;
  const a = d.chains[0], b = d.dest ?? d.chains[1] ?? d.chains[0];
  const A: [number, number] = [ps / 2 + 6, H * 0.72], B: [number, number] = [W - ps / 2 - 6, H * 0.72];
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: H }}>
      <Arc W={W} H={H} from={[A[0] + ps * 0.3, A[1] - ps * 0.42]} to={[B[0] - ps * 0.3, B[1] - ps * 0.42]} lift={H * 0.42} />
      <div style={{ position: "absolute", display: "flex", left: A[0] - ps / 2, top: A[1] - ps / 2 }}><Orb size={ps} label={a ? CHAINS[a].short : "?"} logo={a ? d.logos.chain[a] : undefined} glow="#4C8DFF" /></div>
      <div style={{ position: "absolute", display: "flex", left: B[0] - ps / 2, top: B[1] - ps / 2 }}><Orb size={ps} label={b ? CHAINS[b].short : "?"} logo={b ? d.logos.chain[b] : undefined} /></div>
      {d.target && <div style={{ position: "absolute", display: "flex", left: W / 2 - S * 0.07, top: H * 0.06 }}><Orb size={S * 0.14} label={d.target} logo={d.logos.target} /></div>}
    </div>
  );
}

function TradeVisual({ d, S }: { d: CardData; S: number }) {
  const os = S * 0.44, c = d.chains[0];
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <ellipse cx={S / 2} cy={S / 2} rx={S * 0.47} ry={S * 0.17} fill="none" stroke="rgba(127,220,255,0.45)" strokeWidth="2" transform={`rotate(-20 ${S / 2} ${S / 2})`} />
        <ellipse cx={S / 2} cy={S / 2} rx={S * 0.4} ry={S * 0.4} fill="none" stroke="rgba(170,205,255,0.16)" strokeWidth="1.5" strokeDasharray="3 10" />
        <circle cx={S * 0.92} cy={S * 0.36} r="8" fill="#EAF8FF" />
        <circle cx={S * 0.08} cy={S * 0.64} r="5" fill="#7FDCFF" />
      </svg>
      <Orb size={os} label={d.target ?? "?"} logo={d.logos.target} />
      {c && <div style={{ position: "absolute", display: "flex", left: S / 2 + os * 0.22, top: S / 2 + os * 0.18 }}><Orb size={os * 0.32} label={CHAINS[c].short} logo={d.logos.chain[c]} glow="#4C8DFF" /></div>}
    </div>
  );
}

const CAD_SHORT: Record<string, string> = { daily: "DAILY", weekly: "WEEKLY", biweekly: "2 WEEKS", monthly: "MONTHLY", once: "ONCE" };
function PlanVisual({ d, S }: { d: CardData; S: number }) {
  const R = S * 0.42, c = S / 2;
  const arcEnd = { daily: 0.95, weekly: 0.6, biweekly: 0.45, monthly: 0.3, once: 0.12 }[d.cad ?? "weekly"] ?? 0.6;
  const a1 = -Math.PI / 2, a2 = a1 + arcEnd * Math.PI * 2;
  const large = arcEnd > 0.5 ? 1 : 0;
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={c} cy={c} r={R} fill="rgba(10,25,70,0.55)" stroke="rgba(170,205,255,0.25)" strokeWidth="2" />
        {Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <line key={i} x1={c + Math.cos(a) * R * 0.86} y1={c + Math.sin(a) * R * 0.86} x2={c + Math.cos(a) * R * 0.95} y2={c + Math.sin(a) * R * 0.95} stroke="rgba(200,225,255,0.55)" strokeWidth={i % 3 === 0 ? 4 : 2} />; })}
        <path d={`M ${c + Math.cos(a1) * R * 1.1} ${c + Math.sin(a1) * R * 1.1} A ${R * 1.1} ${R * 1.1} 0 ${large} 1 ${c + Math.cos(a2) * R * 1.1} ${c + Math.sin(a2) * R * 1.1}`} fill="none" stroke="#7FDCFF" strokeWidth="6" strokeLinecap="round" />
        <circle cx={c + Math.cos(a2) * R * 1.1} cy={c + Math.sin(a2) * R * 1.1} r="11" fill="#EAF8FF" />
      </svg>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ display: "flex", fontFamily: "Orbitron", fontWeight: 800, fontSize: S * 0.085, letterSpacing: 4, backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>{CAD_SHORT[d.cad ?? ""] ?? "REPEAT"}</div>
        <div style={{ display: "flex", fontFamily: "Body", fontWeight: 500, fontSize: S * 0.05, color: STEEL, marginTop: 8 }}>{`${d.count} recipient${d.count === 1 ? "" : "s"}`}</div>
      </div>
    </div>
  );
}

function MilestoneVisual({ d, S }: { d: CardData; S: number }) {
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={S / 2} cy={S / 2} r={S * 0.44} fill="none" stroke="rgba(127,220,255,0.5)" strokeWidth="3" />
        <circle cx={S / 2} cy={S / 2} r={S * 0.38} fill="rgba(12,30,80,0.6)" stroke="rgba(170,205,255,0.25)" strokeWidth="1.5" strokeDasharray="2 8" />
        {Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return <circle key={i} cx={S / 2 + Math.cos(a) * S * 0.47} cy={S / 2 + Math.sin(a) * S * 0.47} r={i % 2 ? 2 : 4} fill="#BFE8FF" />; })}
      </svg>
      <div style={{ display: "flex", fontFamily: "Orbitron", fontWeight: 800, fontSize: S * (String(d.count).length > 2 ? 0.2 : 0.26), backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>{String(d.count)}</div>
    </div>
  );
}

function RequestVisual({ d, S }: { d: CardData; S: number }) {
  const c = d.chains[0];
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={S / 2} cy={S / 2} r={S * 0.42} fill="none" stroke="rgba(127,220,255,0.35)" strokeWidth="2" strokeDasharray="4 10" />
      </svg>
      <Orb size={S * 0.4} label={d.sym ?? "?"} logo={d.logos.target} />
      {c && <div style={{ position: "absolute", display: "flex", left: S * 0.62, top: S * 0.6 }}><Orb size={S * 0.14} label={CHAINS[c].short} logo={d.logos.chain[c]} glow="#4C8DFF" /></div>}
    </div>
  );
}

// ─── copy on the card ───────────────────────────────────────────────────────
const CAD_LONG: Record<string, string> = { daily: "Every day", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month", once: "One date, locked in" };
function cardText(d: CardData): { pill: string; eyebrow: string; title: string; sub: string } {
  const amt = d.usd ? fmtUsd(d.usd) : null;
  const n = d.count, chainsN = d.chains.length;
  const where = chainsN > 1 ? `${chainsN} chains` : d.chains[0] ? CHAINS[d.chains[0]].name : "";
  const join = (...xs: (string | null | false | undefined)[]) => xs.filter(Boolean).join("  ·  ");
  switch (d.kind) {
    case "send": return { pill: n > 1 ? "BATCH SEND" : "SEND", eyebrow: "DELIVERED IN ONE TAP", title: n > 1 ? `${n} transfers` : "Sent.", sub: join(amt, where, n > 1 && "one signature") };
    case "swap": return { pill: "SWAP", eyebrow: "SWEPT & SETTLED", title: `${(d.from.length ? d.from.slice(0, 2).join(" + ") + (d.from.length > 2 ? ` +${d.from.length - 2}` : "") : `${n} tokens`)} → ${d.target ?? "?"}`, sub: join(amt, where, `${n} token${n === 1 ? "" : "s"} in`) };
    case "trade": return { pill: "TRADE", eyebrow: "NEW POSITION", title: d.target ?? "Token", sub: join(amt, d.chains[0] && `on ${CHAINS[d.chains[0]].name}`, "fees shown upfront") };
    case "bridge": { const a = d.chains[0], b = d.dest ?? d.chains[1]; return { pill: "CROSS-CHAIN", eyebrow: "ACROSS THE GAP", title: `${a ? CHAINS[a].name : "?"} → ${b ? CHAINS[b].name : "?"}`, sub: join(amt, d.target, "single signature") }; }
    case "plan": return { pill: "SCHEDULED", eyebrow: "PAYMENTS ON A SCHEDULE", title: CAD_LONG[d.cad ?? ""] ?? "On repeat", sub: join(`${n} recipient${n === 1 ? "" : "s"}`, amt, where) };
    case "milestone": return { pill: "MILESTONE", eyebrow: "AND COUNTING", title: `${n} sends`, sub: join(where, "one tap each") };
    case "request": return { pill: d.split ? "SPLIT" : "PAYMENT REQUEST", eyebrow: d.split ? `YOUR SHARE · 1 OF ${d.split}` : "REQUESTED", title: `${d.amount ?? ""} ${d.sym ?? ""}`, sub: join(d.payee && `to ${d.payee}`, d.chains[0] && CHAINS[d.chains[0]].name, "review before you pay") };
    default: return { pill: "MULTI-CHAIN", eyebrow: "SEND · SWAP · TRADE", title: "One tap. Every chain.", sub: "Batch sends, sweeps and swaps — reviewed once, signed once." };
  }
}

function Visual({ d, S }: { d: CardData; S: number }) {
  switch (d.kind) {
    case "send": return <SendVisual d={d} S={S} />;
    case "swap": return <SwapVisual d={d} S={S} />;
    case "bridge": return <BridgeVisual d={d} S={S} />;
    case "trade": return <TradeVisual d={d} S={S} />;
    case "plan": return <PlanVisual d={d} S={S} />;
    case "milestone": return <MilestoneVisual d={d} S={S} />;
    case "request": return <RequestVisual d={d} S={S} />;
    default: return <SendVisual d={{ ...d, count: 8 }} S={S} />;
  }
}

const SEEDS: Record<CardKind, number> = { send: 11, swap: 23, trade: 37, bridge: 41, plan: 53, milestone: 67, request: 71, brand: 83 };

/** Pre-rendered backdrops (scripts/brand/gen-card-bg.mjs) — the starfield, nebula and planet are the slow part to rasterise. */
export function backdropKey(kind: CardKind, h: number) {
  return `bg-${kind}-${h}`;
}
export function BackdropOnly({ kind, w, h }: { kind: CardKind; w: number; h: number }): ReactElement {
  return <div style={{ display: "flex", width: w, height: h, position: "relative" }}><Backdrop w={w} h={h} seed={SEEDS[kind]} planet={kind === "plan" || kind === "milestone" ? "tr" : "br"} /></div>;
}

export function ShareCard({ d, w = 1200, h = 800 }: { d: CardData; w?: number; h?: number }): ReactElement {
  const bg = localAsset("bg", backdropKey(d.kind, h), "jpeg");
  const t = cardText(d);
  const tall = h >= 760;
  const S = Math.round(h * (tall ? 0.6 : 0.62));
  const titleSize = t.title.length > 16 ? (tall ? 64 : 54) : tall ? 88 : 72;
  const wide = d.kind === "swap" || d.kind === "bridge";
  return (
    <div style={{ display: "flex", width: w, height: h, position: "relative", fontFamily: "Body", color: "#EAF2FF" }}>
      {bg ? <img src={bg} width={w} height={h} alt="" style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} /> : <Backdrop w={w} h={h} seed={SEEDS[d.kind]} planet={d.kind === "plan" || d.kind === "milestone" ? "tr" : "br"} />}
      <div style={{ ...ABS, flexDirection: "column", padding: tall ? "56px 72px 52px" : "44px 64px 40px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Wordmark size={tall ? 30 : 26} />
          <KindPill label={t.pill} />
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", maxWidth: wide ? w * 0.46 : w * 0.52 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              <div style={{ display: "flex", width: 36, height: 3, backgroundImage: `linear-gradient(90deg, ${ICE}, transparent)` }} />
              <div style={{ display: "flex", fontWeight: 700, fontSize: 20, letterSpacing: 6, color: ICE }}>{t.eyebrow}</div>
            </div>
            <div style={{ display: "flex", fontWeight: 700, fontSize: titleSize, lineHeight: 1.02, letterSpacing: -1.5, backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>{t.title}</div>
            {t.sub && <div style={{ display: "flex", fontWeight: 500, fontSize: tall ? 30 : 26, color: STEEL, marginTop: 20 }}>{t.sub}</div>}
          </div>
          <div style={{ display: "flex", flexShrink: 0 }}><Visual d={d} S={wide ? Math.round(S * 0.78) : S} /></div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 10 }}>
            {d.chains.slice(0, 4).map((c) => <ChainChip key={c} c={c} logo={d.logos.chain[c]} />)}
            {d.chains.length > 4 && <div style={{ display: "flex", alignItems: "center", fontSize: 22, color: DIM }}>{`+${d.chains.length - 4}`}</div>}
          </div>
          <div style={{ display: "flex", fontWeight: 500, fontSize: 20, letterSpacing: 3, color: "#B9CCEA", textShadow: "0 2px 10px rgba(0,0,0,0.85)" }}>{d.host.toUpperCase()}</div>
        </div>
      </div>
    </div>
  );
}

// ─── logo prefetch (data URIs; never blocks > ~1.2s) ─────────────────────────
const logoMemo = new Map<string, string | null>();
const KNOWN: Record<string, string> = {
  ETH: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
  WETH: "https://assets.coingecko.com/coins/images/2518/small/weth.png",
  USDC: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
  USDT: "https://assets.coingecko.com/coins/images/325/small/Tether.png",
  DAI: "https://assets.coingecko.com/coins/images/9956/small/Badge_Dai.png",
  WBTC: "https://assets.coingecko.com/coins/images/7598/small/wrapped_bitcoin_wbtc.png",
  POL: "https://assets.coingecko.com/coins/images/4713/small/polygon.png",
  BNB: "https://assets.coingecko.com/coins/images/825/small/bnb-icon2_2x.png",
};
export async function toDataUri(url: string, ms = 1200): Promise<string | null> {
  if (logoMemo.has(url)) return logoMemo.get(url)!;
  let out: string | null = null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: "follow" });
    const ct = (r.headers.get("content-type") ?? "").split(";")[0];
    // After redirects the final URL must still be our own origin or an allow-listed logo host (no open fetch).
    const fin = r.url || url;
    const okHost = fin.startsWith(new URL(url).origin + "/") || safeLogo(fin) !== null;
    if (r.ok && okHost && /^image\/(png|jpe?g|svg\+xml)$/.test(ct)) {
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 400_000) out = `data:${ct};base64,${buf.toString("base64")}`;
    }
  } catch { /* fallback to monogram */ }
  if (logoMemo.size > 500) logoMemo.clear();
  logoMemo.set(url, out);
  return out;
}

// Bundled 128px PNG logos (Satori can't decode the WebP the chain-icon CDN serves).
const localMemo = new Map<string, string | null>();
export function localAsset(dir: "logos" | "bg", name: string, type: "png" | "jpeg" = "png"): string | null {
  const key = `${dir}/${name}`;
  if (localMemo.has(key)) return localMemo.get(key)!;
  let out: string | null = null;
  if (/^[A-Za-z0-9-]+$/.test(name)) {
    const ext = type === "jpeg" ? "jpg" : "png";
    try { out = `data:image/${type};base64,${fs.readFileSync(path.join(process.cwd(), "src/assets", dir, `${name}.${ext}`)).toString("base64")}`; } catch { /* fallback */ }
  }
  localMemo.set(key, out);
  return out;
}
export const localLogo = (name: string) => localAsset("logos", name);

export async function resolveLogos(d: Omit<CardData, "logos" | "host">, origin: string, ta: { c: string; a: string } | null): Promise<CardData["logos"]> {
  const chains = [...new Set([...d.chains, ...(d.dest ? [d.dest] : [])])];
  const sym = d.kind === "request" ? d.sym ?? null : d.target;
  const targetUrl = ta ? `${origin}/api/logo?c=${ta.c}&a=${ta.a}` : sym && KNOWN[sym] ? KNOWN[sym] : null;
  const [chainUris, target, fromUris] = await Promise.all([
    Promise.resolve(chains.map((c) => localLogo(`chain-${c}`))),
    !ta && sym && localLogo(`token-${sym}`) ? Promise.resolve(localLogo(`token-${sym}`)) : targetUrl ? toDataUri(targetUrl, 1500) : Promise.resolve(null),
    Promise.all(d.from.map((s) => localLogo(`token-${s}`) ?? (KNOWN[s] ? toDataUri(KNOWN[s]) : Promise.resolve(null)))),
  ]);
  const chain: CardData["logos"]["chain"] = {};
  chains.forEach((c, i) => { if (chainUris[i]) chain[c] = chainUris[i]!; });
  const from: Record<string, string> = {};
  d.from.forEach((s, i) => { if (fromUris[i]) from[s] = fromUris[i]!; });
  return { target: target ?? undefined, chain, from };
}
