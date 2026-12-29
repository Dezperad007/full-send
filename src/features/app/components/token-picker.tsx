"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { listTargets } from "@/features/app/lib/plan";
import { fmtUsd, shortAddr } from "@/features/app/lib/format";
import { isEvmAddress } from "@/features/app/lib/market";
import { hitNote, useTokenSearch, type TokenHit } from "@/features/app/hooks/use-token-search";
import { ChainBadge, Spinner, TokenLogo } from "@/features/app/components/ui";

export type PickedToken = { chain: ChainKey; address: `0x${string}`; symbol: string; decimals: number; logoURI: string | null; priceUSD?: number;
  /** from a search hit: shown on the selected-token chip so the warning stays visible after you pick it */
  name?: string; liquidityUsd?: number | null; verified?: boolean; flags?: TokenHit["flags"] };

/** Risk line for a picked token (never blocks the pick; only makes sure you see it). */
export function pickWarning(t: Pick<PickedToken, "flags" | "priceUSD" | "liquidityUsd">): string | null {
  const f = t.flags ?? [];
  if (f.includes("look-alike")) return "Look-alike name: this may be copying a real token. Check the contract address.";
  if (f.includes("unverified") || f.includes("low-liquidity")) return `${f.includes("unverified") ? "Unverified token" : "Low-liquidity token"}: anyone can create a token with any name. Check the contract address, and expect a worse price on small pools.`;
  if (!t.priceUSD) return "No price found for this token, so it may have no real market.";
  return null;
}

/** Swap target picker: popular coins with logos, plus search across EVERY token by name, symbol or contract address. */
export function TokenPicker({ chain, value, onPick, selected, onClear, excludeAddress, excludeSymbol }: { chain: ChainKey; value: { symbol: string; address?: string | null }; onPick: (t: PickedToken) => void; selected?: PickedToken | null; onClear?: () => void; excludeAddress?: string | null; excludeSymbol?: string | null }) {
  const [q, setQ] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const popular = useQuery({ queryKey: ["targets", chain], queryFn: () => listTargets(CHAINS[chain].id), staleTime: 3600_000 });
  const search = useTokenSearch(q, everywhere || isEvmAddress(q) ? null : chain);
  const hits = (search.data ?? []).filter((h): h is TokenHit & { chain: ChainKey } => h.chain !== "solana");
  const on = (sym: string, addr?: string | null) => value.address ? value.address.toLowerCase() === addr?.toLowerCase() : value.symbol.toUpperCase() === sym.toUpperCase();
  // A token picked from search isn't in the popular chips, so without this the pick would seem to vanish when the list closes.
  const chipOnly = !!selected && !(popular.data ?? []).some((t) => t.address.toLowerCase() === selected.address.toLowerCase());
  const warn = selected ? pickWarning(selected) : null;
  const pick = (h: TokenHit & { chain: ChainKey }) => {
    onPick({ ...h, address: h.address as `0x${string}`, priceUSD: h.priceUSD ?? undefined, name: h.name, liquidityUsd: h.liquidityUsd, verified: h.verified, flags: h.flags });
    setQ("");
    (document.activeElement as HTMLElement | null)?.blur?.(); // close the phone keyboard so the chosen token is in view
  };
  return (
    <div className="space-y-2">
      {chipOnly && selected && (
        <div data-testid="picked-token" className="space-y-1.5" aria-live="polite">
          <div className="si-holo flex items-center gap-2.5 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line-strong)] px-2.5 py-2">
            <TokenLogo src={selected.logoURI} symbol={selected.symbol} chain={selected.chain} address={selected.address} size={26} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold">{selected.symbol} {selected.name && selected.name !== selected.symbol && <span className="font-normal text-[var(--si-muted)]">{selected.name}</span>}</span>
              <span className="si-num block text-[10px] text-[var(--si-dim)]">{shortAddr(selected.address, 5)} · Selected</span>
            </span>
            <ChainBadge chain={selected.chain} />
            {onClear && <button type="button" onClick={onClear} aria-label={`Clear ${selected.symbol}`} className="si-focus -mr-1 grid size-7 place-items-center text-[var(--si-muted)]"><X className="size-4" aria-hidden /></button>}
          </div>
          {warn && <p role="note" className="text-[10px] text-[var(--si-amber)]">⚠ {warn}</p>}
        </div>
      )}
      <label className="flex items-center gap-2 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.45)] px-2.5 py-2 focus-within:border-[var(--si-line-strong)]">
        <Search className="size-3.5 text-[var(--si-dim)]" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search coin or paste contract" aria-label="Search tokens" type="search" inputMode="search" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" enterKeyHint="search"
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
                <button type="button" role="option" aria-selected={on(h.symbol, h.address)} onClick={() => pick(h)}
                  className={`flex w-full items-center gap-2.5 px-2.5 py-2 text-left hover:bg-white/5 ${on(h.symbol, h.address) ? "si-holo" : ""}`}>
                  <TokenLogo src={h.logoURI} symbol={h.symbol} chain={h.chain} address={h.address} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold">{h.symbol} <span className="font-normal text-[var(--si-muted)]">{h.name}</span></span>
                    <span className="si-num block text-[10px] text-[var(--si-dim)]">{shortAddr(h.address, 5)}{hitNote(h) && <span className={hitNote(h)!.warn ? " text-[var(--si-amber)]" : ""}> · {hitNote(h)!.text}</span>}</span>
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    <ChainBadge chain={h.chain} />
                    {h.priceUSD ? <span className="si-num text-[10px] text-[var(--si-muted)]">{fmtUsd(h.priceUSD)}</span> : <span className="text-[10px] uppercase text-[var(--si-amber)]">no price</span>}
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
          {(popular.data ?? []).filter((t) => {
            if (excludeAddress && t.address.toLowerCase() === excludeAddress.toLowerCase()) return false;
            if (excludeSymbol && t.symbol.toUpperCase() === excludeSymbol.toUpperCase()) return false;
            return true;
          }).slice(0, 24).map((t) => (
            <button key={t.address} role="radio" aria-checked={on(t.symbol, t.address)} onClick={() => onPick({ chain, address: t.address, symbol: t.symbol, decimals: t.decimals, logoURI: t.logoURI ?? null, priceUSD: t.priceUSD })}
              className={`flex min-h-10 items-center gap-1.5 border px-2 py-2 text-[11px] font-bold ${on(t.symbol, t.address) ? "si-holo border-[var(--si-line-strong)] text-[var(--si-text)] shadow-[0_0_14px_-4px_rgba(127,220,255,.6)]" : "border-[var(--si-line)] text-[var(--si-muted)]"}`}>
              <TokenLogo src={t.logoURI} symbol={t.symbol} chain={chain} address={t.address} size={18} badge={false} />
              {t.symbol}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
