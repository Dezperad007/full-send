import "server-only";
import { ALL_CHAINS } from "@/features/app/lib/chains";
import { CATEGORIES, type CategoryId, type MarketCoin, type TradeChain } from "@/features/app/lib/market";
import type { ChainKey } from "@/features/app/lib/chains";
import { cgContract, cgPlatforms, cgSearch, decimalsOf, dexSearch, dexToken, jupSearch, onchainMeta } from "@/lib/server/token-index";
import { lifiSolanaTokens, lifiTokens, type LifiToken } from "@/lib/server/tokens";
import { lifiHeaders } from "@/lib/server/lifi";

type CgMarket = { id: string; symbol: string; name: string; image?: string; current_price?: number; price_change_percentage_24h?: number; market_cap_rank?: number };

const cgCache = new Map<string, { at: number; data: CgMarket[] }>();
const CG_TTL = 10 * 60_000;
let cgBackoffUntil = 0;

/** CoinGecko free API (no key). Rate-limited hard, so: 10-min cache, stale-on-error, 60s back-off after a 429. */
async function cg<T>(path: string): Promise<T | null> {
  if (Date.now() < cgBackoffUntil) return null;
  try {
    const r = await fetch(`https://api.coingecko.com/api/v3${path}`, { signal: AbortSignal.timeout(8000), cache: "no-store", headers: { accept: "application/json" } });
    if (r.status === 429) cgBackoffUntil = Date.now() + 60_000;
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

async function cgMarkets(category: string | null): Promise<CgMarket[] | null> {
  const key = category ?? "_all";
  const hit = cgCache.get(key);
  if (hit && Date.now() - hit.at < CG_TTL) return hit.data;
  const data = await cg<CgMarket[]>(`/coins/markets?vs_currency=usd&per_page=100&page=1&order=market_cap_desc&price_change_percentage=24h${category ? `&category=${category}` : ""}`);
  if (data?.length) {
    cgCache.set(key, { at: Date.now(), data });
    return data;
  }
  return hit?.data ?? null;
}

let trendCache: { at: number; ids: string[] } | null = null;
export async function trendingIds(): Promise<string[]> {
  if (trendCache && Date.now() - trendCache.at < CG_TTL) return trendCache.ids;
  const j = await cg<{ coins?: { item: { id: string } }[] }>(`/search/trending`);
  if (j?.coins?.length) trendCache = { at: Date.now(), ids: j.coins.map((c) => c.item.id) };
  return trendCache?.ids ?? [];
}

const NATIVE = "0x0000000000000000000000000000000000000000";
// Wrapped / bridged aliases so e.g. BTC is buyable as WBTC/cbBTC on EVM chains.
const ALIASES: Record<string, string[]> = { BTC: ["WBTC", "CBBTC", "BTCB"], ETH: ["ETH", "WETH"], SOL: ["SOL", "WSOL"], BNB: ["BNB", "WBNB"], AVAX: ["AVAX", "WAVAX"], POL: ["POL", "WPOL", "MATIC"] };

function pick(list: LifiToken[], symbol: string, price: number | null): LifiToken | null {
  const syms = new Set((ALIASES[symbol.toUpperCase()] ?? [symbol.toUpperCase()]).map((s) => s.toUpperCase()));
  const m = list.filter((t) => syms.has(t.symbol.toUpperCase()) && Number(t.priceUSD ?? 0) > 0);
  if (!m.length) return null;
  // Guard against look-alikes: the price must be within 25% of the market price when we know it.
  const ok = price ? m.filter((t) => Math.abs(Number(t.priceUSD) / price - 1) < 0.25) : m;
  if (!ok.length) return null;
  // Prefer the native coin, then the exact symbol, then the closest price.
  return ok.sort((a, b) => {
    const an = a.address === NATIVE ? 0 : 1, bn = b.address === NATIVE ? 0 : 1;
    if (an !== bn) return an - bn;
    const ae = a.symbol.toUpperCase() === symbol.toUpperCase() ? 0 : 1, be = b.symbol.toUpperCase() === symbol.toUpperCase() ? 0 : 1;
    if (ae !== be) return ae - be;
    return price ? Math.abs(Number(a.priceUSD) - price) - Math.abs(Number(b.priceUSD) - price) : Number(b.priceUSD) - Number(a.priceUSD);
  })[0];
}

async function chainLists(): Promise<[TradeChain, LifiToken[]][]> {
  const evm = await lifiTokens(ALL_CHAINS.map((c) => c.id));
  const sol = await lifiSolanaTokens();
  return [...ALL_CHAINS.map((c) => [c.key, evm[c.id] ?? []] as [TradeChain, LifiToken[]]), ["solana", sol]];
}

function annotate(coins: Omit<MarketCoin, "chains">[], lists: [TradeChain, LifiToken[]][]): MarketCoin[] {
  return coins.map((c) => {
    const chains: MarketCoin["chains"] = {};
    for (const [k, list] of lists) {
      const t = pick(list, c.symbol, c.price);
      if (t) chains[k] = { address: t.address, decimals: t.decimals, logoURI: t.logoURI ?? null };
    }
    return { ...c, chains };
  });
}

/** One category's coins with price, 24h change and where they can be bought. Falls back to LI.FI prices if CoinGecko is rate-limited. */
export async function marketCategory(id: CategoryId): Promise<{ coins: MarketCoin[]; source: "coingecko" | "lifi"; trending: string[] }> {
  const cat = CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];
  const lists = await chainLists();
  const [cgData, trending] = await Promise.all([cgMarkets(cat.cg), id === "all" ? trendingIds() : Promise.resolve([])]);
  if (cgData?.length) {
    const coins = annotate(
      cgData.map((m) => ({ id: m.id, symbol: m.symbol.toUpperCase(), name: m.name, image: m.image ?? null, price: m.current_price ?? null, change24h: m.price_change_percentage_24h ?? null, rank: m.market_cap_rank ?? null })),
      lists,
    ).filter((c) => Object.keys(c.chains).length > 0);
    return { coins, source: "coingecko", trending };
  }
  // Fallback: curated symbols priced from LI.FI (no 24h change available there).
  const coins = annotate(
    cat.fallback.map((s) => {
      let best: LifiToken | null = null;
      for (const [, list] of lists) {
        const t = pick(list, s, null);
        if (t && (!best || Number(t.priceUSD) > 0)) { best = t; break; }
      }
      return { id: s.toLowerCase(), symbol: s, name: best?.name ?? s, image: best?.logoURI ?? null, price: best ? Number(best.priceUSD) : null, change24h: null, rank: null };
    }),
    lists,
  ).filter((c) => Object.keys(c.chains).length > 0);
  return { coins, source: "lifi", trending: [] };
}

export type SearchHit = {
  chain: TradeChain; address: string; symbol: string; name: string; decimals: number; logoURI: string | null; priceUSD: number | null;
  liquidityUsd?: number | null; mcap?: number | null; rank?: number | null; verified?: boolean; flags?: ("unverified" | "low-liquidity" | "look-alike")[];
};

const toHit = (chain: TradeChain, t: LifiToken): SearchHit => ({ chain, address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, logoURI: t.logoURI ?? null, priceUSD: Number(t.priceUSD ?? 0) || null, verified: true });

const LOW_LIQ = 10_000;
const keyOf = (h: { chain: string; address: string }) => `${h.chain}:${h.chain === "solana" ? h.address : h.address.toLowerCase()}`;

/** Merge hits from many sources (first wins for identity, later fill gaps: logo, price, liquidity, decimals). */
function merge(into: Map<string, SearchHit>, h: Omit<Partial<SearchHit>, "decimals"> & { chain: TradeChain; address: string; symbol: string; name: string; decimals: number | null }) {
  const k = keyOf(h);
  const cur = into.get(k);
  if (!cur) {
    if (h.decimals == null) return void into.set(k, { ...h, decimals: -1, logoURI: h.logoURI ?? null, priceUSD: h.priceUSD ?? null } as SearchHit);
    return void into.set(k, { ...h, logoURI: h.logoURI ?? null, priceUSD: h.priceUSD ?? null } as SearchHit);
  }
  cur.logoURI ??= h.logoURI ?? null;
  cur.priceUSD ??= h.priceUSD ?? null;
  if (h.liquidityUsd != null) cur.liquidityUsd = Math.max(cur.liquidityUsd ?? 0, h.liquidityUsd);
  cur.mcap ??= h.mcap ?? null;
  cur.verified ||= !!h.verified;
  if (cur.decimals < 0 && h.decimals != null) cur.decimals = h.decimals;
}

const weight = (h: SearchHit) => Math.max(h.liquidityUsd ?? 0, (h.mcap ?? 0) / 50, h.rank ? 1e9 / h.rank : 0, h.verified && h.priceUSD ? 5_000 : 0);

/** Flag tokens a user could be fooled by: unverified, thin liquidity, or sharing a symbol with a much bigger coin. */
function flag(hits: SearchHit[], cgTop: Map<string, number>) {
  const bySym = new Map<string, SearchHit>();
  for (const h of hits) {
    const s = h.symbol.toUpperCase();
    const b = bySym.get(s);
    if (!b || weight(h) > weight(b)) bySym.set(s, h);
  }
  for (const h of hits) {
    const f: NonNullable<SearchHit["flags"]> = [];
    if (!h.verified) f.push("unverified");
    if (h.address !== "0x0000000000000000000000000000000000000000" && h.liquidityUsd != null && h.liquidityUsd < LOW_LIQ) f.push("low-liquidity");
    const top = bySym.get(h.symbol.toUpperCase())!;
    const famous = (cgTop.get(h.symbol.toUpperCase()) ?? 1e9) <= 500;
    if (top !== h && (famous || weight(top) > 20 * Math.max(1, weight(h))) && !h.verified) f.push("look-alike");
    if (f.length) h.flags = f;
  }
}

/** Search every token: LI.FI lists (all chains + Solana), DexScreener (long-tail & memes), Jupiter (Solana), CoinGecko /search (rank),
 *  and — for a contract address — on-chain ERC-20 metadata on every chain. Ranked by match, then liquidity / market cap. */
export async function searchTokens(q: string, chain: TradeChain | null, limit = 40): Promise<SearchHit[]> {
  const query = q.trim();
  if (!query) return [];
  const lists = (await chainLists()).filter(([k]) => !chain || k === chain);
  const evmAddr = /^0x[a-fA-F0-9]{40}$/.test(query);
  const solAddr = !evmAddr && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(query);
  const out = new Map<string, SearchHit>();
  const inScope = (c: TradeChain) => !chain || c === chain;
  const official = new Map<string, number | null>(); // CoinGecko's official contract for a famous coin → its rank

  if (evmAddr || solAddr) {
    const low = query.toLowerCase();
    for (const [k, list] of lists) for (const t of list) if (t.address.toLowerCase() === low) merge(out, toHit(k, t));
    const [ds, oc, jup, lifi] = await Promise.all([
      dexToken(query),
      evmAddr && (!chain || chain !== "solana") ? onchainMeta(query as `0x${string}`, chain as ChainKey | null) : Promise.resolve([]),
      solAddr && inScope("solana") ? jupSearch(query) : Promise.resolve([]),
      evmAddr && !out.size ? lookupAddress(query, chain) : Promise.resolve([]),
    ]);
    lifi.forEach((h) => merge(out, h));
    jup.filter((t) => t.address === query).forEach((t) => merge(out, t));
    oc.forEach((t) => merge(out, t));
    ds.filter((t) => inScope(t.chain)).forEach((t) => merge(out, t));
    // CoinGecko's own record for this contract: marks the official token and fills decimals + logo when DEX/Jupiter can't
    const cgChains: TradeChain[] = solAddr ? ["solana"] : [...new Set([...out.values()].map((h) => h.chain))].slice(0, 4);
    for (const plats of await Promise.all(cgChains.filter(inScope).map((c) => cgContract(c, query).catch(() => []))))
      for (const t of plats) {
        merge(out, t);
        official.set(keyOf(t), t.rank);
      }
  } else {
    const s = query.toUpperCase();
    for (const [k, list] of lists)
      for (const t of list) {
        const sym = t.symbol.toUpperCase(), name = t.name.toUpperCase();
        if (sym.includes(s) || name.includes(s)) merge(out, toHit(k, t));
      }
    const cgc = (await cgSearch(query).catch(() => []))
      .filter((c) => c.rank && c.rank <= 1500 && (c.symbol === s || c.name.toUpperCase().startsWith(s)))
      .slice(0, 3);
    for (const plats of await Promise.all(cgc.map((c) => cgPlatforms(c.id).catch(() => []))))
      for (const t of plats.filter((t) => inScope(t.chain))) {
        merge(out, t);
        official.set(keyOf(t), t.rank);
        const cur = out.get(keyOf(t));
        if (cur && t.logoURI && !cur.logoURI) cur.logoURI = t.logoURI;
      }
    const [ds, jup] = await Promise.all([query.length >= 2 ? dexSearch(query) : Promise.resolve([]), inScope("solana") && query.length >= 2 ? jupSearch(query) : Promise.resolve([])]);
    jup.filter((t) => t.symbol.toUpperCase().includes(s) || t.name.toUpperCase().includes(s)).forEach((t) => merge(out, t));
    ds.filter((t) => inScope(t.chain) && (t.symbol.toUpperCase().includes(s) || t.name.toUpperCase().includes(s))).forEach((t) => merge(out, t));
  }

  const cg = await cgSearch(evmAddr || solAddr ? ([...out.values()][0]?.symbol ?? "") : query).catch(() => []);
  const cgTop = new Map<string, number>();
  for (const c of cg) if (c.rank && !(cgTop.get(c.symbol)! <= c.rank)) cgTop.set(c.symbol, c.rank);
  const hits = [...out.values()];
  for (const h of hits) {
    const r = cgTop.get(h.symbol.toUpperCase());
    // only trust the CG rank for the big, verified version of a symbol
    if (r && h.verified && h.priceUSD) h.rank = r;
    if (!h.logoURI) h.logoURI = cg.find((c) => c.symbol === h.symbol.toUpperCase() && c.rank && h.verified)?.image ?? null;
  }
  for (const h of hits) if (official.has(keyOf(h))) { h.verified = true; h.rank = official.get(keyOf(h)) ?? h.rank; h.flags = []; }
  flag(hits, cgTop);
  for (const h of hits) if (official.has(keyOf(h))) h.flags = (h.flags ?? []).filter((f) => f !== "look-alike");

  const s = query.toUpperCase();
  const tier = (h: SearchHit) => {
    if (evmAddr || solAddr) return 0;
    if (official.has(keyOf(h))) return -1;
    const sym = h.symbol.toUpperCase(), name = h.name.toUpperCase();
    return sym === s ? 0 : sym.startsWith(s) ? 1 : name.startsWith(s) ? 2 : 3;
  };
  const ranked = hits
    .sort((a, b) => tier(a) - tier(b) || (tier(a) < 0 ? (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0) : 0) || Number(!!b.verified) - Number(!!a.verified) || weight(b) - weight(a) || Number(!!b.logoURI) - Number(!!a.logoURI))
    .slice(0, limit);
  // DexScreener doesn't give decimals — read them for the hits we return.
  await Promise.all(ranked.filter((h) => h.decimals < 0).map(async (h) => { h.decimals = (await decimalsOf(h.chain, h.address)) ?? -1; }));
  return ranked.filter((h) => h.decimals >= 0);
}
async function lookupAddress(addr: string, chain: TradeChain | null): Promise<SearchHit[]> {
  const evm = /^0x/.test(addr);
  if (!evm) {
    if (chain && chain !== "solana") return [];
    try {
      const r = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(addr)}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
      const j = (await r.json()) as { id: string; symbol: string; name: string; icon?: string; decimals: number; usdPrice?: number }[];
      return (Array.isArray(j) ? j : []).filter((t) => t.id === addr).map((t) => ({ chain: "solana" as const, address: t.id, symbol: t.symbol, name: t.name, decimals: t.decimals, logoURI: t.icon ?? null, priceUSD: t.usdPrice ?? null }));
    } catch {
      return [];
    }
  }
  const targets = ALL_CHAINS.filter((c) => !chain || c.key === chain);
  const res = await Promise.all(
    targets.map(async (c) => {
      try {
        const r = await fetch(`https://li.quest/v1/token?chain=${c.id}&token=${addr}`, { headers: lifiHeaders(), signal: AbortSignal.timeout(8000), cache: "no-store" });
        if (!r.ok) return null;
        const t = (await r.json()) as LifiToken;
        return t?.address ? toHit(c.key, t) : null;
      } catch {
        return null;
      }
    }),
  );
  return res.filter((x): x is SearchHit => !!x);
}

