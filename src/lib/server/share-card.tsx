import { safeLogo } from "@/lib/server/token-index";
/* eslint-disable @next/next/no-img-element */
/**
 * Composed share cards (Chrome Orbit theme) for next/og ImageResponse.
 * Pure layout; every input is pre-validated (no free text). Logos are pre-fetched to data URIs with a hard timeout.
 */
import fs from "fs";
import path from "path";
import type { CSSProperties, ReactElement } from "react";
import { CHAINS, CHAIN_KEYS, type ChainKey } from "@/features/app/lib/chains";
import type { ShareKind } from "@/features/app/lib/share-copy";

export type CardKind = ShareKind | "request" | "brand" | "invite";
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
  /** Plan cards: next run date, "YYYY-MM-DD" (opt-in, strictly shaped). */
  nx?: string | null;
  /** wallet confirmations the run really used; absent = no signature claim */
  sg?: number | null;
  /** Receipt cards: short non-reversible reference (hash of the receipt id). */
  ref?: string | null;
  /** data: URIs, resolved by the route. */
  logos: { target?: string; chain: Partial<Record<ChainKey, string>>; from: Record<string, string> };
  host: string;
};

// ─── palette (v3.45 HUD system) ──────────────────────────────────────────────
const ICE = "#7FDCFF";
const STEEL = "#B9CBE6";
const DIM = "#7B93B6";
const TXT = "#EAF4FF";
const CHROME = "linear-gradient(180deg, #FFFFFF 0%, #DCE8F8 38%, #8FA6C6 52%, #E9F2FF 70%, #A9BEDB 100%)";
const BLUE_METAL = "linear-gradient(135deg, #BFE0FF 0%, #4C8DFF 35%, #1B3F9A 60%, #7FB7FF 100%)";
export const CHAIN_COUNT = CHAIN_KEYS.length;

/** Catalog cards (home / invite / brand) show the real registry, not a hardcoded trio. Transaction cards keep the chains they actually used. */
export function cardChains(d: { kind: CardKind; chains: ChainKey[] }): ChainKey[] {
  if (d.kind === "brand" || d.kind === "invite") return [...CHAIN_KEYS];
  return d.chains;
}

// ─── fonts (static instances, OFL: Orbitron, Inter Tight, JetBrains Mono) ───
type CardFont = { name: string; data: Buffer; weight: 500 | 700 | 800; style: "normal" };
let fontCache: CardFont[] | null = null;
export function cardFonts() {
  if (fontCache) return fontCache;
  const dir = path.join(process.cwd(), "src/assets/fonts");
  const load = (f: string) => { try { return fs.readFileSync(path.join(dir, f)); } catch { return null; } };
  const out: CardFont[] = [];
  const o = load("Orbitron-ExtraBold.ttf"), m = load("InterTight-Medium.ttf"), b = load("InterTight-Bold.ttf"), jm = load("JetBrainsMono-Medium.ttf"), jb = load("JetBrainsMono-Bold.ttf");
  if (o) out.push({ name: "Orbitron", data: o, weight: 800, style: "normal" });
  if (m) out.push({ name: "Body", data: m, weight: 500, style: "normal" });
  if (b) out.push({ name: "Body", data: b, weight: 700, style: "normal" });
  if (jm) out.push({ name: "Mono", data: jm, weight: 500, style: "normal" });
  if (jb) out.push({ name: "Mono", data: jb, weight: 700, style: "normal" });
  return (fontCache = out);
}

// ─── atoms ──────────────────────────────────────────────────────────────────
const orbSrc = (zora: boolean) => localAsset("logos", zora ? "orb-zora" : "orb-brand");

function Wordmark({ size }: { size: number }) {
  const orb = orbSrc(false);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      {orb ? <img src={orb} width={size * 2} height={size * 2} alt="" style={{ width: size * 2, height: size * 2, marginLeft: -size * 0.4, marginRight: -size * 0.2 }} /> : <div style={{ display: "flex", width: size * 1.2, height: size * 1.2, borderRadius: size, backgroundImage: BLUE_METAL }} />}
      <div style={{ display: "flex", fontFamily: "Orbitron", fontWeight: 800, fontSize: size, letterSpacing: size * 0.14, backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>FULL SEND</div>
    </div>
  );
}

function KindPill({ label }: { label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 18px", borderRadius: 8, border: "1.5px solid rgba(127,220,255,0.5)", backgroundColor: "rgba(10,30,72,0.55)" }}>
      <div style={{ display: "flex", width: 8, height: 8, borderRadius: 8, backgroundColor: ICE, boxShadow: `0 0 10px ${ICE}` }} />
      <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 700, fontSize: 17, letterSpacing: 3, color: "#DDEBFF" }}>{label}</div>
    </div>
  );
}

/** Glossy token/chain orb: metallic-blue ring, black glass, specular sheen. Logo (if any) fills the glass. */
function TokenOrb({ size, label, logo, glow = ICE, inset = 1 }: { size: number; label: string; logo?: string; glow?: string; inset?: number }) {
  const pad = Math.max(3, size * 0.05);
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size, borderRadius: size, padding: pad, backgroundImage: BLUE_METAL, boxShadow: `0 0 ${size * 0.5}px ${glow}55, 0 0 ${size * 0.1}px ${glow}99` }}>
      <div style={{ display: "flex", position: "relative", flex: 1, borderRadius: size, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundImage: "radial-gradient(circle at 34% 28%, #1E2B4A 0%, #060A16 70%)" }}>
        {logo ? <img src={logo} width={size * inset} height={size * inset} alt="" style={{ width: `${inset * 100}%`, height: `${inset * 100}%`, borderRadius: size, objectFit: "cover" }} />
          : <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 700, fontSize: Math.max(12, size * (label.length > 4 ? 0.2 : 0.28)), color: TXT, letterSpacing: 1 }}>{label.slice(0, 6)}</div>}
        <div style={{ position: "absolute", display: "flex", left: size * 0.12, top: size * 0.07, width: size * 0.42, height: size * 0.24, borderRadius: size, backgroundImage: "linear-gradient(160deg, rgba(255,255,255,0.42), rgba(255,255,255,0))", transform: "rotate(-28deg)" }} />
      </div>
    </div>
  );
}

function ChainChip({ c, logo, size = 28 }: { c: ChainKey; logo?: string; size?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "6px 14px 6px 6px", borderRadius: 8, backgroundColor: "rgba(6,14,36,0.82)", border: "1.5px solid rgba(150,195,255,0.3)" }}>
      {logo ? <img src={logo} width={size} height={size} alt="" style={{ objectFit: "contain" }} /> : <div style={{ display: "flex", width: size, height: size, borderRadius: 8, backgroundColor: CHAINS[c].color }} />}
      <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 700, fontSize: 17, letterSpacing: 2, color: "#E3EEFF" }}>{CHAINS[c].short.toUpperCase()}</div>
    </div>
  );
}

/** Catalog (16): two rows of 8 official badges at 32–34px. Few chains: labeled chips. Badges are pre-composited (contain + ring), never cropped. */
function ChainRail({ chains, logos, tall }: { chains: ChainKey[]; logos: Partial<Record<ChainKey, string>>; tall: boolean }) {
  const compact = chains.length > 5;
  const size = tall ? 34 : 32;
  const gap = tall ? 8 : 7;
  if (!compact) {
    return (
      <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center" }}>
        {chains.map((c) => <ChainChip key={c} c={c} logo={logos[c]} size={size} />)}
      </div>
    );
  }
  const cols = 8;
  const rows: ChainKey[][] = [];
  for (let i = 0; i < chains.length; i += cols) rows.push(chains.slice(i, i + cols));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap, marginBottom: 12, alignItems: "flex-end" }}>
      {rows.map((row, i) => (
        <div key={i} style={{ display: "flex", gap, alignItems: "center" }}>
          {row.map((c) => (
            logos[c]
              ? <img key={c} src={logos[c]} width={size} height={size} alt="" style={{ objectFit: "contain" }} />
              : <div key={c} style={{ display: "flex", width: size, height: size, borderRadius: 8, backgroundColor: CHAINS[c].color }} />
          ))}
        </div>
      ))}
    </div>
  );
}

const fmtUsd = (u: number) => `$${u >= 1000 ? u.toLocaleString("en-US", { maximumFractionDigits: 0 }) : u.toFixed(2)}`;
const pad2 = (n: number) => String(Math.min(n, 999)).padStart(2, "0");
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export function fmtNext(nx: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nx ?? "");
  if (!m) return null;
  const mo = Number(m[2]) - 1, da = Number(m[3]);
  const t = new Date(Date.UTC(Number(m[1]), mo, da));
  return t.getUTCMonth() === mo && t.getUTCDate() === da ? `${MONTHS[mo]} ${String(da).padStart(2, "0")}` : null;
}

function Readouts({ items }: { items: [string, string][] }) {
  return (
    <div style={{ display: "flex", marginTop: 30 }}>
      {items.slice(0, 3).map(([k, v], i) => (
        <div key={k + i} style={{ display: "flex", flexDirection: "column", paddingLeft: 16, marginRight: 38, borderLeft: "2px solid rgba(127,220,255,0.55)" }}>
          <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 500, fontSize: 16, letterSpacing: 3, color: DIM }}>{k}</div>
          <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 700, fontSize: v.length > 9 ? 24 : 32, color: TXT, marginTop: 6 }}>{v}</div>
        </div>
      ))}
    </div>
  );
}

// ─── hero visuals (each draws inside a box of `S` px) ───────────────────────
const bead = (s: number): CSSProperties => ({ display: "flex", width: s, height: s, borderRadius: s, backgroundImage: "radial-gradient(circle at 35% 30%, #FFFFFF, #8FD8FF 45%, #2F7BFF)", boxShadow: "0 0 16px rgba(127,220,255,0.85)" });

/** The brand orb (or the Zora orb on Zora) with an orbit of recipients. */
function OrbitVisual({ d, S, count }: { d: CardData; S: number; count: number }) {
  const zora = d.chains[0] === "zora";
  const src = orbSrc(zora);
  const shown = Math.min(count, 12), R = S * 0.5, cx = S / 2, cy = S / 2, os = S * 0.92;
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="rgba(127,220,255,0.38)" strokeWidth="2" strokeDasharray="3 11" />
        <circle cx={cx} cy={cy} r={R * 0.74} fill="none" stroke="rgba(170,205,255,0.14)" strokeWidth="1.5" />
        {Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * Math.PI * 2, r1 = R * 1.06, r2 = R * (i % 3 === 0 ? 1.14 : 1.1); return <line key={i} x1={cx + Math.cos(a) * r1} y1={cy + Math.sin(a) * r1} x2={cx + Math.cos(a) * r2} y2={cy + Math.sin(a) * r2} stroke={`rgba(150,205,255,${i % 3 === 0 ? 0.55 : 0.28})`} strokeWidth="1.5" />; })}
        {Array.from({ length: shown }, (_, i) => { const a = (i / shown) * Math.PI * 2 - Math.PI / 2; return <line key={i} x1={cx + Math.cos(a) * S * 0.28} y1={cy + Math.sin(a) * S * 0.28} x2={cx + Math.cos(a) * R} y2={cy + Math.sin(a) * R} stroke="rgba(127,220,255,0.2)" strokeWidth="1.5" />; })}
      </svg>
      <div style={{ position: "absolute", display: "flex", left: (S - os) / 2, top: (S - os) / 2 }}>
        {src ? <img src={src} width={os} height={os} alt="" style={{ width: os, height: os }} /> : <TokenOrb size={S * 0.4} label="FS" />}
      </div>
      {Array.from({ length: shown }, (_, i) => {
        const a = (i / shown) * Math.PI * 2 - Math.PI / 2, s = S * 0.05;
        return <div key={i} style={{ position: "absolute", ...bead(s), left: cx + Math.cos(a) * R - s / 2, top: cy + Math.sin(a) * R - s / 2 }} />;
      })}
      {count > shown && <div style={{ position: "absolute", display: "flex", left: 0, top: 0, fontFamily: "Mono", fontWeight: 700, fontSize: 24, letterSpacing: 2, color: ICE }}>{`+${count - shown} MORE`}</div>}
    </div>
  );
}

function Arc({ W, H, from, to, lift, id }: { W: number; H: number; from: [number, number]; to: [number, number]; lift: number; id: string }) {
  const mx = (from[0] + to[0]) / 2, my = Math.min(from[1], to[1]) - lift;
  const p = `M ${from[0]} ${from[1]} Q ${mx} ${my} ${to[0]} ${to[1]}`;
  const t = 0.62, cx = (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * mx + t * t * to[0], cy = (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * my + t * t * to[1];
  return (
    <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4C8DFF" stopOpacity="0.25" />
          <stop offset="0.6" stopColor="#7FDCFF" stopOpacity="0.95" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.9" />
        </linearGradient>
      </defs>
      <path d={p} fill="none" stroke="rgba(127,220,255,0.12)" strokeWidth="14" />
      <path d={p} fill="none" stroke={`url(#${id})`} strokeWidth="3.5" strokeDasharray="2 9" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="9" fill="#EAF8FF" />
      <circle cx={cx} cy={cy} r="21" fill="rgba(127,220,255,0.25)" />
    </svg>
  );
}

function SwapVisual({ d, S }: { d: CardData; S: number }) {
  const W = S * 1.3, H = S;
  const froms = (d.from.length ? d.from : ["?"]).slice(0, 3);
  const fs = S * 0.19, ts = S * 0.4;
  const tx = W - ts - 10, ty = H / 2 - ts / 2;
  const ys = froms.map((_, i) => H / 2 + (i - (froms.length - 1) / 2) * fs * 1.45);
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: H }}>
      <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs><linearGradient id="sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4C8DFF" stopOpacity="0.25" /><stop offset="1" stopColor="#BFF0FF" stopOpacity="0.95" /></linearGradient></defs>
        {ys.map((y, i) => <path key={i} d={`M ${fs + 10} ${y} C ${W * 0.45} ${y}, ${W * 0.5} ${H / 2}, ${tx} ${H / 2}`} fill="none" stroke="url(#sw)" strokeWidth="3" strokeDasharray="2 8" strokeLinecap="round" />)}
        <circle cx={tx + ts / 2} cy={H / 2} r={ts * 0.72} fill="none" stroke="rgba(127,220,255,0.32)" strokeWidth="1.5" strokeDasharray="3 9" />
        <ellipse cx={tx + ts / 2} cy={H / 2} rx={ts * 0.95} ry={ts * 0.3} fill="none" stroke="rgba(127,220,255,0.4)" strokeWidth="2" transform={`rotate(-20 ${tx + ts / 2} ${H / 2})`} />
      </svg>
      {froms.map((s, i) => <div key={s + i} style={{ position: "absolute", display: "flex", left: 0, top: ys[i] - fs / 2 }}><TokenOrb size={fs} label={s} logo={d.logos.from[s]} glow="#4C8DFF" /></div>)}
      <div style={{ position: "absolute", display: "flex", left: tx, top: ty }}><TokenOrb size={ts} label={d.target ?? "?"} logo={d.logos.target} /></div>
      {d.from.length > 3 && <div style={{ position: "absolute", display: "flex", left: 0, bottom: 0, fontFamily: "Mono", fontWeight: 700, fontSize: 22, color: ICE }}>{`+${d.from.length - 3}`}</div>}
    </div>
  );
}

function BridgeVisual({ d, S }: { d: CardData; S: number }) {
  const W = S * 1.3, H = S, ps = S * 0.3;
  const a = d.chains[0], b = d.dest ?? d.chains[1] ?? d.chains[0];
  const A: [number, number] = [ps / 2 + 6, H * 0.66], B: [number, number] = [W - ps / 2 - 6, H * 0.66];
  const lab = (c: ChainKey | undefined, x: number) => <div style={{ position: "absolute", display: "flex", left: x - 60, width: 120, justifyContent: "center", top: H * 0.66 + ps / 2 + 14, fontFamily: "Mono", fontWeight: 700, fontSize: 17, letterSpacing: 3, color: STEEL }}>{c ? CHAINS[c].short.toUpperCase() : "?"}</div>;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: H }}>
      <Arc id="bgarc" W={W} H={H} from={[A[0] + ps * 0.3, A[1] - ps * 0.42]} to={[B[0] - ps * 0.3, B[1] - ps * 0.42]} lift={H * 0.4} />
      <div style={{ position: "absolute", display: "flex", left: A[0] - ps / 2, top: A[1] - ps / 2 }}><TokenOrb size={ps} label={a ? CHAINS[a].short : "?"} logo={a ? d.logos.chain[a] : undefined} glow="#4C8DFF" inset={0.62} /></div>
      <div style={{ position: "absolute", display: "flex", left: B[0] - ps / 2, top: B[1] - ps / 2 }}><TokenOrb size={ps} label={b ? CHAINS[b].short : "?"} logo={b ? d.logos.chain[b] : undefined} inset={0.62} /></div>
      {lab(a, A[0])}{lab(b, B[0])}
      {d.target && <div style={{ position: "absolute", display: "flex", left: W / 2 - S * 0.075, top: H * 0.1 }}><TokenOrb size={S * 0.15} label={d.target} logo={d.logos.target} /></div>}
    </div>
  );
}

function TradeVisual({ d, S }: { d: CardData; S: number }) {
  const os = S * 0.46, c = d.chains[0];
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <ellipse cx={S / 2} cy={S / 2} rx={S * 0.48} ry={S * 0.17} fill="none" stroke="rgba(127,220,255,0.5)" strokeWidth="2.5" transform={`rotate(-20 ${S / 2} ${S / 2})`} />
        <circle cx={S / 2} cy={S / 2} r={S * 0.4} fill="none" stroke="rgba(170,205,255,0.2)" strokeWidth="1.5" strokeDasharray="3 10" />
        <circle cx={S * 0.93} cy={S * 0.35} r="8" fill="#EAF8FF" />
        <circle cx={S * 0.93} cy={S * 0.35} r="19" fill="rgba(127,220,255,0.25)" />
        <circle cx={S * 0.08} cy={S * 0.65} r="5" fill="#7FDCFF" />
      </svg>
      <TokenOrb size={os} label={d.target ?? "?"} logo={d.logos.target} />
      {c && <div style={{ position: "absolute", display: "flex", left: S / 2 + os * 0.24, top: S / 2 + os * 0.2 }}><TokenOrb size={os * 0.32} label={CHAINS[c].short} logo={d.logos.chain[c]} glow="#4C8DFF" inset={0.66} /></div>}
    </div>
  );
}

const CAD_SHORT: Record<string, string> = { daily: "DAILY", weekly: "WEEKLY", biweekly: "2 WEEKS", monthly: "MONTHLY", once: "ONCE" };
function PlanVisual({ d, S }: { d: CardData; S: number }) {
  const R = S * 0.4, c = S / 2;
  const arcEnd = { daily: 0.95, weekly: 0.6, biweekly: 0.45, monthly: 0.3, once: 0.12 }[d.cad ?? "weekly"] ?? 0.6;
  const a1 = -Math.PI / 2, a2 = a1 + arcEnd * Math.PI * 2;
  const large = arcEnd > 0.5 ? 1 : 0;
  const next = fmtNext(d.nx);
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={c} cy={c} r={R} fill="rgba(6,14,38,0.7)" stroke="rgba(170,205,255,0.3)" strokeWidth="2" />
        <circle cx={c} cy={c} r={R * 0.78} fill="none" stroke="rgba(127,220,255,0.16)" strokeWidth="1.5" strokeDasharray="2 8" />
        {Array.from({ length: 60 }, (_, i) => { const a = (i / 60) * Math.PI * 2, big = i % 5 === 0; return <line key={i} x1={c + Math.cos(a) * R * (big ? 0.88 : 0.93)} y1={c + Math.sin(a) * R * (big ? 0.88 : 0.93)} x2={c + Math.cos(a) * R * 0.98} y2={c + Math.sin(a) * R * 0.98} stroke={`rgba(200,225,255,${big ? 0.65 : 0.3})`} strokeWidth={big ? 3 : 1.5} />; })}
        <path d={`M ${c + Math.cos(a1) * R * 1.12} ${c + Math.sin(a1) * R * 1.12} A ${R * 1.12} ${R * 1.12} 0 ${large} 1 ${c + Math.cos(a2) * R * 1.12} ${c + Math.sin(a2) * R * 1.12}`} fill="none" stroke="#7FDCFF" strokeWidth="6" strokeLinecap="round" />
        <circle cx={c + Math.cos(a2) * R * 1.12} cy={c + Math.sin(a2) * R * 1.12} r="11" fill="#EAF8FF" />
        <circle cx={c + Math.cos(a2) * R * 1.12} cy={c + Math.sin(a2) * R * 1.12} r="24" fill="rgba(127,220,255,0.25)" />
      </svg>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ display: "flex", fontFamily: "Orbitron", fontWeight: 800, fontSize: S * 0.095, letterSpacing: 4, backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>{CAD_SHORT[d.cad ?? ""] ?? "REPEAT"}</div>
        {next && <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 700, fontSize: S * 0.058, letterSpacing: 2, color: ICE, marginTop: 16 }}>{`NEXT · ${next}`}</div>}
      </div>
    </div>
  );
}

function MilestoneVisual({ d, S }: { d: CardData; S: number }) {
  return (
    <div style={{ display: "flex", position: "relative", width: S, height: S, alignItems: "center", justifyContent: "center" }}>
      <svg width={S} height={S} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={S / 2} cy={S / 2} r={S * 0.42} fill="rgba(6,14,38,0.7)" stroke="rgba(127,220,255,0.5)" strokeWidth="3" />
        <circle cx={S / 2} cy={S / 2} r={S * 0.35} fill="none" stroke="rgba(170,205,255,0.25)" strokeWidth="1.5" strokeDasharray="2 8" />
        {Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2, r1 = S * 0.45, r2 = S * (i % 4 === 0 ? 0.5 : 0.47); return <line key={i} x1={S / 2 + Math.cos(a) * r1} y1={S / 2 + Math.sin(a) * r1} x2={S / 2 + Math.cos(a) * r2} y2={S / 2 + Math.sin(a) * r2} stroke={`rgba(190,232,255,${i % 4 === 0 ? 0.8 : 0.4})`} strokeWidth="2" />; })}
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
        <circle cx={S / 2} cy={S / 2} r={S * 0.44} fill="none" stroke="rgba(127,220,255,0.38)" strokeWidth="2" strokeDasharray="3 11" />
        <circle cx={S / 2} cy={S / 2} r={S * 0.33} fill="none" stroke="rgba(170,205,255,0.16)" strokeWidth="1.5" />
        {Array.from({ length: 4 }, (_, i) => { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; return <line key={i} x1={S / 2 + Math.cos(a) * S * 0.33} y1={S / 2 + Math.sin(a) * S * 0.33} x2={S / 2 + Math.cos(a) * S * 0.44} y2={S / 2 + Math.sin(a) * S * 0.44} stroke="rgba(127,220,255,0.4)" strokeWidth="2" />; })}
      </svg>
      <TokenOrb size={S * 0.42} label={d.sym ?? "?"} logo={d.logos.target} />
      {c && <div style={{ position: "absolute", display: "flex", left: S * 0.6, top: S * 0.6 }}><TokenOrb size={S * 0.14} label={CHAINS[c].short} logo={d.logos.chain[c]} glow="#4C8DFF" inset={0.66} /></div>}
    </div>
  );
}

// ─── copy on the card ───────────────────────────────────────────────────────
const CAD_LONG: Record<string, string> = { daily: "Every day", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month", once: "One date, locked in" };
type CardText = { pill: string; eyebrow: string; title: string; sub: string; stats: [string, string][] };
/** Signature claims on a card are only as strong as what really happened. Unknown (old links, home) = no number. */
const sigLine = (sg?: number | null) => (sg === 1 ? "One review. One signature." : sg && sg > 1 ? `One review. ${sg} confirmations.` : "One review. Fewest signatures your wallet allows.");
const sigStat = (sg?: number | null): [string, string] | null => (sg && sg >= 1 ? ["SIGNATURES", pad2(sg)] : null);
export function cardText(d: CardData): CardText {
  const amt = d.usd ? fmtUsd(d.usd) : null;
  const n = d.count, chainsN = d.chains.length;
  const chainsV = pad2(chainsN || 1);
  const rcpt = d.ref ? "RECEIPT" : null;
  const refStat: [string, string][] = d.ref ? [["REF", d.ref]] : [];
  const take = (...xs: ([string, string] | null | false | "" | 0 | undefined)[]) => xs.filter(Boolean) as [string, string][];
  switch (d.kind) {
    case "send": return { pill: rcpt ?? (n > 1 ? "BATCH SEND" : "SEND"), eyebrow: d.ref ? "// TRANSFER RECEIPT" : "// DELIVERED", title: n > 1 ? `${n} transfers` : "Sent.", sub: sigLine(d.sg), stats: take(amt && ["TOTAL", amt], ["RECIPIENTS", pad2(n)], ["CHAINS", chainsV], !amt && sigStat(d.sg), ...refStat).slice(0, 3) };
    case "swap": {
      const fromTxt = d.from.length ? d.from.slice(0, 2).join(" + ") + (d.from.length > 2 ? ` +${d.from.length - 2}` : "") : `${n} tokens`;
      return { pill: rcpt ?? "SWAP", eyebrow: d.ref ? "// SWAP RECEIPT" : "// SWEPT & SETTLED", title: `${fromTxt} → ${d.target ?? "?"}`, sub: `${n} token${n === 1 ? "" : "s"} in, one out`, stats: take(amt && ["TOTAL", amt], ["TOKENS IN", pad2(n)], ["TARGET", d.target ?? "?"], ["CHAINS", chainsV], ...refStat).slice(0, 3) };
    }
    case "trade": return { pill: "TRADE", eyebrow: "// NEW POSITION", title: d.target ?? "Token", sub: d.chains[0] ? `on ${CHAINS[d.chains[0]].name}` : "", stats: take(amt && ["AMOUNT", amt], ["ASSET", d.target ?? "?"], d.chains[0] && ["CHAIN", CHAINS[d.chains[0]].short.toUpperCase()], ["FEES", "UPFRONT"]).slice(0, 3) };
    case "bridge": { const a = d.chains[0], b = d.dest ?? d.chains[1]; return { pill: "CROSS-CHAIN", eyebrow: "// ACROSS THE GAP", title: `${a ? CHAINS[a].name : "?"} → ${b ? CHAINS[b].name : "?"}`, sub: amt ? `${amt}${d.target ? ` · ${d.target}` : ""}` : d.target ? d.target : d.sg === 1 ? "Single signature" : "One review", stats: take(amt && ["AMOUNT", amt], ["FROM", a ? CHAINS[a].short.toUpperCase() : "?"], ["TO", b ? CHAINS[b].short.toUpperCase() : "?"], sigStat(d.sg)).slice(0, 3) }; }
    case "plan": { const nx = fmtNext(d.nx); return { pill: "SCHEDULED", eyebrow: "// PAYMENTS ON A SCHEDULE", title: CAD_LONG[d.cad ?? ""] ?? "On repeat", sub: amt ? `${amt} per run` : "Full Send keeps time.", stats: take(["CADENCE", CAD_SHORT[d.cad ?? ""] ?? "REPEAT"], ["RECIPIENTS", pad2(n)], nx ? ["NEXT RUN", nx] : ["CHAINS", chainsV], amt && nx && ["PER RUN", amt]).slice(0, 3) }; }
    case "milestone": return { pill: "MILESTONE", eyebrow: "// AND COUNTING", title: `${n} sends`, sub: "Every one reviewed first.", stats: take(["SENDS", pad2(n)], ["CHAINS", chainsV], ["EACH SEND", "REVIEWED"]) };
    case "request": return { pill: d.split ? "SPLIT" : "PAYMENT REQUEST", eyebrow: d.split ? `// YOUR SHARE · 1 OF ${d.split}` : "// REQUESTED", title: `${d.amount ?? ""} ${d.sym ?? ""}`.trim(), sub: "Review before you pay.", stats: take(d.payee && ["PAYEE", d.payee], d.chains[0] && ["CHAIN", CHAINS[d.chains[0]].short.toUpperCase()], d.split && ["SPLIT", `1/${d.split}`]).slice(0, 3) };
    case "invite": return { pill: "INVITE", eyebrow: "// YOU'RE INVITED", title: "Send smarter.", sub: "One tap. Every chain. A friend sent you.", stats: take(["CHAINS", String(CHAIN_COUNT)], ["FEES", "UPFRONT"], ["KEYS", "YOURS"]) };
    case "earn": return { pill: "EARN", eyebrow: "// YIELD ON BASE", title: d.target ? `${d.target} on Base` : "Earn on Base", sub: "I reviewed it first.", stats: take(d.target && ["ASSET", d.target], ["CHAIN", "BASE"], ["YIELD", "VARIABLE"]) };
    default: return { pill: "MULTI-CHAIN", eyebrow: "// SEND · SWAP · TRADE", title: "One tap. Every chain.", sub: "Batch sends, sweeps and swaps — one review, as few signatures as your wallet allows.", stats: take(["CHAINS", String(CHAIN_COUNT)], ["REVIEW", "ONCE"], ["SIGNATURES", "FEWEST"]) };
  }
}

function Visual({ d, S }: { d: CardData; S: number }) {
  switch (d.kind) {
    case "send": return <OrbitVisual d={d} S={S} count={d.count} />;
    case "swap": return <SwapVisual d={d} S={S} />;
    case "bridge": return <BridgeVisual d={d} S={S} />;
    case "trade": return <TradeVisual d={d} S={S} />;
    case "plan": return <PlanVisual d={d} S={S} />;
    case "milestone": return <MilestoneVisual d={d} S={S} />;
    case "request": return <RequestVisual d={d} S={S} />;
    case "invite": return <OrbitVisual d={{ ...d, chains: [] }} S={S} count={5} />;
    case "earn": return <OrbitVisual d={d} S={S} count={4} />;
    default: return <OrbitVisual d={d} S={S} count={8} />;
  }
}

export function backdropKey(kind: CardKind, h: number) {
  return `bg-${kind === "invite" || kind === "earn" ? "brand" : kind}-${h}`;
}

/**
 * Layout contract (v3.45): X draws its own label at the bottom-left of the image, so nothing essential lives in the
 * bottom-left ~460×120 px. Wordmark top-left, kind tag top-right, copy + readouts left, hero visual right, chains + host
 * bottom-right.
 */
export function ShareCard({ d, w = 1200, h = 800 }: { d: CardData; w?: number; h?: number }): ReactElement {
  const bg = localAsset("bg", backdropKey(d.kind, h), "jpeg");
  const t = cardText(d);
  const tall = h >= 760;
  const padX = tall ? 76 : 68;
  const S = Math.round(h * (tall ? 0.52 : 0.6));
  const wide = d.kind === "swap" || d.kind === "bridge";
  const titleSize = t.title.length > 18 ? (tall ? 58 : 50) : t.title.length > 12 ? (tall ? 72 : 60) : tall ? 92 : 76;
  const colMax = wide ? w * 0.44 : w * 0.5;
  return (
    <div style={{ display: "flex", width: w, height: h, position: "relative", fontFamily: "Body", color: TXT, backgroundColor: "#02050D" }}>
      {bg && <img src={bg} width={w} height={h} alt="" style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} />}
      {/* top bar */}
      <div style={{ position: "absolute", display: "flex", top: tall ? 62 : 50, left: padX, right: padX, justifyContent: "space-between", alignItems: "center" }}>
        <Wordmark size={tall ? 28 : 25} />
        <KindPill label={t.pill} />
      </div>
      {/* copy */}
      <div style={{ position: "absolute", display: "flex", flexDirection: "column", justifyContent: "center", left: padX, top: tall ? 140 : 120, bottom: tall ? 170 : 150, maxWidth: colMax }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
          <div style={{ display: "flex", width: 34, height: 3, backgroundImage: `linear-gradient(90deg, ${ICE}, transparent)` }} />
          <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 700, fontSize: 19, letterSpacing: 4, color: ICE }}>{t.eyebrow}</div>
        </div>
        <div style={{ display: "flex", fontWeight: 700, fontSize: titleSize, lineHeight: 1.04, letterSpacing: -1.5, backgroundImage: CHROME, backgroundClip: "text", color: "transparent" }}>{t.title}</div>
        {t.sub && <div style={{ display: "flex", fontWeight: 500, fontSize: tall ? 30 : 26, color: STEEL, marginTop: 16 }}>{t.sub}</div>}
        <Readouts items={t.stats} />
      </div>
      {/* hero visual */}
      <div style={{ position: "absolute", display: "flex", right: padX - 10, top: tall ? 130 : 108, bottom: tall ? 170 : 152, alignItems: "center", justifyContent: "center" }}>
        <Visual d={d} S={wide ? Math.round(S * 0.8) : S} />
      </div>
      {/* bottom-right: chains + host (bottom-left stays clear for X's own label) */}
      <div style={{ position: "absolute", display: "flex", flexDirection: "column", alignItems: "flex-end", right: padX, bottom: tall ? 58 : 46 }}>
        {cardChains(d).length > 0 && d.kind !== "bridge" && (
          <ChainRail chains={cardChains(d)} logos={d.logos.chain} tall={tall} />
        )}
        <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 500, fontSize: 16, letterSpacing: 4, color: "#B9CCEA", textShadow: "0 2px 10px rgba(0,0,0,0.85)" }}>{d.host.toUpperCase()}</div>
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
