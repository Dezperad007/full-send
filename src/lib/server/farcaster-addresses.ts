import "server-only";
import { getAddress, isAddress } from "viem";
import { privateConfig } from "@/config/private-config";

export type FcAddresses = { fid: number | null; evm: `0x${string}`[]; solana: string[]; source: "farcaster" | "neynar" | "none" };

type V = { address: string; protocol: "ethereum" | "solana"; isPrimary?: boolean };

/** Order: primary first, then the rest; checksummed + de-duplicated. Pure — unit tested. */
export function normalizeVerifications(list: V[]): { evm: `0x${string}`[]; solana: string[] } {
  const sorted = [...list].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
  const evm = [...new Set(sorted.filter((v) => v.protocol === "ethereum" && isAddress(v.address)).map((v) => getAddress(v.address)))];
  const solana = [...new Set(sorted.filter((v) => v.protocol === "solana" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v.address)).map((v) => v.address))];
  return { evm, solana };
}

const cache = new Map<string, { at: number; v: FcAddresses }>();
const TTL = 10 * 60_000;

async function byFid(fid: number): Promise<FcAddresses> {
  // Public Farcaster client API — no key needed
  const r = await fetch(`https://api.farcaster.xyz/v2/verifications?fid=${fid}`, { signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`farcaster ${r.status}`);
  const j = (await r.json()) as { result?: { verifications?: V[] } };
  return { fid, ...normalizeVerifications(j.result?.verifications ?? []), source: "farcaster" };
}

async function byAddressNeynar(address: string): Promise<FcAddresses> {
  const key = privateConfig.neynarApiKey;
  if (!key) return { fid: null, evm: [], solana: [], source: "none" };
  const r = await fetch(`https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${address}`, { headers: { "x-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(5_000) });
  if (!r.ok) return { fid: null, evm: [], solana: [], source: "none" };
  const j = (await r.json()) as Record<string, { fid: number }[]>;
  const fid = Object.values(j).flat()[0]?.fid;
  return fid ? byFid(fid) : { fid: null, evm: [], solana: [], source: "none" };
}

export async function farcasterAddresses(q: { fid?: number; address?: string }): Promise<FcAddresses> {
  const k = q.fid ? `fid:${q.fid}` : `addr:${q.address?.toLowerCase()}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const v = q.fid ? await byFid(q.fid) : await byAddressNeynar(q.address ?? "");
  cache.set(k, { at: Date.now(), v });
  if (cache.size > 2000) cache.clear();
  return v;
}
