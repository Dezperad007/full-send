import { fallback, http, type Transport } from "viem";
import { RPC_OVERRIDES } from "@/config/client-env";
import type { ChainKey } from "@/features/app/lib/chains";

export { RPC_OVERRIDES };

/** Free, keyless public RPCs tried after the configured / viem default one (balances must not vanish when one node is busy). */
export const PUBLIC_RPCS: Record<ChainKey, string[]> = {
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  base: ["https://base-rpc.publicnode.com", "https://base.drpc.org"],
  arbitrum: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"],
  optimism: ["https://optimism-rpc.publicnode.com", "https://optimism.drpc.org"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
  bsc: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org", "https://bsc.drpc.org"],
  avalanche: ["https://avalanche-c-chain-rpc.publicnode.com", "https://avalanche.drpc.org"],
  zksync: ["https://zksync.drpc.org"],
  linea: ["https://linea-rpc.publicnode.com", "https://linea.drpc.org"],
  scroll: ["https://scroll-rpc.publicnode.com", "https://scroll.drpc.org"],
  unichain: ["https://unichain-rpc.publicnode.com", "https://unichain.drpc.org"],
  // v3.28: rpc.blast.io, publicnode (403) and drpc (no eth_getBalance) all stopped serving Blast; Pocket works keyless with CORS
  blast: ["https://blast.api.pocket.network", "https://lb.routeme.sh/rpc/evm/81457"],
  zora: ["https://zora.drpc.org"],
  gnosis: ["https://gnosis-rpc.publicnode.com", "https://gnosis.drpc.org"],
  mantle: ["https://mantle-rpc.publicnode.com", "https://mantle.drpc.org"],
  celo: ["https://celo-rpc.publicnode.com", "https://celo.drpc.org"],
};

/** Chains whose viem default RPC no longer answers: skip it so reads don't wait on a dead node first. */
export const DEAD_DEFAULT_RPC: ReadonlySet<ChainKey> = new Set<ChainKey>(["blast"]);

/** Ordered RPC URLs for a chain: configured override, then the viem default (unless dead), then the free public fallbacks. */
export function rpcUrls(k: ChainKey, override?: string, viemDefault?: string): string[] {
  const list = [override, DEAD_DEFAULT_RPC.has(k) ? undefined : viemDefault, ...PUBLIC_RPCS[k]].filter((u): u is string => !!u);
  return list.filter((u, i) => list.indexOf(u) === i);
}

/** Browser transport: configured RPC (or viem default) first, then the free public fallbacks. */
export function clientTransport(k: ChainKey): Transport {
  const opts = { batch: true, retryCount: 1, timeout: 8_000 } as const;
  const urls = DEAD_DEFAULT_RPC.has(k) && !RPC_OVERRIDES[k] ? PUBLIC_RPCS[k] : [RPC_OVERRIDES[k] || undefined, ...PUBLIC_RPCS[k]];
  return fallback(urls.map((u) => http(u, opts)), { retryCount: 1 });
}
