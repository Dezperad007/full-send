import "server-only";
import { createPublicClient, http, type PublicClient } from "viem";
import { chainById, rpcEnvKey } from "@/features/app/lib/chains";

const cache = new Map<number, PublicClient>();

/** Server-side read client for a supported chain (RPC from NEXT_PUBLIC_RPC_<CHAIN> or viem default). */
export function serverClient(chainId: number): PublicClient | null {
  const info = chainById(chainId);
  if (!info) return null;
  let c = cache.get(chainId);
  if (!c) {
    // eslint-disable-next-line @neynar/no-process-env
    const url = process.env[rpcEnvKey(info.key)] || undefined;
    c = createPublicClient({ chain: info.viem, transport: http(url, { timeout: 10_000 }) }) as PublicClient;
    cache.set(chainId, c);
  }
  return c;
}
