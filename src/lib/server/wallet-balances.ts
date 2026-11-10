import "server-only";
/**
 * Wallet discovery: every coin on every supported chain for one EVM address.
 *
 * Sources (all run in parallel, each with its own short timeout):
 *  1. LI.FI wallet balances — one keyless call returns every indexed token on every chain, with prices.
 *  2. Native balance per chain via RPC (always — catches chains/coins an indexer misses).
 *  3. Alchemy token balances when ALCHEMY_API_KEY is set, else Blockscout where it exists
 *     (long-tail tokens the indexer doesn't price — shown as "unpriced", never hidden).
 *  4. Fallback only if LI.FI is down: multicall balanceOf over the top priced list tokens.
 * Results are cached per address for 30s and concurrent requests share one in-flight scan.
 */
import { createPublicClient, erc20Abi, formatUnits, fallback, getAddress, http, isAddress } from "viem";
import { privateConfig, serverRpcOverride } from "@/config/private-config";
import { CHAIN_KEYS, CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { RPC_OVERRIDES, rpcUrls } from "@/features/app/lib/rpc";
import type { TokenAsset } from "@/features/app/lib/types";
import { MAJOR_SYMBOLS, tokenRisks } from "@/features/app/lib/risk";
import { lifiTokens } from "@/lib/server/tokens";
import { zoraCoins, type ZoraCoin } from "@/lib/server/zora-coins";
import { lifiHeaders } from "@/lib/server/lifi";

const ZERO = "0x0000000000000000000000000000000000000000";
const TTL = 30_000;

export type ChainScan = { chain: ChainKey; assets: TokenAsset[]; error: string | null };
export type WalletScan = { address: `0x${string}`; results: ChainScan[]; sources: string[]; scannedAt: number; zora?: { loaded: number; total: number | null; complete: boolean } };

type Found = {
  address: `0x${string}`;
  raw: bigint;
  symbol: string;
  name: string;
  decimals: number;
  price: number;
  logo: string | null;
  verified: boolean;
  flagged?: boolean;
  zora?: "creator" | "content";
};

const zoraToFound = (z: ZoraCoin): Found => ({ address: z.address, raw: z.raw, symbol: z.symbol, name: z.name, decimals: z.decimals, price: z.price, logo: z.logo, verified: false, flagged: z.blocked, zora: z.kind });

/** Badge for one token (pure). Spam is decided separately and wins over everything. */
export function trustOf(f: Pick<Found, "verified" | "symbol" | "name" | "address" | "price">, chainId: number): { trust: "verified" | "unverified" | "warning"; note: string } {
  const risks = tokenRisks({ symbol: f.symbol, name: f.name, chainId, contractAddress: f.address, isNative: false, priceUsd: f.price, balanceNum: 1 });
  const bad = risks.find((r) => r.level === "block" || r.level === "warn");
  if (bad) return { trust: "warning", note: bad.message };
  if (!f.verified && MAJOR_SYMBOLS.has(f.symbol.trim().toUpperCase())) return { trust: "warning", note: `Uses the ${f.symbol.trim().toUpperCase()} name but isn't the official contract — likely a look-alike. Don't trade it.` };
  if (f.verified) return { trust: "verified", note: "On a trusted token list for this chain." };
  return { trust: "unverified", note: "Not on a trusted token list. Real balance, but check the contract before trading." };
}

export function looksLikeSpam(name: string, symbol: string): boolean {
  return /https?:|www\.|t\.me|\.com|\.io|\.xyz|\.org|\.net|claim|visit|reward|airdrop|voucher|\$ ?\d|✅|🎁/i.test(`${name} ${symbol}`);
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms))]);
}

const serverRpc = (k: ChainKey) => serverRpcOverride(k) || RPC_OVERRIDES[k] || undefined;

function readTransport(k: ChainKey, timeout: number) {
  const urls = rpcUrls(k, serverRpc(k), CHAINS[k].viem.rpcUrls.default.http[0]);
  return fallback(urls.map((u) => http(u, { timeout, retryCount: 0 })), { retryCount: 1 });
}

type LifiBal = { address: string; symbol: string; name: string; decimals: number; amount: string; chainId: number; priceUSD?: string; logoURI?: string; verificationStatus?: string };

/** LI.FI: all chains in one call. Returns chainId → tokens, or null if the call failed. */
export async function viaLifi(wallet: string, f: typeof fetch = fetch): Promise<Map<number, Found[]> | null> {
  try {
    const r = await f(`https://li.quest/v1/wallets/${wallet}/balances?extended=true`, {
      headers: lifiHeaders(),
      signal: AbortSignal.timeout(9_000),
      cache: "no-store",
    });
    if (!r.ok) return null;
    const body = (await r.json()) as { balances?: Record<string, LifiBal[]> };
    if (!body.balances) return null;
    const out = new Map<number, Found[]>();
    for (const [cid, list] of Object.entries(body.balances)) {
      const seen = new Set<string>();
      const items: Found[] = [];
      for (const t of list ?? []) {
        if (!isAddress(t.address) || seen.has(t.address.toLowerCase())) continue; // LI.FI sometimes repeats a token
        seen.add(t.address.toLowerCase());
        let raw: bigint;
        try {
          raw = BigInt(t.amount);
        } catch {
          continue;
        }
        if (raw <= 0n) continue;
        items.push({
          address: getAddress(t.address),
          raw,
          symbol: (t.symbol || "???").slice(0, 16),
          name: (t.name || t.symbol || "").slice(0, 48),
          decimals: t.decimals,
          price: Number(t.priceUSD ?? 0) || 0,
          logo: t.logoURI ?? null,
          verified: t.verificationStatus === "verified",
          flagged: t.verificationStatus === "blocked" || t.verificationStatus === "malicious",
        });
      }
      out.set(Number(cid), items);
    }
    return out;
  } catch {
    return null;
  }
}

type BsBalance = { token: { address_hash?: string; address?: string; symbol: string | null; name: string | null; decimals: string | null; exchange_rate: string | null; icon_url: string | null; type: string; reputation?: string | null }; value: string | null };

async function viaBlockscout(k: ChainKey, wallet: string): Promise<Found[]> {
  const url = CHAINS[k].blockscoutUrl;
  if (!url) return [];
  const res = await fetch(`${url}/api/v2/addresses/${wallet}/token-balances`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6_000) });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return []; // e.g. Cloudflare challenge page
  const items = (await res.json()) as BsBalance[];
  if (!Array.isArray(items)) return [];
  return items.flatMap((it) => {
    const a = it.token.address_hash ?? it.token.address;
    const d = Number.parseInt(it.token.decimals ?? "18", 10);
    if (it.token.type !== "ERC-20" || !a || !isAddress(a) || !Number.isFinite(d) || d > 36) return [];
    const raw = BigInt(it.value ?? "0");
    if (raw <= 0n) return [];
    return [{ address: getAddress(a), raw, symbol: (it.token.symbol ?? "???").slice(0, 16), name: (it.token.name ?? "").slice(0, 48), decimals: d, price: Number(it.token.exchange_rate ?? 0) || 0, logo: it.token.icon_url, verified: false, flagged: it.token.reputation === "scam" }];
  });
}

async function viaAlchemy(k: ChainKey, wallet: string): Promise<Found[]> {
  const net = CHAINS[k].alchemy;
  const key = privateConfig.alchemyApiKey;
  if (!key || !net) return [];
  const url = `https://${net}.g.alchemy.com/v2/${key}`;
  const rpc = async <T,>(method: string, params: unknown[]) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(7_000) });
    return r.ok ? ((await r.json()) as { result?: T }).result : undefined;
  };
  const res = await rpc<{ tokenBalances?: { contractAddress: string; tokenBalance: string | null }[] }>("alchemy_getTokenBalances", [wallet, "erc20"]);
  const nonzero = (res?.tokenBalances ?? []).filter((t) => t.tokenBalance && BigInt(t.tokenBalance) > 0n).slice(0, 100);
  const metas = await Promise.all(nonzero.map(async (t) => ({ t, m: await rpc<{ symbol?: string; name?: string; decimals?: number; logo?: string }>("alchemy_getTokenMetadata", [t.contractAddress]).catch(() => undefined) })));
  return metas.flatMap(({ t, m }) =>
    m?.decimals != null && isAddress(t.contractAddress)
      ? [{ address: getAddress(t.contractAddress), raw: BigInt(t.tokenBalance as string), symbol: (m.symbol ?? "???").slice(0, 16), name: (m.name ?? "").slice(0, 48), decimals: m.decimals, price: 0, logo: m.logo ?? null, verified: false }]
      : [],
  );
}

/** Chains LI.FI's balance index doesn't cover (returns an empty list rather than nothing). */
export const LIFI_UNINDEXED: ReadonlySet<ChainKey> = new Set<ChainKey>(["blast", "zora"]);

/** Chains LI.FI doesn't index and no free explorer API covers: check their main tokens directly. Price = USD peg or mainnet ETH. */
export const FALLBACK_TOKENS: Partial<Record<ChainKey, { address: `0x${string}`; symbol: string; name: string; decimals: number; peg: "usd" | "eth" | null; logo?: string }[]>> = {
  blast: [
    { address: "0x4300000000000000000000000000000000000003", symbol: "USDB", name: "USDB", decimals: 18, peg: "usd" },
    { address: "0x4300000000000000000000000000000000000004", symbol: "WETH", name: "Wrapped Ether", decimals: 18, peg: "eth" },
    { address: "0xb1a5700fA2358173Fe465e6eA4Ff52E36e88E2ad", symbol: "BLAST", name: "Blast", decimals: 18, peg: null },
  ],
};

async function fallbackTokenList(k: ChainKey) {
  const known = FALLBACK_TOKENS[k];
  if (!known) return [];
  const eth = Number(((await lifiTokens([1]).catch(() => ({}) as Record<string, never>))[1] ?? []).find((t) => t.address === ZERO)?.priceUSD ?? 0);
  return known.map((t) => ({ address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, priceUSD: String(t.peg === "usd" ? 1 : t.peg === "eth" ? eth : 0), logoURI: t.logo }));
}

async function viaMulticall(k: ChainKey, wallet: `0x${string}`): Promise<Found[]> {
  const indexed = ((await lifiTokens([CHAINS[k].id]))[CHAINS[k].id] ?? []).filter((t) => t.address !== ZERO && Number(t.priceUSD ?? 0) > 0);
  const list = (indexed.length ? indexed : await fallbackTokenList(k)).slice(0, 250);
  if (!list.length) return [];
  const client = createPublicClient({ chain: CHAINS[k].viem, transport: readTransport(k, 6_000) });
  const res = await client.multicall({ allowFailure: true, batchSize: 4096, contracts: list.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }) as const) });
  return res.flatMap((r, i) => {
    if (r.status !== "success" || typeof r.result !== "bigint" || r.result <= 0n) return [];
    const t = list[i];
    return [{ address: getAddress(t.address), raw: r.result, symbol: t.symbol, name: t.name, decimals: t.decimals, price: Number(t.priceUSD ?? 0), logo: t.logoURI ?? null, verified: true }];
  });
}

/** Merge everything found on one chain into TokenAssets (pure — unit tested). */
export function buildChainAssets(k: ChainKey, opts: { native: bigint | null; nativePrice: number; indexed: Found[]; extra: Found[]; zora?: Found[]; owner: `0x${string}` }): TokenAsset[] {
  const c = CHAINS[k];
  const assets: TokenAsset[] = [];
  const indexedNative = opts.indexed.find((f) => f.address === ZERO);
  const nativeRaw = opts.native ?? indexedNative?.raw ?? 0n;
  const nativePrice = indexedNative?.price || opts.nativePrice;
  if (nativeRaw > 0n) {
    const str = formatUnits(nativeRaw, c.native.decimals);
    const num = Number(str);
    assets.push({ id: `${k}:native`, chain: k, chainId: c.id, name: c.native.name, symbol: c.native.symbol, decimals: c.native.decimals, rawBalance: nativeRaw.toString(), balance: str, balanceNum: num, priceUsd: nativePrice, valueUsd: num * nativePrice, contractAddress: null, logoUrl: c.native.logo, isNative: true, unpriced: !nativePrice, trust: "verified", trustNote: `${c.name}'s native coin.`, owner: opts.owner });
  }
  const merged = new Map<string, Found>();
  for (const f of opts.extra) merged.set(f.address.toLowerCase(), f);
  for (const f of opts.indexed) {
    if (f.address === ZERO) continue;
    const prev = merged.get(f.address.toLowerCase());
    merged.set(f.address.toLowerCase(), { ...f, price: f.price || prev?.price || 0, logo: f.logo ?? prev?.logo ?? null }); // indexer wins
  }
  for (const z of opts.zora ?? []) {
    const prev = merged.get(z.address.toLowerCase());
    merged.set(z.address.toLowerCase(), prev ? { ...prev, zora: z.zora, price: prev.price || z.price, logo: prev.logo ?? z.logo, flagged: prev.flagged || z.flagged } : z);
  }
  for (const f of merged.values()) {
    // Celo's native coin is also an ERC-20 at 0x471E… — never count it twice
    if (k === "celo" && f.symbol.toUpperCase() === "CELO" && assets.some((a) => a.isNative)) continue;
    const str = formatUnits(f.raw, f.decimals);
    const num = Number(str);
    const spam = Boolean(f.flagged) || (!f.verified && looksLikeSpam(f.name, f.symbol));
    const t = trustOf(f, c.id);
    assets.push({ id: `${k}:${f.address.toLowerCase()}`, chain: k, chainId: c.id, name: f.name || f.symbol, symbol: f.symbol, decimals: f.decimals, rawBalance: f.raw.toString(), balance: str, balanceNum: num, priceUsd: f.price, valueUsd: num * f.price, contractAddress: f.address, logoUrl: f.logo, isNative: false, unpriced: !f.price, spam, trust: spam ? "warning" : t.trust, trustNote: spam ? "Flagged as spam / scam airdrop. Don't visit links in its name." : t.note, ...(f.zora ? { zora: f.zora } : {}), owner: opts.owner });
  }
  return assets;
}

async function scanWallet(wallet: `0x${string}`, keys: readonly ChainKey[]): Promise<WalletScan> {
  const useAlchemy = Boolean(privateConfig.alchemyApiKey);
  const lifiP = viaLifi(wallet);
  const zoraP = zoraCoins(wallet).catch(() => ({ coins: [] as ZoraCoin[], total: null, complete: false }));
  const results = await Promise.all(
    keys.map(async (k): Promise<ChainScan> => {
      const c = CHAINS[k];
      const client = createPublicClient({ chain: c.viem, transport: readTransport(k, 3_500) });
      const [native, extra, lifi] = await Promise.allSettled([
        // one quiet retry before a chain is reported as failed
        withTimeout(client.getBalance({ address: wallet }).catch(() => new Promise<bigint>((r, j) => setTimeout(() => client.getBalance({ address: wallet }).then(r, j), 800))), 9_000, "rpc"),
        withTimeout(useAlchemy && c.alchemy ? viaAlchemy(k, wallet) : viaBlockscout(k, wallet), 8_000, "explorer"),
        lifiP,
      ]);
      // LI.FI's balance index skips chains it doesn't route (Blast): treat those as "not indexed" so multicall runs.
      const lifiChain = lifi.status === "fulfilled" && lifi.value && !LIFI_UNINDEXED.has(k) ? (lifi.value.get(c.id) ?? []) : null;
      let indexed = lifiChain ?? [];
      const errors: string[] = [];
      if (!lifiChain) {
        const mc = await withTimeout(viaMulticall(k, wallet), 9_000, "multicall").catch(() => null);
        if (mc) indexed = mc;
        else errors.push("token lookup unavailable");
      }
      if (native.status === "rejected" && !indexed.some((f) => f.address === ZERO)) errors.push("network busy");
      const priceOf = async (id: number) => Number(((await lifiTokens([id]).catch(() => ({}) as Record<string, never>))[id] ?? []).find((t) => t.address === ZERO)?.priceUSD ?? 0);
      // ETH-gas L2s LI.FI doesn't list (Blast, Zora) price their ETH off mainnet ETH
      const nativePrice = lifiChain ? 0 : (await priceOf(c.id)) || (c.native.symbol === "ETH" ? await priceOf(1) : 0);
      const zora = (await zoraP).coins.filter((z) => z.chainId === c.id).map(zoraToFound);
      const assets = buildChainAssets(k, { native: native.status === "fulfilled" ? native.value : null, nativePrice, indexed, extra: extra.status === "fulfilled" ? extra.value : [], zora, owner: wallet });
      return { chain: k, assets, error: errors.length && !assets.length ? errors.join(", ") : null };
    }),
  );
  const lifiOk = Boolean(await lifiP);
  const z = await zoraP;
  return { address: wallet, results, sources: [lifiOk ? "lifi" : "multicall", "rpc", useAlchemy ? "alchemy" : "blockscout", "zora"], scannedAt: Date.now(), zora: { loaded: z.coins.length, total: z.total, complete: z.complete } };
}

const cache = new Map<string, { at: number; p: Promise<WalletScan> }>();

/** Cached (30s) + de-duplicated scan of every supported chain. */
export function walletBalances(address: string, opts: { fresh?: boolean } = {}): Promise<WalletScan> {
  const wallet = getAddress(address);
  const hit = cache.get(wallet);
  if (hit && !opts.fresh && Date.now() - hit.at < TTL) return hit.p;
  if (hit && opts.fresh && Date.now() - hit.at < 5_000) return hit.p; // refresh spam guard
  const p = scanWallet(wallet, CHAIN_KEYS);
  p.then((r) => { if (r.zora && !r.zora.complete) cache.set(wallet, { at: Date.now() - TTL + 8_000, p }); }).catch(() => {});
  cache.set(wallet, { at: Date.now(), p });
  p.catch(() => cache.delete(wallet));
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return p;
}
