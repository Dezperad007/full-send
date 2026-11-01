"use client";

import { useQuery } from "@tanstack/react-query";
import { useConfig } from "wagmi";
import { getPublicClient } from "wagmi/actions";
import type { ChainBatch } from "@/features/app/lib/calls";
import { simulateBatch, type SimResult } from "@/features/app/lib/simulate";
import type { Address } from "@/features/app/lib/types";

/** Simulates every per-chain bundle before the confirm button unlocks. */
export function useSimulation(batches: ChainBatch[], account: Address | undefined, enabled: boolean, stamp: number | null) {
  const config = useConfig();
  return useQuery({
    queryKey: ["simulate", account, stamp, batches.map((b) => `${b.chainId}:${b.calls.map((c) => `${c.to}${c.data ?? ""}${c.value ?? ""}`).join("|")}`)],
    enabled: enabled && !!account && batches.length > 0,
    staleTime: 20_000,
    retry: 0,
    queryFn: async (): Promise<SimResult[]> =>
      Promise.all(
        batches.map(async (b) => {
          const client = getPublicClient(config, { chainId: b.chainId as never });
          if (!client) return { chainId: b.chainId, method: "unavailable", deltas: [], flags: [{ level: "warn", code: "no-sim", message: "No RPC for this chain — review carefully" }], blocked: false } satisfies SimResult;
          const r = await simulateBatch(client, account!, b);
          if (r.gasUsed) {
            const price = await client.getGasPrice().catch(() => null);
            if (price) r.feeWei = r.gasUsed * price;
          }
          return r;
        }),
      ),
  });
}
