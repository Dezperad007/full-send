"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TradeChain } from "@/features/app/lib/market";

export type TokenHit = { chain: TradeChain; address: string; symbol: string; name: string; decimals: number; logoURI: string | null; priceUSD: number | null;
  liquidityUsd?: number | null; mcap?: number | null; verified?: boolean; flags?: ("unverified" | "low-liquidity" | "look-alike")[];
};

const usd = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`);
/** Short risk / size note for a search hit, e.g. "⚠ look-alike · liq $3K". */
export function hitNote(h: TokenHit): { text: string; warn: boolean } | null {
  const f = h.flags ?? [];
  const parts: string[] = [];
  if (f.includes("look-alike")) parts.push("⚠ look-alike");
  else if (f.includes("unverified")) parts.push("unverified");
  if (h.liquidityUsd) parts.push(`liq ${usd(h.liquidityUsd)}`);
  else if (h.mcap) parts.push(`mcap ${usd(h.mcap)}`);
  return parts.length ? { text: parts.join(" · "), warn: f.includes("look-alike") || f.includes("low-liquidity") } : null;
}

/** Debounced search over every token (symbol, name, or contract/mint) — server-cached, so repeated searches are instant. */
export function useTokenSearch(q: string, chain: TradeChain | null) {
  const [debounced, setDebounced] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 220);
    return () => clearTimeout(t);
  }, [q]);
  return useQuery({
    queryKey: ["token-search", debounced, chain],
    enabled: debounced.length >= 2,
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/tokens/search?q=${encodeURIComponent(debounced)}${chain ? `&chain=${chain}` : ""}`, { signal });
      const j = (await r.json().catch(() => ({}))) as { tokens?: TokenHit[] };
      return j.tokens ?? [];
    },
  });
}
