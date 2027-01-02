"use client";
import { isScam, tokenRisks } from "@/features/app/lib/risk";

import { maxSendable } from "@/features/app/lib/amounts";
import { useMemo, useState } from "react";
import { buildRadarSlices, matchesFilter } from "@/features/app/lib/radar";
import { useAtom } from "jotai";
import { Check, ChevronDown, Eye, Info, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { ALL_CHAINS, CHAINS, ZORA_BLUE } from "@/features/app/lib/chains";
import { BALANCE_CHAINS, chainLimitLabel } from "@/features/app/lib/chain-caps";
import { fmtAmount, fmtUsd } from "@/features/app/lib/format";
import { chainFilterAtom, hideDustAtom, includeLinkedAtom, selectionAtom, showSpamAtom } from "@/features/app/state/atoms";
import { Btn, ChainBadge, CountUp, Empty, Notice, Panel, Skeleton, TokenLogo } from "@/features/app/components/ui";
import { FundWalletButton } from "@/features/app/components/fund-wallet";
import { OrbitMap, TelemetryStrip } from "@/features/app/components/hud";
import { haptic } from "@/features/app/lib/haptics";
import type { SolHolding, WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import type { TokenAsset } from "@/features/app/lib/types";
import { HScroll } from "@/features/app/components/h-scroll";

const DUST_USD = 1;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** "Small" = has a price and is worth under $1. Unpriced coins are never hidden as dust. */
export const isDust = (a: TokenAsset) => !a.unpriced && a.valueUsd < DUST_USD;

/** Small "i" with a plain-language explanation (tap or hover). */
export function Hint({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex align-middle" tabIndex={0} aria-label={text} role="note">
      <Info className="size-3 text-[var(--si-dim)] group-hover:text-[var(--si-accent)] group-focus:text-[var(--si-accent)]" strokeWidth={2} />
      <span className="pointer-events-none absolute left-1/2 top-5 z-40 hidden w-56 -translate-x-1/2 rounded-lg border-[length:var(--si-hair)] border-solid border-[var(--si-line-strong)] bg-[rgba(4,10,24,.96)] p-2.5 text-left text-[11px] normal-case leading-relaxed tracking-normal text-[var(--si-text)] shadow-xl group-hover:block group-focus:block">{text}</span>
    </span>
  );
}

export function PortfolioSummary({ w }: { w: WalletAssets }) {
  const [filter, setFilter] = useAtom(chainFilterAtom);
  const active = ALL_CHAINS.filter((c) => w.byChain[c.key].valueUsd > 0.01).sort((a, b) => w.byChain[b.key].valueUsd - w.byChain[a.key].valueUsd);
  const failed = BALANCE_CHAINS.filter((c) => w.byChain[c.key].error);
  const slices = useMemo(() => buildRadarSlices(w.byChain, w.assets), [w.byChain, w.assets]);
  const [includeLinked, setIncludeLinked] = useAtom(includeLinkedAtom);
  const coins = w.assets.filter((a) => !a.spam).length + w.solana.length;
  const walletCount = w.addresses.length + w.solanaAddresses.length;
  const linked = walletCount > 1;
  return (
    <Panel
      title={<span className="flex items-center gap-2">Total balance <span className="si-live" aria-hidden /> <span className="si-tele normal-case tracking-[.14em]">{w.isFetching ? "UPDATING" : "LIVE"}</span></span>}
      action={<Btn size="sm" variant="ghost" className="min-h-10 min-w-10" onClick={w.refetch} loading={w.isFetching} aria-label="Refresh balances">{!w.isFetching && <RefreshCw className="size-3.5" strokeWidth={1.75} />}</Btn>}
    >
      <div className="space-y-4 p-4">
        <div>
          {w.isLoading ? (
            <Skeleton className="h-11 w-48" />
          ) : (
            <p className="si-num si-display si-metal si-balance text-[40px] font-black leading-none tracking-[0.02em]" aria-live="polite" aria-label={fmtUsd(w.totalUsd)}>
              <CountUp value={w.totalUsd} format={(n) => fmtUsd(n)} />
            </p>
          )}
          <p className="si-tele mt-2">
            {w.isDemo ? "Demo wallet · sample data, nothing can be sent" : w.isWatch ? "View only · nothing can be sent" : w.isLoading ? `Checking ${BALANCE_CHAINS.length} chains…` : `${coins} coins · ${BALANCE_CHAINS.length - failed.length} chains checked`}
            {w.isLoading && <span className="si-caret ml-1" />}
          </p>
          {linked && !w.isLoading && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--si-muted)]">
              {w.isWatch ? <>Across {walletCount} wallets</> : <>Spendable here <b className="si-num text-[var(--si-text)]">{fmtUsd(w.spendableUsd)}</b> · in your other wallets <b className="si-num text-[var(--si-text)]">{fmtUsd(Math.max(0, w.totalUsd - w.spendableUsd))}</b></>}
              <Hint text="Your Farcaster account has more than one wallet. We show coins in all of them. Coins in a wallet you aren't signed in with are view-only here — move them from that wallet's app." />
            </p>
          )}
        </div>
        {active.length > 0 && (
          <>
            <OrbitMap slices={slices} total={w.totalUsd} active={filter} onPick={setFilter} />
            <div className="si-alloc si-alloc-bar flex h-2 gap-[2px] overflow-hidden rounded-full p-[2px]" aria-hidden>
              {slices.map((s, i) => (
                <span key={s.id} className="rounded-full" style={{ width: `${(s.usd / Math.max(w.totalUsd, 1)) * 100}%`, background: `linear-gradient(180deg, color-mix(in srgb, ${s.color} 70%, white), ${s.color})`, animationDelay: `${i * 60}ms` }} />
              ))}
            </div>
          </>
        )}
        <HScroll className="gap-1.5 pb-0.5 max-[339px]:flex-wrap max-[339px]:overflow-x-visible" role="tablist" aria-label="Filter by chain">
          <ChainChip active={filter === "all"} onClick={() => setFilter("all")} label="All" value={w.totalUsd} />
          {slices.map((s) => (
            <ChainChip key={s.id} color={s.color} active={filter === (s.chain ?? s.id)} onClick={() => setFilter(s.chain ?? "zora-coins")} label={s.short} value={s.usd} />
          ))}
        </HScroll>
        {active.length > 0 && (
          <div className="border-t-[length:var(--si-hair)] border-solid border-[var(--si-line)] pt-3">
            <TelemetryStrip chains={active.slice(0, 4).map((c) => c.key)} />
          </div>
        )}
        {!w.isDemo && (w.addresses.length > 0 || w.fid) && (
          <WalletsRow w={w} includeLinked={includeLinked} onToggle={() => setIncludeLinked(!includeLinked)} />
        )}
        {failed.length > 0 && !w.isLoading && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--si-amber)]/30 bg-[var(--si-amber)]/5 px-2 py-1.5 text-[11px] text-[var(--si-amber)]" role="status">
            <span>Some chains didn&apos;t load ({failed.map((c) => c.name).join(", ")}) — your total may be missing coins there.</span>
            <Btn size="sm" variant="ghost" onClick={w.refetch} loading={w.isFetching}>Retry</Btn>
          </div>
        )}
      </div>
    </Panel>
  );
}

function WalletsRow({ w, includeLinked, onToggle }: { w: WalletAssets; includeLinked: boolean; onToggle: () => void }) {
  const signer = w.account?.toLowerCase();
  return (
    <div className="border-t-[length:var(--si-hair)] border-solid border-[var(--si-line)] pt-3">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="si-tele flex items-center gap-1.5">Wallets shown <Hint text="We look up every wallet verified on your Farcaster account (Ethereum + Solana) and add them up, so nothing is missed." /></span>
        {(w.fid || w.addresses.length > 1) && !w.isWatch && (
          <label className="si-tele flex cursor-pointer items-center gap-1.5 text-[var(--si-muted)]">
            <input type="checkbox" checked={includeLinked} onChange={onToggle} className="size-3.5 accent-[var(--si-accent)]" />
            Include linked
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {w.addresses.map((a) => (
          <span key={a} title={a} className="si-num rounded-full border-[length:var(--si-hair)] border-solid border-[var(--si-line)] px-2 py-0.5 text-[10px] text-[var(--si-muted)]">
            {a.toLowerCase() === signer ? "● Connected " : "Linked "}{short(a)}
          </span>
        ))}
        {w.solanaAddresses.map((a) => (
          <span key={a} title={a} className="si-num rounded-full border-[length:var(--si-hair)] border-solid border-[#14F19566] px-2 py-0.5 text-[10px] text-[var(--si-muted)]">Solana {short(a)}</span>
        ))}
      </div>
    </div>
  );
}

function ChainChip({ color, label, value, active, onClick }: { color?: string; label: string; value: number; active: boolean; onClick: () => void }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={() => { haptic("select"); onClick(); }}
      className={cn(
        "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border-[length:var(--si-hair)] border-solid px-3 text-[10px] font-semibold uppercase tracking-wider transition",
        active ? "si-holo border-[var(--si-line-strong)] text-[var(--si-text)] shadow-[0_0_14px_-4px_rgba(127,220,255,.6)]" : "border-[var(--si-line)] text-[var(--si-muted)] hover:text-[var(--si-text)]",
      )}
    >
      {color && (color === ZORA_BLUE ? <span className="si-zora-orb size-2 rounded-full" aria-hidden /> : <span className="size-2 rounded-full" style={{ background: color }} />)}
      {label}
      <span className="si-num font-normal text-[var(--si-dim)]">{fmtUsd(value, { compact: true })}</span>
    </button>
  );
}

/** Verified / Unverified / Warning badge (spam and look-alikes are always "warning"). */
export function TrustBadge({ a }: { a: TokenAsset }) {
  const risky = a.spam || isScam(a);
  const trust = risky ? "warning" : (a.trust ?? (a.isNative ? "verified" : "unverified"));
  const note = risky ? (a.trustNote ?? tokenRisks(a)[0]?.message ?? "Looks like an airdropped spam token. Don't visit links in its name.") : a.trustNote;
  const cls = trust === "verified" ? "bg-[#3ddc97]/12 text-[#7ff0bf]" : trust === "warning" ? "bg-[var(--si-red)]/15 text-[var(--si-red)]" : "bg-[#f5c451]/10 text-[#f5d27a]";
  const label = trust === "verified" ? "Verified" : trust === "warning" ? (a.spam ? "Spam" : "Warning") : "Unverified";
  return (
    <span title={note} aria-label={`${label}${note ? `: ${note}` : ""}`} className={cn("inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1 text-[10px] font-bold uppercase", cls)}>
      {trust === "verified" ? "✓" : trust === "warning" ? "!" : "?"} {label}
    </span>
  );
}

export function AssetList({ w }: { w: WalletAssets }) {
  const [filter] = useAtom(chainFilterAtom);
  const [hideDust, setHideDust] = useAtom(hideDustAtom);
  const [showSpam, setShowSpam] = useAtom(showSpamAtom);
  const [sel, setSel] = useAtom(selectionAtom);
  const [all, setAll] = useState(false);
  const LIMIT = 8;
  const zoraSplit = useMemo(() => buildRadarSlices(w.byChain, w.assets).some((s) => s.id === "zora-coins"), [w.byChain, w.assets]);
  const onChain = w.assets.filter((a) => matchesFilter(a, filter, zoraSplit));
  const shown = onChain.filter((a) => (showSpam || !a.spam) && (!hideDust || !isDust(a)));
  const dustCount = onChain.filter((a) => isDust(a) && (showSpam || !a.spam)).length;
  const spamCount = onChain.filter((a) => a.spam).length;
  const sol = filter === "all" ? w.solana : [];

  const toggle = (id: string, balance: string) => {
    haptic("select");
    setSel((s) => {
      const n = { ...s };
      if (id in n) delete n[id];
      else n[id] = balance;
      return n;
    });
  };

  return (
    <Panel
      title={`Your coins${filter !== "all" ? ` · ${filter === "zora-coins" ? "Zora coins" : CHAINS[filter].name}` : ""}`}
      action={
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
          {w.account && !w.isDemo && !w.isWatch && <FundWalletButton size="sm" variant="outline" className="shrink-0 whitespace-nowrap" />}
          <label className={cn("si-tele flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5", hideDust ? "bg-[var(--si-accent)]/12 text-[var(--si-text)]" : "text-[var(--si-muted)]")} title="Hide coins worth less than $1 (off by default — every coin is shown)">
            <input type="checkbox" checked={hideDust} onChange={(e) => setHideDust(e.target.checked)} className="size-3.5 accent-[var(--si-accent)]" />
            Hide &lt;$1{dustCount ? ` (${dustCount})` : ""}
          </label>
          {spamCount > 0 && (
            <label className="si-tele flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-[var(--si-muted)]" title="Tokens that look like airdropped spam or scams. Hidden by default — never touch links in their names.">
              <input type="checkbox" checked={showSpam} onChange={(e) => setShowSpam(e.target.checked)} className="size-3.5 accent-[var(--si-accent)]" />
              Spam ({spamCount})
            </label>
          )}
        </div>
      }
    >
      {!w.isLoading && w.assets.length > 0 && (
        <p className="si-tele border-b-[length:var(--si-hair)] border-solid border-[var(--si-line)] px-4 py-1.5 text-[10px] text-[var(--si-dim)]" aria-live="polite">
          {shown.length + sol.length} coin{shown.length + sol.length === 1 ? "" : "s"} shown
          {hideDust && dustCount ? ` · ${dustCount} under $1 hidden` : ""}
          {!showSpam && spamCount ? ` · ${spamCount} spam hidden` : ""}
          {w.zoraLoading ? " · loading more Zora coins…" : ""}
        </p>
      )}
      {!w.isLoading && w.account && !w.isDemo && !w.isWatch && w.assets.length > 0 && (
        <p className="border-b-[length:var(--si-hair)] border-solid border-[var(--si-line)] px-4 py-2 text-[11px] text-[var(--si-muted)]">Tap coins to select them, then choose <b className="text-[var(--si-text)]">Send</b> or <b className="text-[var(--si-text)]">Swap</b> at the bottom.</p>
      )}
      {w.isLoading ? (
        <ul className="space-y-px p-2" aria-label="Loading assets">
          {Array.from({ length: 5 }).map((_, i) => (
            <li key={i} className="flex items-center gap-3 p-2">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="h-4 flex-1" />
            </li>
          ))}
        </ul>
      ) : w.addresses.length === 0 ? null : shown.length === 0 && sol.length === 0 ? (
        <Empty art="coins"
          title={hideDust && dustCount ? "Only small balances here" : "No coins found yet"}
          body={hideDust && dustCount ? `${dustCount} coin${dustCount === 1 ? " is" : "s are"} worth under $1 — untick “Hide <$1” to see ${dustCount === 1 ? "it" : "them"}.` : `We checked ${BALANCE_CHAINS.length} chains${w.addresses.length > 1 ? ` across ${w.addresses.length} wallets` : ""}. Just received something? Tap refresh in a minute.`}
          action={w.account && !w.isDemo && !w.isWatch && !(hideDust && dustCount) ? <FundWalletButton size="lg" className="mt-2" /> : undefined}
        />
      ) : (
        <>
        <ul className="si-stagger px-2 py-1.5">
          {(all ? shown : shown.slice(0, LIMIT)).map((a, idx) => {
            const on = a.id in sel;
            const locked = Boolean(a.viewOnly);
            return (
              <li key={a.id} style={{ ["--i" as string]: Math.min(idx, 12) }}>
                <button
                  onClick={() => !locked && toggle(a.id, maxSendable(a))}
                  aria-pressed={locked ? undefined : on}
                  aria-disabled={locked || undefined}
                  title={locked ? `In your linked wallet ${a.owner ? short(a.owner) : ""} — view only here. Open that wallet to move it.` : undefined}
                  data-sfx={on ? "deselect" : "select"}
                  className={cn("si-reticle flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-200", !on && "hover:bg-white/[.035]")}
                >
                  {locked ? (
                    <Eye className="size-4 shrink-0 text-[var(--si-dim)]" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-[5px] border-[length:var(--si-hair)] border-solid transition-all duration-200", on ? "border-[var(--si-accent)] bg-[var(--si-accent)] text-[#04112a] shadow-[0_0_10px_rgba(127,220,255,.6)]" : "border-[var(--si-dim)]")} aria-hidden>
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  )}
                  <TokenLogo src={a.logoUrl} symbol={a.symbol} chain={a.chain} address={a.contractAddress} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold tracking-wide">{a.symbol}</span>
                      <ChainBadge chain={a.chain} />
                    </span>
                    <span className="si-num block truncate text-[11px] text-[var(--si-dim)]">
                      {fmtAmount(a.balanceNum)} {a.symbol}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1">
                      <TrustBadge a={a} />
                      {a.zora && <span title={a.zora === "creator" ? "Zora creator coin" : "Zora content coin (a post)"} className="whitespace-nowrap rounded bg-[#4178F1]/15 px-1 text-[10px] font-semibold uppercase text-[#a9c4ff]">Zora {a.zora}</span>}
                      {a.unpriced && !a.spam && <span title="No market price found. The balance is real; its value isn't counted in your total." className="rounded bg-white/5 px-1 text-[10px] font-semibold uppercase text-[var(--si-dim)]">No price</span>}
                      {!locked && chainLimitLabel(a.chain) && <span title={`Swaps and bridges aren't available on ${CHAINS[a.chain].name} yet${chainLimitLabel(a.chain) === "Send only" ? ` — you can still send it on ${CHAINS[a.chain].name}` : ""}.`} className="whitespace-nowrap rounded bg-white/5 px-1 text-[10px] font-semibold uppercase text-[var(--si-muted)]">{chainLimitLabel(a.chain)}</span>}
                      {locked && <span className="rounded bg-white/5 px-1 text-[10px] font-semibold uppercase text-[var(--si-muted)]">{w.isWatch ? "View only" : `Linked ${a.owner ? a.owner.slice(2, 6) : ""}`}</span>}
                    </span>
                  </span>
                  <span className="si-num text-right text-sm font-medium">{a.priceUsd ? fmtUsd(a.valueUsd) : <span className="text-[var(--si-dim)]">—</span>}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {sol.length > 0 && (
          <ul className="border-t-[length:var(--si-hair)] border-solid border-[var(--si-line)] px-2 py-1.5" aria-label="Solana coins">
            {sol.map((a) => <SolRow key={`${a.owner}:${a.mint ?? "sol"}`} a={a} />)}
          </ul>
        )}
        {shown.length > LIMIT && (
          <button onClick={() => { haptic("light"); setAll((v) => !v); }} className="si-tele flex w-full items-center justify-center gap-1.5 border-t-[length:var(--si-hair)] border-solid border-[var(--si-line)] py-3 text-[var(--si-accent)] hover:text-[var(--si-text)]">
            {all ? "Collapse" : `Show all ${shown.length}`} <ChevronDown className={cn("size-3.5 transition-transform duration-300", all && "rotate-180")} />
          </button>
        )}
        </>
      )}
    </Panel>
  );
}

function SolRow({ a }: { a: SolHolding }) {
  return (
    <li className="flex items-center gap-3 rounded-xl px-2.5 py-2.5" title={`In your Solana wallet ${short(a.owner)} — use the Solana panel to send.`}>
      <Eye className="size-4 shrink-0 text-[var(--si-dim)]" strokeWidth={1.75} aria-hidden />
      <TokenLogo src={a.logo ?? null} symbol={a.symbol} address={a.mint ?? undefined} logoChain="solana" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold tracking-wide">{a.symbol}</span>
          <span className="rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider" style={{ borderColor: "#14F19566" }}>Solana</span>
          {!a.priceUsd && <span className="rounded bg-white/5 px-1 text-[10px] font-semibold uppercase text-[var(--si-dim)]">No price</span>}
        </span>
        <span className="si-num block truncate text-[11px] text-[var(--si-dim)]">{fmtAmount(a.balanceNum)} {a.symbol}</span>
      </span>
      <span className="si-num text-right text-sm font-medium">{a.priceUsd ? fmtUsd(a.valueUsd) : <span className="text-[var(--si-dim)]">—</span>}</span>
    </li>
  );
}

export function ScanErrors({ w }: { w: WalletAssets }) {
  const all = Object.values(w.byChain).every((c) => c.error);
  if (w.isLoading) return null;
  if (all) return <Notice tone="error">We couldn&apos;t reach any chain just now. Check your internet connection, then tap the refresh button.</Notice>;
  return w.problems.length ? <Notice tone="warn">{w.problems[0]}</Notice> : null;
}
