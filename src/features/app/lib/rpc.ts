import { fallback, http, type Transport } from "viem";
import { RPC_OVERRIDES } from "@/config/client-env";
import type { ChainKey } from "@/features/app/lib/chains";

export { RPC_OVERRIDES };

/** Free, keyless public RPCs tried after the configured / viem default one (balances must not vanish when one node is busy). */
export const PUBLIC_RPCS: Record<ChainKey, string[]> = {
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com", "https://eth.drpc.org"],
  base: ["https://base-rpc.publicnode.com", "https://base.llamarpc.com", "https://base.drpc.org"],
  arbitrum: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"],
  optimism: ["https://optimism-rpc.publicnode.com", "https://optimism.drpc.org"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org", "https://polygon.llamarpc.com"],
  bsc: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org", "https://bsc.drpc.org"],
  avalanche: ["https://avalanche-c-chain-rpc.publicnode.com", "https://avalanche.drpc.org"],
  zksync: ["https://zksync.drpc.org"],
  linea: ["https://linea-rpc.publicnode.com", "https://linea.drpc.org"],
  scroll: ["https://scroll-rpc.publicnode.com", "https://scroll.drpc.org"],
  unichain: ["https://unichain-rpc.publicnode.com", "https://unichain.drpc.org"],
  blast: ["https://blast-rpc.publicnode.com", "https://blast.drpc.org"],
  zora: ["https://zora.drpc.org"],
  gnosis: ["https://gnosis-rpc.publicnode.com", "https://gnosis.drpc.org"],
  mantle: ["https://mantle-rpc.publicnode.com", "https://mantle.drpc.org"],
  celo: ["https://celo-rpc.publicnode.com", "https://celo.drpc.org"],
};

/** Browser transport: configured RPC (or viem default) first, then the free public fallbacks. */
export function clientTransport(k: ChainKey): Transport {
  const opts = { batch: true, retryCount: 1, timeout: 8_000 } as const;
  return fallback([http(RPC_OVERRIDES[k] || undefined, opts), ...PUBLIC_RPCS[k].map((u) => http(u, opts))], { retryCount: 1 });
}
