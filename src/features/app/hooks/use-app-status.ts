"use client";

import { useQuery } from "@tanstack/react-query";

export type AppStatus = { ai: boolean; model: string | null; farcasterLookup: boolean; walletConnect: boolean };

export function useAppStatus() {
  return useQuery<AppStatus>({
    queryKey: ["app-status"],
    queryFn: async () => {
      const r = await fetch("/api/ai/status");
      if (!r.ok) throw new Error("status");
      return r.json();
    },
    staleTime: Infinity,
  });
}
