"use client";

import { useRef } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { getAddress } from "viem";
import { useActiveAddress } from "@/features/app/hooks/use-active-address";
import { CHAIN_KEYS, type ChainKey } from "@/features/app/lib/chains";
import { DEMO_ADDRESS, DEMO_ASSETS } from "@/features/app/lib/demo";
import type { SolAsset } from "@/features/app/lib/solana";
import { demoModeAtom, environmentAtom, includeLinkedAtom, watchAtom } from "@/features/app/state/atoms";
import type { Address, TokenAsset } from "@/features/app/lib/types";

type ChainScan = { chain: ChainKey; assets: TokenAsset[]; error: string | null };
type WalletScan = { address: Address; results: ChainScan[]; sources?: string[]; zora?: { loaded: number; total: number | null; complete: boolean } };
type FcAddresses = { fid: number | null; evm: Address[]; solana: string[]; error?: string };

export type ChainState = { valueUsd: number; count: number; error: string | null; loading: boolean };
export type SolHolding = SolAsset & { owner: string; balanceNum: number; valueUsd: number };

export type WalletAssets = {
  /** The wallet that can sign (undefined in watch mode). */
  account: Address | undefined;
  isDemo: boolean;
  /** Read-only view of someone's addresses (?watch= / ?fid=) */
  isWatch: boolean;
  /** Every EVM address being shown: signer first, then linked Farcaster wallets. */
  addresses: Address[];
  solanaAddresses: string[];
  fid: number | null;
  /** All coins, including hidden spam (UI filters). Sorted by USD value. */
  assets: TokenAsset[];
  solana: SolHolding[];
  byChain: Record<ChainKey, ChainState>;
  totalUsd: number;
  /** USD held by the wallet you're signed in with (spendable here). */
  spendableUsd: number;
  isLoading: boolean;
  isFetching: boolean;
  scannedChains: number;
  /** Per-address problems in plain words. */
  problems: string[];
  zoraLoading?: boolean;
  refetch: () => void;
};

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(body.error ?? `Request failed (${r.status})`);
  return body;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Merge per-address scans into one list. Pure — unit tested. */
export function mergeScans(scans: { address: Address; results: ChainScan[] }[], signer: Address | undefined): TokenAsset[] {
  const me = signer?.toLowerCase();
  const out: TokenAsset[] = [];
  for (const s of scans) {
    const own = s.address.toLowerCase() === me;
    for (const r of s.results)
      for (const a of r.assets) out.push({ ...a, owner: s.address, viewOnly: !own, id: own ? a.id : `${a.id}@${s.address.toLowerCase()}` });
  }
  return out.sort((x, y) => y.valueUsd - x.valueUsd || Number(Boolean(x.spam)) - Number(Boolean(y.spam)) || y.balanceNum - x.balanceNum);
}

/** One request per wallet covers all 16 chains; linked Farcaster wallets + Solana are merged in. */
export function useWalletAssets(): WalletAssets {
  const { address } = useActiveAddress();
  const env = useAtomValue(environmentAtom);
  const watch = useAtomValue(watchAtom);
  const includeLinked = useAtomValue(includeLinkedAtom);
  const isDemo = useAtomValue(demoModeAtom) && !address && !watch;
  const isWatch = Boolean(watch) && !address;
  const account = isDemo ? DEMO_ADDRESS : address;

  const fid = watch?.fid ?? env.userFid ?? null;
  const fc = useQuery({
    queryKey: ["fc-addresses", fid, fid ? null : account],
    enabled: !isDemo && includeLinked && Boolean(fid || account),
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: () => getJson<FcAddresses>(fid ? `/api/fc/addresses?fid=${fid}` : `/api/fc/addresses?address=${account}`),
  });

  const seen = new Set<string>();
  const addresses = [account, watch?.address, ...(includeLinked ? (fc.data?.evm ?? []) : [])]
    .filter((a): a is Address => Boolean(a))
    .map((a) => getAddress(a))
    .filter((a) => (seen.has(a.toLowerCase()) ? false : (seen.add(a.toLowerCase()), true)));
  const solanaAddresses = includeLinked && !isDemo ? (fc.data?.solana ?? []) : [];

  // A manual refresh asks the server to skip its 30s cache (it still throttles to once per 5s).
  const freshRef = useRef(false);
  const evm = useQueries({
    queries: addresses.map((a) => ({
      queryKey: ["balances", a, isDemo],
      staleTime: 45_000,
      // Zora coins load in pages server-side; poll briefly until the full list is in.
      refetchInterval: (q: { state: { data?: WalletScan } }) => (isDemo ? false : q.state.data?.zora && !q.state.data.zora.complete ? 8_000 : 120_000),
      retry: 1,
      queryFn: async (): Promise<WalletScan> =>
        isDemo
          ? { address: a, results: CHAIN_KEYS.map((chain) => ({ chain, assets: DEMO_ASSETS.filter((x) => x.chain === chain), error: null })) }
          : getJson<WalletScan>(`/api/balances?address=${a}${freshRef.current ? "&fresh=1" : ""}`),
    })),
  });
  const sol = useQueries({
    queries: solanaAddresses.map((a) => ({
      queryKey: ["sol-balances", a],
      staleTime: 45_000,
      retry: 1,
      queryFn: () => getJson<{ assets: SolAsset[] }>(`/api/solana/balances?address=${a}`),
    })),
  });

  const signer = isWatch ? undefined : account;
  const scans = evm.flatMap((q, i) => (q.data ? [{ address: addresses[i], results: q.data.results }] : []));
  // Watch mode: the watched address is shown as "yours" visually but nothing is spendable (no signer).
  const assets = mergeScans(scans, signer ?? (isWatch ? addresses[0] : undefined)).map((a) => (isWatch ? { ...a, viewOnly: true } : a));

  const solana: SolHolding[] = sol.flatMap((q, i) =>
    (q.data?.assets ?? []).map((a) => {
      const n = Number(a.raw) / 10 ** a.decimals;
      return { ...a, owner: solanaAddresses[i], balanceNum: n, valueUsd: n * (a.priceUsd ?? 0) };
    }),
  ).filter((a) => a.balanceNum > 0);

  const anyLoading = evm.some((q) => q.isLoading);
  const byChain = {} as Record<ChainKey, ChainState>;
  for (const k of CHAIN_KEYS) {
    const a = assets.filter((x) => x.chain === k && !x.spam);
    const errs = evm.map((q) => q.data?.results.find((r) => r.chain === k)?.error).filter(Boolean) as string[];
    byChain[k] = { valueUsd: a.reduce((s, x) => s + x.valueUsd, 0), count: a.length, error: errs[0] ?? null, loading: anyLoading };
  }

  const problems: string[] = [];
  evm.forEach((q, i) => q.error && problems.push(`Couldn't load ${short(addresses[i])}: ${(q.error as Error).message}`));
  sol.forEach((q, i) => q.error && problems.push(`Couldn't load Solana wallet ${short(solanaAddresses[i])}`));
  if (fc.data?.error) problems.push(fc.data.error);

  const visible = assets.filter((a) => !a.spam);
  const solUsd = solana.reduce((s, a) => s + a.valueUsd, 0);
  const done = addresses.length > 0 && !anyLoading;
  return {
    account: signer,
    isDemo,
    isWatch,
    addresses,
    solanaAddresses,
    fid: fc.data?.fid ?? fid,
    assets,
    solana,
    byChain,
    totalUsd: visible.reduce((s, a) => s + a.valueUsd, 0) + solUsd,
    spendableUsd: visible.filter((a) => !a.viewOnly).reduce((s, a) => s + a.valueUsd, 0),
    isLoading: addresses.length > 0 && evm.every((q) => q.isLoading),
    isFetching: evm.some((q) => q.isFetching) || sol.some((q) => q.isFetching) || fc.isFetching,
    scannedChains: done ? CHAIN_KEYS.length : 0,
    problems,
    zoraLoading: evm.some((q) => q.data?.zora && !q.data.zora.complete),
    refetch: () => {
      freshRef.current = true;
      Promise.all(evm.map((q) => q.refetch())).finally(() => { freshRef.current = false; });
      sol.forEach((q) => void q.refetch());
    },
  };
}
