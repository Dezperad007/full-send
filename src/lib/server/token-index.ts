import "server-only";
import { createPublicClient, erc20Abi, fallback, getAddress, http } from "viem";
import { ALL_CHAINS, CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { CG_PLATFORM, type TradeChain } from "@/features/app/lib/market";
import { PUBLIC_RPCS, RPC_OVERRIDES } from "@/features/app/lib/rpc";

/** Extra token sources beyond LI.FI: DexScreener (long-tail/memes), Jupiter (Solana), CoinGecko /search (rank + logo), on-chain ERC-20 metadata. All free, no key. */

export type ExtHit = {
  chain: TradeChain; address: string; symbol: string; name: string; decimals: number | null;
  logoURI: string | null; priceUSD: number | null; liquidityUsd: number | null; mcap: number | null; source: string;
};

const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; v: unknown }>();
async function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v as T;
  const v = await fn();
  // don't pin an empty / failed lookup for the full TTL — the upstream may just have hiccuped
  if (v == null || (Array.isArray(v) && v.length === 0)) return v;
  if (cache.size > 3000) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), v });
  return v;
}

async function getJson<T>(url: string, ms = 7000): Promise<T | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), cache: "no-store", headers: { accept: "application/json" } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** DexScreener chain slug ↔ our chain key. */
export const DS_CHAIN: Partial<Record<TradeChain, string>> = {
  ethereum: "ethereum", base: "base", arbitrum: "arbitrum", optimism: "optimism", polygon: "polygon", bsc: "bsc", avalanche: "avalanche",
  zksync: "zksync", linea: "linea", scroll: "scroll", unichain: "unichain", blast: "blast", zora: "zora", gnosis: "gnosischain", mantle: "mantle", celo: "celo", solana: "solana",
};
const FROM_DS = Object.fromEntries(Object.entries(DS_CHAIN).map(([k, v]) => [v, k])) as Record<string, TradeChain>;
const LOGO_HOST = /^https:\/\/(dd\.dexscreener\.com|cdn\.dexscreener\.com|coin-images\.coingecko\.com|assets\.coingecko\.com|static\.jup\.ag|static\.debank\.com|s2\.coinmarketcap\.com|tokens(-data)?\.1inch\.io|raw\.githubusercontent\.com|ipfs\.io|cloudflare-ipfs\.com|dweb\.link|[a-z0-9]+\.ipfs\.dweb\.link|gateway\.pinata\.cloud|[a-z0-9-]+\.mypinata\.cloud|nftstorage\.link|[a-z0-9]+\.ipfs\.nftstorage\.link|[a-z0-9]+\.ipfs\.w3s\.link|arweave\.net|[a-z0-9-]+\.arweave\.net)\//i;
export const safeLogo = (u?: string | null) => (u && LOGO_HOST.test(u) ? u : null);

type DsPair = { chainId: string; baseToken: { address: string; name: string; symbol: string }; priceUsd?: string; liquidity?: { usd?: number }; marketCap?: number; fdv?: number; info?: { imageUrl?: string } };

function fromPairs(pairs: DsPair[] | null | undefined, match?: (p: DsPair) => boolean): ExtHit[] {
  const best = new Map<string, ExtHit>();
  for (const p of pairs ?? []) {
    const chain = FROM_DS[p.chainId];
    if (!chain || (match && !match(p))) continue;
    const key = `${chain}:${p.baseToken.address.toLowerCase()}`;
    const liq = p.liquidity?.usd ?? 0;
    const prev = best.get(key);
    const total = (prev?.liquidityUsd ?? 0) + liq;
    best.set(key, {
      chain, address: p.baseToken.address, symbol: p.baseToken.symbol, name: p.baseToken.name, decimals: null,
      logoURI: prev?.logoURI ?? safeLogo(p.info?.imageUrl), priceUSD: prev?.priceUSD ?? (Number(p.priceUsd) || null),
      liquidityUsd: total, mcap: prev?.mcap ?? p.marketCap ?? p.fdv ?? null, source: "dexscreener",
    });
  }
  return [...best.values()];
}

/** Name/symbol search on DexScreener (covers fresh meme coins no list has). */
export const dexSearch = (q: string) =>
  memo(`ds:q:${q.toLowerCase()}`, async () => fromPairs((await getJson<{ pairs?: DsPair[] }>(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`))?.pairs));

/** Every pool for one token address, across chains. */
export const dexToken = (addr: string) =>
  memo(`ds:t:${addr.toLowerCase()}`, async () =>
    fromPairs((await getJson<{ pairs?: DsPair[] }>(`https://api.dexscreener.com/latest/dex/tokens/${addr}`))?.pairs, (p) => p.baseToken.address.toLowerCase() === addr.toLowerCase()));

type JupTok = { id: string; symbol: string; name: string; icon?: string; decimals: number; usdPrice?: number; liquidity?: number; mcap?: number; isVerified?: boolean };
export const jupSearch = (q: string) =>
  memo(`jup:${q.toLowerCase()}`, async () => {
    const j = await getJson<JupTok[]>(`https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(q)}`);
    return (Array.isArray(j) ? j : []).slice(0, 25).map((t): ExtHit & { verified: boolean } => ({
      chain: "solana", address: t.id, symbol: t.symbol, name: t.name, decimals: t.decimals, logoURI: safeLogo(t.icon) ?? null,
      priceUSD: t.usdPrice ?? null, liquidityUsd: t.liquidity ?? null, mcap: t.mcap ?? null, source: "jupiter", verified: !!t.isVerified,
    }));
  });

/** CoinGecko /search: symbol → best market-cap rank + thumb (used for ranking and look-alike detection). */
export const cgSearch = (q: string) =>
  memo(`cg:${q.toLowerCase()}`, async () => {
    const j = await getJson<{ coins?: { id: string; symbol: string; name: string; market_cap_rank?: number | null; large?: string; thumb?: string }[] }>(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`,
    );
    return (j?.coins ?? []).map((c) => ({ id: c.id, symbol: c.symbol.toUpperCase(), name: c.name, rank: c.market_cap_rank ?? null, image: safeLogo(c.large ?? c.thumb) }));
  });

const clients = new Map<ChainKey, ReturnType<typeof createPublicClient>>();
function client(k: ChainKey) {
  let c = clients.get(k);
  if (!c) {
    const chain = CHAINS[k].viem;
    const urls = [RPC_OVERRIDES[k], ...PUBLIC_RPCS[k]].filter((u, i, a): u is string | undefined => a.indexOf(u) === i);
    c = createPublicClient({ chain, transport: fallback(urls.map((u) => http(u, { timeout: 4000, retryCount: 0 }))) }) as ReturnType<typeof createPublicClient>;
    clients.set(k, c);
  }
  return c;
}

/** Read name/symbol/decimals straight from the contract on every supported chain — works for tokens no list knows. */
export const onchainMeta = (addr: `0x${string}`, only: ChainKey | null) =>
  memo(`oc:${addr.toLowerCase()}:${only ?? "*"}`, async () => {
    const a = getAddress(addr);
    const res = await Promise.all(
      ALL_CHAINS.filter((c) => !only || c.key === only).map(async (c) => {
        try {
          const cl = client(c.key);
          const [symbol, name, decimals] = await Promise.race([
            Promise.all([
              cl.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }),
              cl.readContract({ address: a, abi: erc20Abi, functionName: "name" }),
              cl.readContract({ address: a, abi: erc20Abi, functionName: "decimals" }),
            ]),
            new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 7000)),
          ]);
          return { chain: c.key as TradeChain, address: a, symbol: String(symbol).slice(0, 24), name: String(name).slice(0, 64), decimals: Number(decimals), logoURI: null, priceUSD: null, liquidityUsd: null, mcap: null, source: "onchain" } satisfies ExtHit;
        } catch {
          return null;
        }
      }),
    );
    return res.filter((x): x is NonNullable<typeof x> => !!x);
  });

/** Decimals for a DexScreener hit (it doesn't report them). */
export async function decimalsOf(chain: TradeChain, addr: string): Promise<number | null> {
  if (chain === "solana") return (await jupSearch(addr)).find((t) => t.address === addr)?.decimals ?? null;
  return memo(`dec:${chain}:${addr.toLowerCase()}`, async () => {
    try {
      return Number(await client(chain).readContract({ address: getAddress(addr), abi: erc20Abi, functionName: "decimals" }));
    } catch {
      return null;
    }
  });
}

/** CoinGecko coin detail → its official contract on every chain we support (decimals + logo + rank). */
export const cgPlatforms = (id: string) =>
  memo(`cgp:${id}`, async (): Promise<(ExtHit & { verified: true; rank: number | null })[]> => {
    const j = await getJson<{
      symbol?: string; name?: string; market_cap_rank?: number | null; image?: { small?: string; large?: string };
      detail_platforms?: Record<string, { decimal_place?: number | null; contract_address?: string }>;
    }>(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`);
    if (!j?.detail_platforms) return [];
    const rev = new Map(Object.entries(CG_PLATFORM).map(([k, v]) => [v, k as TradeChain]));
    const out: (ExtHit & { verified: true; rank: number | null })[] = [];
    for (const [plat, d] of Object.entries(j.detail_platforms)) {
      const chain = rev.get(plat);
      if (!chain || !d?.contract_address) continue;
      out.push({
        chain, address: d.contract_address, symbol: (j.symbol ?? "").toUpperCase(), name: j.name ?? "",
        decimals: d.decimal_place ?? null, logoURI: safeLogo(j.image?.small ?? j.image?.large), priceUSD: null,
        liquidityUsd: null, mcap: null, source: "coingecko", verified: true, rank: j.market_cap_rank ?? null,
      });
    }
    return out;
  });

/** CoinGecko by contract address (any supported chain) → the official token, with decimals, logo and rank. */
export const cgContract = (chain: TradeChain, addr: string) =>
  memo(`cgc:${chain}:${chain === "solana" ? addr : addr.toLowerCase()}`, async (): Promise<(ExtHit & { verified: true; rank: number | null })[]> => {
    const j = await getJson<{
      id?: string; symbol?: string; name?: string; market_cap_rank?: number | null; image?: { small?: string; large?: string };
      detail_platforms?: Record<string, { decimal_place?: number | null; contract_address?: string }>;
    }>(`https://api.coingecko.com/api/v3/coins/${CG_PLATFORM[chain]}/contract/${chain === "solana" ? addr : addr.toLowerCase()}`);
    const d = j?.detail_platforms?.[CG_PLATFORM[chain]];
    if (!j?.symbol || d?.decimal_place == null) return [];
    return [{
      chain, address: addr, symbol: j.symbol.toUpperCase(), name: j.name ?? "", decimals: d.decimal_place,
      logoURI: safeLogo(j.image?.small ?? j.image?.large), priceUSD: null, liquidityUsd: null, mcap: null,
      source: "coingecko", verified: true, rank: j.market_cap_rank ?? null,
    }];
  });
