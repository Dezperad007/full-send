import "server-only";
import { privateConfig } from "@/config/private-config";

export type LifiToken = {
  address: `0x${string}`;
  chainId: number;
  symbol: string;
  name: string;
  decimals: number;
  priceUSD?: string;
  logoURI?: string;
};

let cache: { at: number; byChain: Record<string, LifiToken[]> } | null = null;
const TTL = 60 * 60 * 1000;

/** LI.FI token list (all supported chains), cached per server instance for 1h. */
export async function lifiTokens(chainIds: number[]): Promise<Record<string, LifiToken[]>> {
  if (!cache || Date.now() - cache.at > TTL) {
    try {
      const res = await fetch(`https://li.quest/v1/tokens?chainTypes=EVM`, {
        headers: privateConfig.lifiApiKey ? { "x-lifi-api-key": privateConfig.lifiApiKey } : {},
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
      if (res.ok) {
        const body = (await res.json()) as { tokens?: Record<string, LifiToken[]> };
        cache = { at: Date.now(), byChain: body.tokens ?? {} };
      }
    } catch {
      /* keep stale cache */
    }
  }
  const out: Record<string, LifiToken[]> = {};
  for (const id of chainIds) out[id] = cache?.byChain[String(id)] ?? [];
  return out;
}

/** Find a token by symbol on a chain (prefers the most liquid-looking match). */
export async function findTokenBySymbol(chainId: number, symbol: string): Promise<LifiToken | null> {
  const list = (await lifiTokens([chainId]))[chainId] ?? [];
  const s = symbol.toUpperCase();
  const matches = list.filter((t) => t.symbol.toUpperCase() === s);
  if (!matches.length) return null;
  return matches.sort((a, b) => Number(b.priceUSD ?? 0) - Number(a.priceUSD ?? 0))[0];
}

let svmCache: { at: number; list: LifiToken[] } | null = null;
/** LI.FI Solana token list (mints as `address`), cached 1h per instance. */
export async function lifiSolanaTokens(): Promise<LifiToken[]> {
  if (!svmCache || Date.now() - svmCache.at > TTL) {
    try {
      const res = await fetch(`https://li.quest/v1/tokens?chainTypes=SVM`, {
        headers: privateConfig.lifiApiKey ? { "x-lifi-api-key": privateConfig.lifiApiKey } : {},
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
      if (res.ok) {
        const body = (await res.json()) as { tokens?: Record<string, LifiToken[]> };
        svmCache = { at: Date.now(), list: Object.values(body.tokens ?? {}).flat() };
      }
    } catch {
      /* keep stale */
    }
  }
  return svmCache?.list ?? [];
}
