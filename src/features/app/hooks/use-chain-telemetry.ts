"use client";

import { useQueries } from "@tanstack/react-query";
import { useConfig } from "wagmi";
import { getPublicClient } from "wagmi/actions";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";

export type Telemetry = { chain: ChainKey; block: number | null; gwei: number | null; ok: boolean };

/** Read-only live readouts (block height + gas price) per chain. Polls every 12s; pauses when tab hidden (react-query default). */
export function useChainTelemetry(chains: ChainKey[]): Telemetry[] {
  const config = useConfig();
  const qs = useQueries({
    queries: chains.map((k) => ({
      queryKey: ["telemetry", k],
      refetchInterval: 12_000,
      refetchIntervalInBackground: false,
      retry: 1,
      staleTime: 6_000,
      queryFn: async () => {
        const client = getPublicClient(config, { chainId: CHAINS[k].id as never });
        if (!client) throw new Error("no client");
        const [block, gas] = await Promise.all([client.getBlockNumber(), client.getGasPrice()]);
        return { block: Number(block), gwei: Number(gas) / 1e9 };
      },
    })),
  });
  return chains.map((k, i) => ({ chain: k, block: qs[i].data?.block ?? null, gwei: qs[i].data?.gwei ?? null, ok: Boolean(qs[i].data) }));
}
