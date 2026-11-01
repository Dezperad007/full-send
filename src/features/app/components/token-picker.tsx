"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { listTargets } from "@/features/app/lib/plan";
import { fmtUsd, shortAddr } from "@/features/app/lib/format";
import { isEvmAddress } from "@/features/app/lib/market";
import { hitNote, useTokenSearch, type TokenHit } from "@/features/app/hooks/use-token-search";
import { ChainBadge, Spinner, TokenLogo } from "@/features/app/components/ui";

export type PickedToken = { chain: ChainKey; address: `0x${string}`; symbol: string; decimals: number; logoURI: string | null; priceUSD?: number };

/** Swap target picker: popular coins with logos, plus search across EVERY token by name, symbol or contract address. */
export function TokenPicker({ chain, value, onPick }: { chain: ChainKey; value: { symbol: string; address?: string | null }; onPick: (t: PickedToken) => void }) {
  const [q, setQ] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const popular = useQuery({ queryKey: ["targets", chain], queryFn: () => listTargets(CHAINS[chain].id), staleTime: 3600_000 });
  const search = useTokenSearch(q, everywhere || isEvmAddress(q) ? null : chain);
  const hits = (search.data ?? []).filter((h): h is TokenHit & { chain: ChainKey } => h.chain !== "solana");
  const on = (sym: string, addr?: string | null) => value.address ? value.address.toLowerCase() === addr?.toLowerCase() : value.symbol.toUpperCase() === sym.toUpperCase();
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.45)] px-2.5 py-2 focus-within:border-[var(--si-line-strong)]">
        <Search className="size-3.5 text-[var(--si-dim)]" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search any coin, or paste a contract address" aria-label="Search tokens" type="search" inputMode="search" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" enterKeyHint="search"
          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--si-text)] outline-none placeholder:text-[var(--si-dim)]" />
        {search.isFetching && <Spinner />}
      </label>
      {q.trim().length >= 2 ? (
        <>
          <label className="flex items-center gap-1.5 text-[10px] text-[var(--si-muted)]">
            <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} /> Search every chain (not just {CHAINS[chain].name})
          </label>
          <ul className="max-h-72 divide-y divide-[var(--si-line)] overflow-y-auto rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)]" role="listbox" aria-label="Search results">
            {hits.map((h) => (
              <li key={`${h.chain}:${h.address}`}>
                <button role="option" aria-selected={on(h.symbol, h.address)} onClick={() => { onPick({ ...h, address: h.address as `0x${string}`, priceUSD: h.priceUSD ?? undefined }); setQ(""); }}
                  className={`flex w-full items-center gap-2.5 px-2.5 py-2 text-left hover:bg-white/5 ${on(h.symbol, h.address) ? "si-holo" : ""}`}>
                  <TokenLogo src={h.logoURI} symbol={h.symbol} chain={h.chain} address={h.address} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold">{h.symbol} <span className="font-normal text-[var(--si-muted)]">{h.name}</span></span>
                    <span className="si-num block text-[10px] text-[var(--si-dim)]">{shortAddr(h.address, 5)}{hitNote(h) && <span className={hitNote(h)!.warn ? " text-[var(--si-amber)]" : ""}> · {hitNote(h)!.text}</span>}</span>
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    <ChainBadge chain={h.chain} />
                    {h.priceUSD ? <span className="si-num text-[10px] text-[var(--si-muted)]">{fmtUsd(h.priceUSD)}</span> : <span className="text-[9px] uppercase text-[var(--si-amber)]">no price</span>}
                  </span>
                </button>
              </li>
            ))}
            {!search.isFetching && search.isFetched && !hits.length && <li className="px-3 py-4 text-center text-[11px] text-[var(--si-dim)]">No token found{everywhere ? "" : ` on ${CHAINS[chain].name} — try “Search every chain”`}.</li>}
          </ul>
          <p className="text-[10px] text-[var(--si-dim)]">Anyone can create a token with any name. Check the contract address — tokens without a price may have no market.</p>
        </>
      ) : (
        <div className="no-scrollbar flex flex-wrap gap-1.5" role="radiogroup" aria-label="Popular tokens">
          {popular.isLoading && <Spinner />}
          {(popular.data ?? []).slice(0, 24).map((t) => (
            <button key={t.address} role="radio" aria-checked={on(t.symbol, t.address)} onClick={() => onPick({ chain, address: t.address, symbol: t.symbol, decimals: t.decimals, logoURI: t.logoURI ?? null, priceUSD: t.priceUSD })}
              className={`flex items-center gap-1.5 border py-1 pl-1 pr-2 text-[11px] font-bold ${on(t.symbol, t.address) ? "si-holo border-[var(--si-line-strong)] text-[var(--si-text)] shadow-[0_0_14px_-4px_rgba(127,220,255,.6)]" : "border-[var(--si-line)] text-[var(--si-muted)]"}`}>
              <TokenLogo src={t.logoURI} symbol={t.symbol} chain={chain} address={t.address} size={18} badge={false} />
              {t.symbol}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
