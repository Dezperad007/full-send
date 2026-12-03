"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChainBadge, Notice } from "@/features/app/components/ui";
import { fmtUsd } from "@/features/app/lib/format";
import { geoRestricted, isUsViewer, SESSION_LABEL, visibleStocks, STOCK_ISSUERS, COINBASE_STOCKS_URL, type MarketSession, type StockChain, type StockIssuerId, type StockToken } from "@/features/app/lib/stocks";

export type StockPick = { symbol: string; chain: StockChain; issuer: StockIssuerId; address: string };
export type StocksInfo = { country: string | null; session: MarketSession; prices: Record<string, number>; hidden?: string[] };

export function useStocksInfo(enabled: boolean) {
  return useQuery({
    queryKey: ["stocks-info"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<StocksInfo> => {
      const r = await fetch("/api/stocks");
      if (!r.ok) throw new Error("Prices unavailable");
      return r.json();
    },
  });
}

function priceOf(info: StocksInfo | undefined, chain: StockChain, address: string): number | null {
  const k = chain === "solana" ? `solana:${address}` : `${chain}:${address.toLowerCase()}`;
  return info?.prices[k] ?? null;
}

function SolBadge() {
  return (
    <span className="si-holo inline-flex items-center gap-1 rounded-full border border-[#9945FF66] px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-[var(--si-text)] shadow-[0_0_10px_-2px_#9945FF55]">
      <span className="size-1.5 rounded-full bg-[#14F195] shadow-[0_0_6px_#14F195]" aria-hidden />SOL
    </span>
  );
}

export function StockChainBadge({ chain }: { chain: StockChain }) {
  return chain === "solana" ? <SolBadge /> : <ChainBadge chain={chain} />;
}

/** Stocks filter: ticker, issuer, per-chain badges (tap a chain to pick that deployment) and live price. */
export function StockPicker({ value, onPick, info }: { value: StockPick | null; onPick: (p: StockPick) => void; info: StocksInfo | undefined }) {
  const [q, setQ] = useState("");
  const [issuer, setIssuer] = useState<"all" | StockIssuerId>("all");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return visibleStocks(info?.hidden).filter((t) => (issuer === "all" || t.issuer === issuer) && (!s || t.ticker.toLowerCase().includes(s) || t.name.toLowerCase().includes(s) || t.symbol.toLowerCase().includes(s)));
  }, [q, issuer, info?.hidden]);

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input aria-label="Search stocks" className="si-input h-9 min-w-0 flex-1 px-3 text-xs" placeholder="Search AAPL, Tesla, SPY…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Issuer" className="si-input h-9 w-32 px-2 text-xs" value={issuer} onChange={(e) => setIssuer(e.target.value as typeof issuer)}>
          <option value="all">All issuers</option>
          <option value="xstocks">xStocks</option>
          <option value="ondo">Ondo</option>
        </select>
      </div>
      <ul className="max-h-72 divide-y divide-[var(--si-line)] overflow-y-auto border border-[var(--si-line)]" aria-label="Tokenized stocks">
        {list.map((t) => <StockRow key={t.symbol} t={t} value={value} onPick={onPick} info={info} />)}
        {list.length === 0 && <li className="p-3 text-xs text-[var(--si-dim)]">No stock tokens match. Try a ticker like AAPL or TSLA, or pick “All issuers”.</li>}
      </ul>
      <p className="text-[10px] text-[var(--si-dim)]">Only tokens with an issuer-verified address and a live route are listed · {visibleStocks(info?.hidden).length} tokens · route-checked nightly.</p>
    </div>
  );
}

function StockRow({ t, value, onPick, info }: { t: StockToken; value: StockPick | null; onPick: (p: StockPick) => void; info: StocksInfo | undefined }) {
  const sel = value?.symbol === t.symbol;
  const price = t.deployments.map((d) => priceOf(info, d.chain, d.address)).find((p) => p != null) ?? null;
  return (
    <li className={`flex items-center gap-2 px-3 py-2 ${sel ? "si-holo shadow-[inset_2px_0_0_var(--si-accent)]" : ""}`}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs font-bold">
          {t.symbol}
          <span className="rounded-sm border border-[var(--si-line)] px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--si-muted)]">{STOCK_ISSUERS[t.issuer].name}</span>
          {t.kind === "etf" && <span className="text-[10px] uppercase text-[var(--si-dim)]">ETF</span>}
        </p>
        <p className="truncate text-[11px] text-[var(--si-dim)]">{t.name}</p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <span className="si-num text-xs">{price != null ? fmtUsd(price) : "—"}</span>
        <div className="flex gap-1" role="group" aria-label={`${t.symbol} chains`}>
          {t.deployments.map((d) => {
            const on = sel && value?.chain === d.chain;
            return (
              <button key={d.chain} aria-pressed={on} aria-label={`${t.symbol} on ${d.chain}`} onClick={() => onPick({ symbol: t.symbol, chain: d.chain, issuer: t.issuer, address: d.address })}
                className={`rounded-full transition ${on ? "ring-1 ring-[var(--si-accent)] shadow-[0_0_12px_-2px_var(--si-accent)]" : "opacity-70 hover:opacity-100"}`}>
                <StockChainBadge chain={d.chain} />
              </button>
            );
          })}
        </div>
      </div>
    </li>
  );
}

/** Compact, in-flow link-out for US viewers only. Renders nothing otherwise — never overlapping or floating. */
export function CoinbaseStocksLink({ country }: { country: string | null | undefined }) {
  if (!isUsViewer(country)) return null;
  return (
    <p className="px-3 py-1 text-[10px] leading-snug text-[var(--si-dim)]">
      <a href={COINBASE_STOCKS_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--si-accent)] underline underline-offset-2">Trade stocks on Coinbase</a>
      <span> · Opens an external site. Full Send isn&apos;t affiliated.</span>
    </p>
  );
}

/** Issuer, eligibility (geo warning — detect and warn, never bypass), market hours, liquidity. Returns the blocking reason, if any. */
export function stockBlockReason(pick: StockPick | null, info: StocksInfo | undefined, attested: boolean): string | null {
  if (!pick) return "Pick a stock token";
  if (geoRestricted(pick.issuer, info?.country)) return `${STOCK_ISSUERS[pick.issuer].name} is not available in your region (${info?.country}).`;
  if (!attested) return "Confirm you are eligible to hold this token";
  return null;
}

export function StockNotices({ pick, info, attested, onAttest }: { pick: StockPick; info: StocksInfo | undefined; attested: boolean; onAttest: (v: boolean) => void }) {
  const iss = STOCK_ISSUERS[pick.issuer];
  const restricted = geoRestricted(pick.issuer, info?.country);
  const session = info?.session;
  return (
    <div className="space-y-2">
      <Notice tone="info">
        <b>{pick.symbol}</b> is issued by <a className="underline" href={iss.url} target="_blank" rel="noreferrer">{iss.name}</a> — {iss.legal}. It tracks the stock price but isn&apos;t the share itself: no voting rights, and you rely on the issuer holding the real shares.{" "}
        <a className="underline" href={`${pick.chain === "solana" ? "https://solscan.io/token/" : pick.chain === "bsc" ? "https://bscscan.com/token/" : "https://etherscan.io/token/"}${pick.address}`} target="_blank" rel="noreferrer">Check it&apos;s the real token</a>
      </Notice>
      {restricted ? (
        <>
          <Notice tone="error">Your connection appears to be from <b>{info?.country}</b>. {iss.restrictionText} Buying is disabled — we won&apos;t help you get around this.</Notice>
          <CoinbaseStocksLink country={info?.country} />
        </>
      ) : (
        <Notice tone="warn">{iss.restrictionText} Using a VPN to get around this breaks the issuer&apos;s terms.</Notice>
      )}
      <Notice tone={session === "regular" ? "ok" : "warn"}>
        {session ? SESSION_LABEL[session] : "Market status loading"} · {iss.hours}
        {session && session !== "regular" ? " Expect wider spreads and higher price impact right now." : ""}
      </Notice>
      <p className="text-[10px] text-[var(--si-dim)]">Fewer people trade these than regular stocks, so prices can be worse. We check every quote: if you&apos;d lose more than 2% we ask you first, and above 10% we won&apos;t do the trade.</p>
      {!restricted && (
        <label className="flex items-start gap-2 text-[11px]">
          <input type="checkbox" checked={attested} onChange={(e) => onAttest(e.target.checked)} className="mt-0.5" />
          <span>I am not a US person, I am not in a restricted country, and I meet {iss.name}&apos;s eligibility terms.</span>
        </label>
      )}
    </div>
  );
}
