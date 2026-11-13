import "server-only";
import { createPublicClient, createWalletClient, fallback, http, type Account, type Chain, type PublicClient, type WalletClient } from "viem";
import { base, baseSepolia } from "viem/chains";
import { privateConfig } from "@/config/private-config";

/** Chains Auto-pay can ever touch. 84532 is test-only: it is NOT in the default allowlist, so production can't reach it. */
const CHAINS: Record<number, { chain: Chain; rpcEnv: string; fallbacks: string[] }> = {
  8453: { chain: base, rpcEnv: "NEXT_PUBLIC_RPC_BASE", fallbacks: ["https://mainnet.base.org"] },
  84532: { chain: baseSepolia, rpcEnv: "RPC_BASE_SEPOLIA", fallbacks: ["https://sepolia.base.org"] },
};

export function executorChainIds(): number[] { return privateConfig.scheduleExecutorChainIds; }
export function executorChainAllowed(chainId: number): boolean { return !!CHAINS[chainId] && executorChainIds().includes(chainId); }

function urls(chainId: number): string[] {
  const c = CHAINS[chainId];
  // eslint-disable-next-line @neynar/no-process-env
  const custom = process.env[c.rpcEnv];
  return [...(custom ? [custom] : []), ...c.fallbacks];
}

export function autopayPublicClient(chainId: number): PublicClient | null {
  const c = CHAINS[chainId];
  if (!c) return null;
  return createPublicClient({ chain: c.chain, transport: fallback(urls(chainId).map((u) => http(u, { timeout: 15_000 }))) }) as PublicClient;
}

export function autopayWalletClient(chainId: number, account: Account): WalletClient | null {
  const c = CHAINS[chainId];
  if (!c) return null;
  return createWalletClient({ account, chain: c.chain, transport: http(urls(chainId)[0], { timeout: 20_000 }) });
}
