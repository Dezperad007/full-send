"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAtom, useSetAtom } from "jotai";
import { ArrowLeft, Flame, Search } from "lucide-react";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { SWAP_CHAINS } from "@/features/app/lib/chain-caps";
import { CATEGORIES, isEvmAddress, isSolanaMint, type CategoryId, type MarketCoin, type TradeChain } from "@/features/app/lib/market";
import { fmtUsd, shortAddr } from "@/features/app/lib/format";
import { allStocksRestricted, visibleStocks, type StockToken } from "@/features/app/lib/stocks";
import { screenAtom, selectionAtom, type SwapPrefill } from "@/features/app/state/atoms";
import type { WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import { hitNote, useTokenSearch, type TokenHit } from "@/features/app/hooks/use-token-search";
import { CoinbaseStocksLink, useStocksInfo, type StockPick } from "@/features/app/components/stock-picker";
import { Btn, Empty, Notice, Panel, Skeleton, Spinner, TokenLogo } from "@/features/app/components/ui";

type MarketData = { coins: MarketCoin[]; source: "coingecko" | "lifi"; trending: string[] };
const PAGE = 30;
const SOL = { name: "Solana", color: "#14F195", icon: "https://icons.llamao.fi/icons/chains/rsz_solana.jpg" };
const chainMeta = (c: TradeChain) => (c === "solana" ? SOL : CHAINS[c]);

/** Browse & buy: categories × chains, search anything (incl. contract address), tap a coin → swap with it preselected. */
export function TradePage({ w }: { w: WalletAssets }) {
  const setScreen = useSetAtom(screenAtom);
  const [sel, setSel] = useAtom(selectionAtom);
  const [cat, setCat] = useState<CategoryId>("all");
  const [chain, setChain] = useState<TradeChain | null>(null);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const market = useQuery({
    queryKey: ["market", cat],
    enabled: cat !== "stocks",
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<MarketData> => {
      const r = await fetch(`/api/market?cat=${cat}`, { signal });
      if (!r.ok) throw new Error("Prices are busy — try again in a minute");
      return r.json();
    },
  });
  const stocksInfo = useStocksInfo(cat === "stocks");
  const searching = q.trim().length >= 2;
  const search = useTokenSearch(q, chain);

  const coins = useMemo(() => {
    const list = market.data?.coins ?? [];
    const f = q.trim().toUpperCase();
    return list.filter((c) => (!chain || c.chains[chain]) && (!f || c.symbol.includes(f) || c.name.toUpperCase().includes(f)));
  }, [market.data, chain, q]);
  const trending = useMemo(() => {
    const ids = market.data?.trending ?? [];
    return (market.data?.coins ?? []).filter((c) => ids.includes(c.id) && (!chain || c.chains[chain])).slice(0, 8);
  }, [market.data, chain]);
  const stocks = useMemo(() => {
    const f = q.trim().toUpperCase();
    return visibleStocks(stocksInfo.data?.hidden).filter((s) => (!chain || s.deployments.some((d) => d.chain === chain)) && (!f || s.symbol.toUpperCase().includes(f) || s.name.toUpperCase().includes(f) || s.ticker.includes(f)));
  }, [chain, q, stocksInfo.data?.hidden]);

  /** Best chain to buy on: the filter, else where you already hold the most, else Base, else anywhere. */
  const bestChain = (avail: TradeChain[]): TradeChain | null => {
    if (chain && avail.includes(chain)) return chain;
    const held = new Map<ChainKey, number>();
    for (const a of w.assets) if (!a.viewOnly && !a.spam) held.set(a.chain, (held.get(a.chain) ?? 0) + a.valueUsd);
    const evm = avail.filter((c): c is ChainKey => c !== "solana").sort((a, b) => (held.get(b) ?? 0) - (held.get(a) ?? 0));
    if (evm.length && (held.get(evm[0]) ?? 0) > 0) return evm[0];
    if (evm.includes("base")) return "base";
    return evm[0] ?? (avail.includes("solana") ? "solana" : null);
  };

  /** Keep what you already picked; otherwise preselect your biggest spendable coin (prefer the same chain) — you still choose the amount. */
  const sourceFor = (target: ChainKey | null, avoid?: string): Record<string, string> => {
    if (Object.keys(sel).length) return sel;
    const spend = w.assets.filter((a) => !a.viewOnly && !a.spam && a.valueUsd > 0.5 && (a.contractAddress ?? "0x0000000000000000000000000000000000000000").toLowerCase() !== avoid?.toLowerCase());
    const pick = spend.filter((a) => a.chain === target).sort((a, b) => b.valueUsd - a.valueUsd)[0] ?? [...spend].sort((a, b) => b.valueUsd - a.valueUsd)[0];
    return pick ? { [pick.id]: "" } : {};
  };

  const open = (prefill: SwapPrefill) => {
    setSel(prefill.amounts);
    setScreen({ name: "swap", prefill });
  };
  const openCoin = (c: MarketCoin) => {
    const at = bestChain(Object.keys(c.chains) as TradeChain[]);
    if (!at) return;
    const t = c.chains[at]!;
    if (at === "solana") return open({ amounts: sourceFor(null), toMint: { mint: t.address, symbol: c.symbol }, toSymbol: "USDC" });
    open({ amounts: sourceFor(at, t.address), toToken: { chain: at, address: t.address as `0x${string}`, symbol: c.symbol, decimals: t.decimals, logoURI: c.image ?? t.logoURI ?? null, priceUSD: c.price ?? undefined } });
  };
  const openHit = (h: TokenHit) => {
    if (h.chain === "solana") return open({ amounts: sourceFor(null), toMint: { mint: h.address, symbol: h.symbol }, toSymbol: "USDC" });
    open({ amounts: sourceFor(h.chain, h.address), toToken: { chain: h.chain, address: h.address as `0x${string}`, symbol: h.symbol, decimals: h.decimals, logoURI: h.logoURI, priceUSD: h.priceUSD ?? undefined, name: h.name, liquidityUsd: h.liquidityUsd, verified: h.verified, flags: h.flags } });
  };
  const openStock = (s: StockToken) => {
    const dep = s.deployments.find((d) => d.chain === chain) ?? s.deployments.find((d) => d.chain !== "solana") ?? s.deployments[0];
    const pick: StockPick = { symbol: s.symbol, chain: dep.chain, issuer: s.issuer, address: dep.address };
    open({ amounts: sourceFor(dep.chain === "solana" ? null : dep.chain), stock: pick });
  };

  const isAddr = isEvmAddress(q) || isSolanaMint(q);
  return (
    <div className="si-settle space-y-3">
      <div className="flex items-center gap-2">
        <button className="si-focus flex items-center gap-1 text-[11px] uppercase tracking-wider text-[var(--si-muted)] hover:text-[var(--si-text)]" onClick={() => setScreen({ name: "home" })}>
          <ArrowLeft className="size-3.5" aria-hidden /> Wallet
        </button>
        <h2 className="si-display si-metal ml-auto text-lg font-bold tracking-[0.2em]">TRADE</h2>
      </div>
      <label className="flex items-center gap-2 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line-strong)] bg-[rgba(4,10,24,.55)] px-3 py-2.5 focus-within:shadow-[0_0_18px_-6px_rgba(127,220,255,.6)]">
        <Search className="size-4 text-[var(--si-accent)]" aria-hidden />
        <input value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search any coin, stock or contract address" aria-label="Search coins" type="search" inputMode="search" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" enterKeyHint="search"
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--si-text)] outline-none placeholder:text-[var(--si-dim)]" />
        {search.isFetching && <Spinner />}
      </label>

      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label="Categories">
        {CATEGORIES.map((c) => (
          <button key={c.id} role="tab" aria-selected={cat === c.id} onClick={() => { setCat(c.id); setShown(PAGE); }}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider ${cat === c.id ? "si-holo border-[var(--si-line-strong)] text-[var(--si-text)] shadow-[0_0_14px_-4px_rgba(127,220,255,.6)]" : "border-[var(--si-line)] text-[var(--si-muted)]"}`}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1" role="radiogroup" aria-label="Chain">
        <ChainChip on={!chain} onClick={() => setChain(null)} label="All chains" />
        {[...SWAP_CHAINS.map((c) => c.key as TradeChain), "solana" as const].map((k) => (
          <ChainChip key={k} on={chain === k} onClick={() => { setChain(k); setShown(PAGE); }} label={chainMeta(k).name} icon={chainMeta(k).icon} color={chainMeta(k).color} />
        ))}
      </div>

      {searching && (
        <Panel title={isAddr ? "Contract lookup" : "Every token matching your search"}>
          {search.isLoading ? <ListSkeleton /> : (search.data ?? []).length ? (
            <ul className="divide-y divide-[var(--si-line)]">
              {(search.data ?? []).slice(0, 20).map((h) => (
                <Row key={`${h.chain}:${h.address}`} onClick={() => openHit(h)} logo={<TokenLogo src={h.logoURI} symbol={h.symbol} chain={h.chain === "solana" ? undefined : h.chain} address={h.address} logoChain={h.chain} size={30} />}
                  title={h.symbol} sub={`${h.name} · ${chainMeta(h.chain).name} · ${shortAddr(h.address, 4)}${hitNote(h) ? ` · ${hitNote(h)!.text}` : ""}`} price={h.priceUSD} change={null} />
              ))}
            </ul>
          ) : <Empty title="Nothing found" body={isAddr ? "That address isn't a token we can trade on the chains we support." : "Try another name, or paste the contract address."} />}
        </Panel>
      )}

      {cat === "stocks" ? (
        <Panel title={`Tokenized stocks & ETFs (${stocks.length})`}>
          {allStocksRestricted(stocksInfo.data?.country)
            ? <>
                <Notice tone="warn">Stock tokens can&apos;t be bought from your region ({stocksInfo.data?.country}). Both issuers we list (xStocks and Ondo) exclude US and Canadian persons, so buying is turned off. Prices are shown for reference only.</Notice>
                <CoinbaseStocksLink country={stocksInfo.data?.country} />
              </>
            : <Notice tone="info">Stock tokens track a share price; they aren&apos;t shares. Not available in some countries (including the US) — the swap screen checks before you buy.</Notice>}
          <ul className="divide-y divide-[var(--si-line)]">
            {stocks.map((s) => {
              const dep = s.deployments.find((d) => d.chain === chain) ?? s.deployments[0];
              const k = dep.chain === "solana" ? `solana:${dep.address}` : `${dep.chain}:${dep.address.toLowerCase()}`;
              return (
                <Row key={s.symbol} onClick={() => openStock(s)} logo={<TokenLogo src={null} symbol={s.ticker} address={dep.address} logoChain={dep.chain} size={30} />}
                  title={s.symbol} sub={`${s.name} · ${s.deployments.map((d) => chainMeta(d.chain).name).join(", ")}`} price={stocksInfo.data?.prices[k] ?? null} change={null} />
              );
            })}
          </ul>
        </Panel>
      ) : (
        <>
          {cat === "all" && !searching && trending.length > 0 && (
            <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1" aria-label="Trending">
              <span className="si-tele flex shrink-0 items-center gap-1 text-[var(--si-amber)]"><Flame className="size-3.5" aria-hidden />Trending</span>
              {trending.map((c) => (
                <button key={c.id} onClick={() => openCoin(c)} className="si-panel si-lift flex shrink-0 items-center gap-1.5 px-2 py-1.5 text-[11px] font-bold">
                  <TokenLogo src={c.image} symbol={c.symbol} size={18} />{c.symbol}<Change v={c.change24h} />
                </button>
              ))}
            </div>
          )}
          {!(searching && coins.length === 0) && <Panel title={`${CATEGORIES.find((c) => c.id === cat)?.label}${chain ? ` on ${chainMeta(chain).name}` : ""} · ${coins.length} coins`}>
            {market.isLoading ? <ListSkeleton /> : market.isError ? (
              <Empty title="Prices are busy" body="The free price feed is rate-limited. Try again in a minute." action={<Btn size="sm" variant="outline" onClick={() => market.refetch()}>Retry</Btn>} />
            ) : coins.length ? (
              <ul className="divide-y divide-[var(--si-line)]">
                {coins.slice(0, shown).map((c) => (
                  <Row key={c.id} onClick={() => openCoin(c)} rank={c.rank} logo={<TokenLogo src={c.image} symbol={c.symbol} size={30} />}
                    title={c.symbol} sub={`${c.name} · ${Object.keys(c.chains).length} chain${Object.keys(c.chains).length === 1 ? "" : "s"}`} price={c.price} change={c.change24h} />
                ))}
              </ul>
            ) : <Empty title="No coins here" body={chain ? `Nothing in this category trades on ${chainMeta(chain).name} yet. Try “All chains” or search.` : "Try another category or search."} />}
            {coins.length > shown && <div className="p-2"><Btn size="sm" variant="ghost" className="w-full" onClick={() => setShown((n) => n + PAGE)}>Show more</Btn></div>}
          </Panel>}
          {market.data?.source === "lifi" && <p className="px-1 text-[10px] text-[var(--si-dim)]">24h change is unavailable right now (free price feed busy) — showing live prices from LI.FI.</p>}
        </>
      )}
      <p className="px-1 text-[10px] text-[var(--si-dim)]">Tap a coin to open Swap with it ready. You pick the amount and review every fee before your wallet asks you to confirm. Prices: CoinGecko, LI.FI, Jupiter.</p>
    </div>
  );
}

function ChainChip({ on, onClick, label, icon, color }: { on: boolean; onClick: () => void; label: string; icon?: string; color?: string }) {
  return (
    <button role="radio" aria-checked={on} onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-[10px] font-semibold ${on ? "border-[var(--si-line-strong)] bg-white/5 text-[var(--si-text)]" : "border-[var(--si-line)] text-[var(--si-muted)]"}`}
      style={on && color ? { boxShadow: `0 0 12px -4px ${color}` } : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- chain icons */}
      {icon ? <img src={icon} alt="" width={16} height={16} loading="lazy" className="size-4 rounded-[5px] object-contain bg-[rgba(6,14,36,.85)] ring-1 ring-[rgba(150,195,255,.35)]" /> : <span className="size-4 rounded-full bg-[conic-gradient(#7fdcff,#9945FF,#14F195,#7fdcff)]" aria-hidden />}
      {label}
    </button>
  );
}

function Change({ v }: { v: number | null }) {
  if (v == null) return null;
  return <span className={`si-num text-[10px] ${v >= 0 ? "text-[var(--si-ok)]" : "text-[var(--si-red)]"}`}>{v >= 0 ? "+" : ""}{v.toFixed(1)}%</span>;
}

function Row({ onClick, logo, title, sub, price, change, rank }: { onClick: () => void; logo: React.ReactNode; title: string; sub: string; price: number | null; change: number | null; rank?: number | null }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-white/5 active:bg-white/10">
        {rank != null && <span className="si-num w-5 text-right text-[10px] text-[var(--si-dim)]">{rank}</span>}
        {logo}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold tracking-wide">{title}</span>
          <span className="block truncate text-[10px] text-[var(--si-dim)]">{sub}</span>
        </span>
        <span className="flex flex-col items-end">
          <span className="si-num text-xs font-semibold">{price != null && price > 0 ? fmtUsd(price) : "—"}</span>
          <Change v={change} />
        </span>
      </button>
    </li>
  );
}

function ListSkeleton() {
  return <div className="space-y-2 p-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
}
