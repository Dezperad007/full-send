import { CHAINS, ZORA_BLUE, type ChainKey } from "@/features/app/lib/chains";

/** One blip on the portfolio radar: a chain, or a virtual group such as Zora coins on Base. */
export type RadarSlice = { id: string; chain: ChainKey | null; label: string; short: string; usd: number; count: number; icon: string; color: string };

export const ZORA_ICON = "/chains/zora.png";
export const ZORA_MIN_USD = 2;

/** Chain filter: a chain, everything, or the virtual "Zora coins on Base" group (matches the radar). */
export type ChainFilter = ChainKey | "all" | "zora-coins";

/** Does an asset pass the chain filter? When Zora coins are split out, Base shows only non-Zora coins. Pure — unit tested. */
export function matchesFilter(a: { chain: ChainKey; zora?: unknown }, f: ChainFilter, zoraSplit: boolean): boolean {
  if (f === "all") return true;
  if (f === "zora-coins") return a.chain === "base" && !!a.zora;
  if (f === "base" && zoraSplit) return a.chain === "base" && !a.zora;
  return a.chain === f;
}

type AssetLike = { chain: ChainKey; valueUsd: number; zora?: "creator" | "content"; spam?: boolean };

/** Build radar slices. Zora creator/content coins on Base worth ≥ $2 combined are split out of Base. Pure — unit tested. */
export function buildRadarSlices(byChain: Partial<Record<ChainKey, { valueUsd: number }>>, assets: AssetLike[]): RadarSlice[] {
  const live = assets.filter((a) => !a.spam && a.valueUsd > 0);
  const count = (k: ChainKey) => live.filter((a) => a.chain === k).length;
  const zc = live.filter((a) => a.chain === "base" && a.zora);
  const zcUsd = zc.reduce((s, a) => s + a.valueUsd, 0);
  const split = zcUsd >= ZORA_MIN_USD;
  const out: RadarSlice[] = [];
  for (const k of Object.keys(byChain) as ChainKey[]) {
    let usd = byChain[k]?.valueUsd ?? 0;
    let n = count(k);
    if (k === "base" && split) { usd = Math.max(0, usd - zcUsd); n -= zc.length; }
    if (k === "zora" && usd < ZORA_MIN_USD) continue;
    if (usd <= 0.01) continue;
    const c = CHAINS[k];
    out.push({ id: k, chain: k, label: c.name, short: c.short, usd, count: n, icon: k === "zora" ? ZORA_ICON : c.icon, color: c.color });
  }
  if (split) out.push({ id: "zora-coins", chain: null, label: "Zora coins on Base", short: "ZORA COINS", usd: zcUsd, count: zc.length, icon: ZORA_ICON, color: ZORA_BLUE });
  return out.sort((a, b) => b.usd - a.usd);
}

export type Blip = RadarSlice & { share: number; x: number; y: number; r: number; deg: number };

/** Place blips: bigger holdings nearer the core, then relax pairwise so no two overlap. Pure — unit tested. */
export function layoutBlips(slices: RadarSlice[], total: number, S = 240, max = 10): Blip[] {
  const C = S / 2, inner = 36, outer = 92;
  const top = slices.slice(0, max);
  const n = top.length;
  const b: Blip[] = top.map((it, i) => {
    const share = it.usd / Math.max(total, 1e-9);
    const deg = n === 1 ? 315 : (i * 137.508 + 300) % 360;
    const dist = n === 1 ? 52 : inner + 12 + (i / Math.max(n - 1, 1)) * (outer - inner - 16);
    const rad = (deg * Math.PI) / 180;
    return { ...it, share, deg, r: Math.min(15, 7.5 + Math.sqrt(share) * 9), x: C + Math.cos(rad) * dist, y: C + Math.sin(rad) * dist };
  });
  const gap = 5;
  for (let iter = 0; iter < 80; iter++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const p = b[i], q = b[j];
      let dx = q.x - p.x, dy = q.y - p.y; let d = Math.hypot(dx, dy);
      const need = p.r + q.r + gap;
      if (d >= need) continue;
      if (d < 0.01) { dx = 1; dy = 0; d = 1; }
      const push = (need - d) / 2; dx /= d; dy /= d;
      p.x -= dx * push; p.y -= dy * push; q.x += dx * push; q.y += dy * push; moved = true;
    }
    for (const p of b) { // keep inside the ring band
      const dx = p.x - C, dy = p.y - C, d = Math.hypot(dx, dy) || 1;
      const lo = inner - 4 + p.r, hi = outer + 10 - p.r;
      const t = Math.min(hi, Math.max(lo, d));
      if (t !== d) { p.x = C + (dx / d) * t; p.y = C + (dy / d) * t; }
      p.deg = ((Math.atan2(p.y - C, p.x - C) * 180) / Math.PI + 360) % 360;
    }
    if (!moved) break;
  }
  return b;
}
