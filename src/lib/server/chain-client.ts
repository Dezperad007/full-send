import "server-only";
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { rpcUrls } from "@/features/app/lib/rpc";
import { chainById, rpcEnvKey } from "@/features/app/lib/chains";

const cache = new Map<number, PublicClient>();

/** Server-side read client for a supported chain (NEXT_PUBLIC_RPC_<CHAIN>, viem default, then free public fallbacks). */
export function serverClient(chainId: number): PublicClient | null {
  const info = chainById(chainId);
  if (!info) return null;
  let c = cache.get(chainId);
  if (!c) {
    // eslint-disable-next-line @neynar/no-process-env
    const url = process.env[rpcEnvKey(info.key)] || undefined;
    const urls = rpcUrls(info.key, url, info.viem.rpcUrls.default.http[0]);
    c = createPublicClient({ chain: info.viem, transport: fallback(urls.map((u) => http(u, { timeout: 10_000 }))) }) as PublicClient;
    cache.set(chainId, c);
  }
  return c;
}
