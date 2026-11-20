import { NextResponse } from "next/server";
import { encodeFunctionData, hexToBigInt, type Hex } from "viem";
import { clientEnv } from "@/config/client-env";
import { privateConfig } from "@/config/private-config";
import { DEFAULT_VAULT_PIN, EARN_LOG_RPCS, parseVault, pinVault, type VaultPin } from "@/features/app/lib/earn";
import {
  AAVE_DATA_PROVIDER_ABI,
  AAVE_V3_DATA_PROVIDER,
  MORPHO_GRAPHQL,
  MORPHO_GRAPHQL_FALLBACK,
  USDC_BASE,
  YIELD_OPTIONS,
  aaveApyPctFromLiquidityRate,
  parseAaveReserveWords,
  parseMorphoVaults,
  tvlUsdFromAmount,
  type YieldOptionView,
} from "@/features/app/lib/earn-options";
import { guard } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

function pin(): VaultPin {
  const [address, chainId, asset] = privateConfig.earnVaultPin.split(",").map((x) => x.trim());
  return address && chainId && asset ? { address, chainId: Number(chainId), asset } : DEFAULT_VAULT_PIN;
}

type Live = { apyPct: number | null; tvlUsd: number | null };
const cache: { at: number; live: Record<string, Live> } = { at: 0, live: {} };
const TTL_MS = 120_000;

const MORPHO_QUERY = `query($addrs: [String!]!) {
  vaults(first: 20, where: { chainId_in: [8453], address_in: $addrs }) {
    items { address state { netApy totalAssetsUsd } }
  }
}`;

async function fetchMorpho(addrs: string[]): Promise<Record<string, Live>> {
  const body = JSON.stringify({ query: MORPHO_QUERY, variables: { addrs } });
  for (const url of [MORPHO_GRAPHQL, MORPHO_GRAPHQL_FALLBACK]) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) continue;
      const parsed = parseMorphoVaults(await r.json());
      if (Object.keys(parsed).length) return parsed;
    } catch { /* next endpoint */ }
  }
  return {};
}

async function fetchPrivyApy(): Promise<Live | null> {
  const id = privateConfig.privyEarnVaultId;
  if (!id || !privateConfig.privyAppSecret || !clientEnv.privyAppId) return null;
  try {
    const auth = Buffer.from(`${clientEnv.privyAppId}:${privateConfig.privyAppSecret}`).toString("base64");
    const r = await fetch(`https://api.privy.io/v1/earn/ethereum/vaults/${encodeURIComponent(id)}`, {
      headers: { authorization: `Basic ${auth}`, "privy-app-id": clientEnv.privyAppId },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const v = pinVault(parseVault(await r.json()), pin());
    if (!v.enabled) return null;
    return { apyPct: v.apyPct, tvlUsd: v.tvlUsd };
  } catch {
    return null;
  }
}

async function rpcCall(to: `0x${string}`, data: Hex): Promise<Hex | null> {
  for (const rpc of EARN_LOG_RPCS) {
    try {
      const r = await fetch(rpc.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) continue;
      const j = (await r.json()) as { result?: unknown };
      if (typeof j.result === "string" && j.result.startsWith("0x") && j.result.length > 2) return j.result as Hex;
    } catch { /* next */ }
  }
  return null;
}

async function fetchAave(): Promise<Live | null> {
  const data = encodeFunctionData({ abi: AAVE_DATA_PROVIDER_ABI, functionName: "getReserveData", args: [USDC_BASE] });
  const raw = await rpcCall(AAVE_V3_DATA_PROVIDER, data);
  if (!raw || raw.length < 2 + 64 * 6) return null;
  const hex = raw.slice(2);
  const words: bigint[] = [];
  for (let i = 0; i + 64 <= hex.length; i += 64) words.push(hexToBigInt(`0x${hex.slice(i, i + 64)}`));
  const parsed = parseAaveReserveWords(words);
  if (!parsed) return null;
  return {
    apyPct: aaveApyPctFromLiquidityRate(parsed.liquidityRate),
    tvlUsd: tvlUsdFromAmount(parsed.totalAToken, 6, 1),
  };
}

async function liveRates(): Promise<Record<string, Live>> {
  if (Date.now() - cache.at < TTL_MS && Object.keys(cache.live).length) return cache.live;
  const morphoAddrs = YIELD_OPTIONS.filter((o) => o.source === "morpho").map((o) => o.address);
  const [morpho, privy, aave] = await Promise.all([fetchMorpho(morphoAddrs), fetchPrivyApy(), fetchAave()]);
  const live: Record<string, Live> = { ...morpho };
  const privyOpt = YIELD_OPTIONS.find((o) => o.source === "privy");
  if (privyOpt && privy) live[privyOpt.address.toLowerCase()] = privy;
  const aaveOpt = YIELD_OPTIONS.find((o) => o.source === "aave");
  if (aaveOpt && aave) live[aaveOpt.address.toLowerCase()] = aave;
  cache.at = Date.now();
  cache.live = live;
  return live;
}

/** Public catalog of Earn options with live APY/TVL when the upstreams answer. Dashes (null) on failure. */
export async function GET(req: Request) {
  const blocked = await guard(req, "earn-options", 30);
  if (blocked) return blocked;
  try {
    const live = await liveRates();
    const options: YieldOptionView[] = YIELD_OPTIONS.map((o) => {
      const l = live[o.address.toLowerCase()];
      return { ...o, apyPct: l?.apyPct ?? null, tvlUsd: l?.tvlUsd ?? null };
    });
    return NextResponse.json({ options }, { headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=600" } });
  } catch {
    const options: YieldOptionView[] = YIELD_OPTIONS.map((o) => ({ ...o, apyPct: null, tvlUsd: null }));
    return NextResponse.json({ options }, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=300" } });
  }
}
