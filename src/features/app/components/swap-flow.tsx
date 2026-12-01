"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useConfig } from "wagmi";
import { readContract } from "wagmi/actions";
import { erc20Abi } from "viem";
import { PERMIT2 } from "@/features/app/lib/permit2";
import { supportsAtomicBatch } from "@/features/app/lib/executor";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import { useMutation } from "@tanstack/react-query";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { canSwapFrom } from "@/features/app/lib/chain-caps";
import { fmtAmount, fmtUsd, shortAddr, toBaseUnits, errFix } from "@/features/app/lib/format";
import { createTargetResolver, planSwap, SWAP_FEE_BPS, type AllowanceReader, type Plan } from "@/features/app/lib/plan";
import { permit2ModeAtom, screenAtom, selectionAtom, smartWalletAtom, type SwapPrefill } from "@/features/app/state/atoms";
import { useRunBatch, useSignaturePlan } from "@/features/app/hooks/use-run-batch";
import type { WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import { Btn, ChainBadge, Empty, Hint, Notice, Panel, Segmented, Steps, TokenLogo } from "@/features/app/components/ui";
import { ExecStepper, ResultView, ReviewPanel } from "@/features/app/components/flow";
import { AmountInput, DestChainSelect } from "@/features/app/components/send-flow";
import dynamic from "next/dynamic";
import { TokenPicker, type PickedToken } from "@/features/app/components/token-picker";
import { StockNotices, StockPicker, stockBlockReason, useStocksInfo, type StockPick } from "@/features/app/components/stock-picker";
import { CRYPTO_IMPACT_WARN, priceImpact, STOCK_IMPACT_HARD, STOCK_IMPACT_WARN, withStocks } from "@/features/app/lib/stocks";

const SolanaSwapCard = dynamic(() => import("@/features/app/components/solana-swap").then((m) => m.SolanaSwapCard), { ssr: false });

export function SwapFlow({ w, prefill, note }: { w: WalletAssets; prefill?: SwapPrefill; note?: string }) {
  const setScreen = useSetAtom(screenAtom);
  const [sel, setSel] = useAtom(selectionAtom);
  const [toSymbol, setToSymbol] = useState((prefill?.stock?.symbol ?? prefill?.toToken?.symbol ?? prefill?.toSymbol)?.toUpperCase() ?? "USDC");
  const [dest, setDest] = useState<ChainKey | "same">(prefill?.toToken?.chain ?? prefill?.toChain ?? (prefill?.stock && prefill.stock.chain !== "solana" ? prefill.stock.chain : "same"));
  const [toToken, setToToken] = useState<PickedToken | null>(prefill?.toToken ?? null);
  const [slip, setSlip] = useState<"0.003" | "0.005" | "0.01">("0.005");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [p2mode, setP2mode] = useAtom(permit2ModeAtom);
  const smart = useAtomValue(smartWalletAtom);
  const config = useConfig() as AppWagmiConfig;
  const runner = useRunBatch({ mode: "swap", account: w.account, isDemo: w.isDemo });
  const sig = useSignaturePlan(plan?.batches ?? null, w.isDemo);
  const [kind, setKind] = useState<"crypto" | "stocks">(prefill?.stock ? "stocks" : "crypto");
  const [stock, setStock] = useState<StockPick | null>(prefill?.stock ?? null);
  const [attested, setAttested] = useState(false);
  const [impactHold, setImpactHold] = useState<{ plan: Plan; impact: number } | null>(null);
  const stocksInfo = useStocksInfo(kind === "stocks");
  const stockMode = kind === "stocks";
  const stockBlock = stockMode ? stockBlockReason(stock, stocksInfo.data, attested) : null;
  const pickStock = (p: StockPick) => {
    setStock(p);
    setToToken(null);
    if (p.chain !== "solana") { setToSymbol(p.symbol); setDest(p.chain); }
  };

  useEffect(() => {
    if (prefill) setSel(prefill.amounts);
  }, [prefill, setSel]);

  const picked = useMemo(() => w.assets.filter((a) => a.id in sel), [w.assets, sel]);
  // Coins on chains without swap/bridge routes (see chain-caps) are left out of swaps entirely.
  const stuck = useMemo(() => [...new Set(picked.filter((a) => !canSwapFrom(a.chain)).map((a) => a.chain))], [picked]);
  const items = useMemo(() => picked.filter((a) => canSwapFrom(a.chain)).map((asset) => ({ asset, amount: sel[asset.id] ?? "" })), [picked, sel]);
  // Coins left at 0 / empty are skipped (not a blocker) — only coins with a real amount are quoted.
  const parsed = useMemo(() => items.map((i) => ({ ...i, raw: toBaseUnits(i.amount, i.asset.decimals) })), [items]);
  const active = useMemo(() => parsed.filter((i) => i.raw !== null).map(({ asset, amount }) => ({ asset, amount })), [parsed]);
  const skipped = parsed.filter((i) => i.raw === null);
  const overItem = parsed.find((i) => i.raw !== null && i.raw > BigInt(i.asset.rawBalance));
  const listChain = dest === "same" ? (items[0]?.asset.chain ?? "base") : dest;
  const sameAll = !stockMode && active.length > 0 && active.every((i) => i.asset.symbol.toUpperCase() === toSymbol.toUpperCase() && (dest === "same" || dest === i.asset.chain));
  // Sensible default: if every picked coin already is the default target, suggest ETH instead (once, before the user picks).
  const autoTarget = useRef(!prefill?.toSymbol && !prefill?.toToken && !prefill?.stock);
  useEffect(() => {
    if (!autoTarget.current || !items.length) return;
    autoTarget.current = false;
    if (items.every((i) => i.asset.symbol.toUpperCase() === "USDC")) setToSymbol("ETH");
  }, [items]);
  const totalUsd = active.reduce((s, i) => s + Number(i.amount || 0) * i.asset.priceUsd, 0);

  const build = useMutation({
    mutationFn: async () => {
      if (!w.account) throw new Error("Connect a wallet");
      const account = w.account;
      // Permit2 only for regular wallets: smart / EIP-5792 wallets already do approve+swap in one signature.
      let permit2: Parameters<typeof planSwap>[6];
      if (!w.isDemo && !smart && p2mode !== "off") {
        const chains = [...new Set(active.map((i) => i.asset.chainId))];
        const atomic = (await Promise.all(chains.map((c) => supportsAtomicBatch(config, c)))).some(Boolean);
        if (!atomic)
          permit2 = {
            approveOnce: p2mode === "once",
            allowance: (chainId, token) =>
              readContract(config, { chainId: chainId as AppWagmiConfig["chains"][number]["id"], address: token, abi: erc20Abi, functionName: "allowance", args: [account, PERMIT2[chainId]] }),
          };
      }
      if (stockBlock) throw new Error(stockBlock);
      const allowance: AllowanceReader | undefined = w.isDemo ? undefined : (chainId, token, spender) =>
        readContract(config, { chainId: chainId as AppWagmiConfig["chains"][number]["id"], address: token, abi: erc20Abi, functionName: "allowance", args: [account, spender] });
      const p = await planSwap(active, account, dest, toSymbol, withStocks(createTargetResolver(toToken && !stockMode ? { ...toToken, chainId: CHAINS[toToken.chain].id } : null)), Number(slip), permit2, allowance);
      if (!p.batches.length) throw new Error(Object.values(p.errors)[0] ?? "No routes found");
      if (stockMode) {
        const impact = Math.max(0, ...p.routes.map((r) => priceImpact(r.fromUsd, r.toUsd)));
        if (impact > STOCK_IMPACT_HARD) throw new Error(`Price impact ${(impact * 100).toFixed(1)}% — too thin to route safely. Try a smaller amount, or the other issuer\u2019s version of this stock (Ondo on Ethereum, xStocks on Solana).`);
      }
      return p;
    },
    onSuccess: (p) => {
      const impact = Math.max(0, ...p.routes.map((r) => priceImpact(r.fromUsd, r.toUsd)));
      if (impact > (stockMode ? STOCK_IMPACT_WARN : CRYPTO_IMPACT_WARN)) return setImpactHold({ plan: p, impact });
      setPlan(p);
    },
  });

  const blockReason = sameAll ? `You already have ${toSymbol} there — pick a different coin to get, or another network.`
    : !items.length ? "Pick at least one coin to swap."
    : !active.length ? "Enter an amount for at least one coin (or tap MAX)."
    : overItem ? `You only have ${fmtAmount(overItem.asset.balanceNum)} ${overItem.asset.symbol} — lower that amount.`
    : stockBlock ? stockBlock
    : stockMode && stock?.chain === "solana" ? "Solana stock tokens are bought with the Solana card above."
    : stockMode && !stock ? "Pick a stock token to buy."
    : null;
  const [nudge, setNudge] = useState(0);
  const reasonRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (!blockReason) setNudge(0); }, [blockReason]);

  const exit = () => {
    setSel({});
    setScreen({ name: "home" });
  };

  if (runner.phase === "running") return <ExecStepper lines={runner.lines} modes={runner.modes} />;
  if (runner.phase === "done")
    return (
      <ResultView ok={runner.ok} lines={runner.lines} modes={runner.modes} confirmations={runner.confirmations} isDemo={w.isDemo} onDone={exit} againLabel="Swap something else" onAgain={exit}
        card={{
          k: prefill?.toToken || prefill?.stock ? "trade" : dest !== "same" && active.some((i) => i.asset.chain !== dest) ? "bridge" : "swap",
          target: toSymbol, usd: totalUsd > 0 ? totalUsd : null, count: active.length,
          from: [...new Set(active.map((i) => i.asset.symbol.toUpperCase()))],
          dest: dest === "same" ? null : dest,
          ta: toToken && !stockMode ? { c: toToken.chain, a: toToken.address } : null,
        }} />
    );
  if (plan)
    return (
      <ReviewPanel nativeUsd={Object.fromEntries(w.assets.filter((a) => a.isNative).map((a) => [a.chainId, a.priceUsd]))} key={String(plan.expiresAt)} mode="swap" plan={plan} sig={sig} isDemo={w.isDemo} totalUsd={totalUsd} portfolioUsd={w.totalUsd} account={w.account} onRequote={() => build.mutate()} requoting={build.isPending} onBack={() => setPlan(null)}
        onConfirm={() => void runner.run(plan.batches, `Swapped ${active.length} ${active.length === 1 ? "token" : "tokens"} → ${toSymbol}${dest !== "same" ? ` on ${CHAINS[dest].name}` : ""}`)} />
    );

  if (impactHold)
    return (
      <div className="space-y-3">
        <Notice tone="warn">This trade is expensive: you&apos;d lose about <b>{(impactHold.impact * 100).toFixed(1)}%</b> to price movement and fees buying {toSymbol}. {stockMode ? "Few people trade stock tokens, especially outside US market hours — a smaller amount usually gets a better price." : "The pool is thin for this amount. A smaller amount, another network or a different coin usually gets a better price."}</Notice>
        <div className="flex gap-2">
          <Btn variant="ghost" onClick={() => setImpactHold(null)}>Back</Btn>
          <Btn variant="outline" className="flex-1" onClick={() => { setPlan(impactHold.plan); setImpactHold(null); }}>I understand — continue</Btn>
        </div>
      </div>
    );

  return (
    <div className="space-y-3">
      <Steps steps={["Pick tokens", "Review", "Confirm in wallet"]} current={0} />
      {note && <Notice tone="info">Grok drafted: {note.replace(/\.+$/, "")}. Check everything below.</Notice>}
      {stuck.length > 0 && <Notice tone="info">Left out: coins on {stuck.map((k) => CHAINS[k].name).join(" and ")} — swaps and bridges aren&apos;t available there yet. You can still send them on that network.</Notice>}
      <Panel title={`1 · What are you swapping? (${items.length})`}>
        {items.length === 0 ? (
          <Empty art="coins" title="No coins picked yet" body="Go back to your wallet, tap the coins you want to swap, then come back." action={<Btn size="sm" variant="outline" onClick={() => setScreen({ name: "home" })}>Pick tokens</Btn>} />
        ) : (
          <ul className="divide-y divide-[var(--si-line)]">
            {items.map(({ asset: a, amount }) => (
              <li key={a.id} className="flex items-center gap-2 p-3">
                <TokenLogo src={a.logoUrl} symbol={a.symbol} chain={a.chain} address={a.contractAddress} size={28} />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="flex items-center gap-1 font-bold">{a.symbol} <ChainBadge chain={a.chain} /></p>
                  <p className="si-num text-[var(--si-dim)]">You have {fmtAmount(a.balanceNum)}</p>
                </div>
                <AmountInput dataSwapAmount asset={a} value={amount} onChange={(v) => setSel((s) => ({ ...s, [a.id]: v }))} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="2 · What do you want instead?">
        <div className="space-y-3 p-3">
          <Segmented label="Swap into" value={kind} onChange={(k) => { setKind(k); if (k === "crypto") { setStock(null); setToToken(null); setToSymbol("USDC"); } }}
            options={[{ value: "crypto", label: "Crypto" }, { value: "stocks", label: "Stock tokens" }]} />
          {stockMode ? (
            <>
              <StockPicker value={stock} onPick={pickStock} info={stocksInfo.data} />
              {stock && <StockNotices pick={stock} info={stocksInfo.data} attested={attested} onAttest={setAttested} />}
              {stock?.chain === "solana" && <Notice tone="info">Solana stock tokens are bought with SOL/USDC from your Solana wallet below.</Notice>}
            </>
          ) : (
          <>
          <TokenPicker chain={listChain} value={{ symbol: toSymbol, address: toToken?.address }} selected={toToken} onClear={() => { setToToken(null); setToSymbol("USDC"); }}
            onPick={(t) => { setToSymbol(t.symbol.toUpperCase()); setToToken(t); if (dest !== "same" || t.chain !== listChain) setDest(t.chain); }} />
          <p className="flex items-center gap-1.5 text-[11px] text-[var(--si-muted)]">You get
            <TokenLogo src={toToken?.logoURI ?? null} symbol={toSymbol} chain={toToken?.chain ?? listChain} address={toToken?.address} size={16} badge={false} />
            <b className="text-[var(--si-text)]">{toSymbol}</b>{toToken && <span className="si-num text-[var(--si-dim)]">· {shortAddr(toToken.address, 4)}</span>}
          </p>
          <DestChainSelect value={dest} onChange={(d) => { setDest(d); if (toToken && d !== toToken.chain) setToToken(null); }} label="Collect it on" from={(active.length ? active : items).map((i) => i.asset.chain)} />
          </>
          )}
          <details className="rounded-lg border-[length:var(--si-hair)] border-solid border-[var(--si-line)] p-2 text-[11px]">
            <summary className="si-focus cursor-pointer text-[var(--si-muted)]">Advanced settings <span className="text-[var(--si-dim)]">· price protection {Number(slip) * 100}%</span></summary>
            <div className="mt-2 space-y-3">
              <div>
                <Segmented label="Price protection (max slippage)" value={slip} onChange={setSlip} options={[{ value: "0.003", label: "0.3%" }, { value: "0.005", label: "0.5% (default)" }, { value: "0.01", label: "1%" }]} />
                <p className="mt-1 text-[10px] text-[var(--si-dim)]"><Hint term="slippage">What&apos;s slippage?</Hint></p>
              </div>
              {!smart && (
                <div>
                  <Segmented label="How approvals work" value={p2mode} onChange={setP2mode}
                    options={[{ value: "once", label: "Fewer pop-ups" }, { value: "exact", label: "Per swap" }, { value: "off", label: "Classic" }]} />
                  <p className="mt-1 text-[10px] text-[var(--si-dim)]"><Hint term="approval">What&apos;s an approval?</Hint> “Fewer pop-ups” gives the audited Permit2 contract an open allowance once; each swap still needs your signature for its exact amount. “Per swap” (default) approves only the exact amount.</p>
                </div>
              )}
            </div>
          </details>
          <p className="text-[10px] text-[var(--si-dim)]">
            Best price found via LI.FI. You&apos;ll see every fee before you confirm.{SWAP_FEE_BPS ? ` Includes a ${SWAP_FEE_BPS / 100}% app fee.` : ""}
          </p>
        </div>
      </Panel>
      {!w.isDemo && (stock?.chain === "solana" && stockMode
        ? <SolanaSwapCard evmAccount={w.account} dest={listChain} toSymbol={stock.symbol} toMint={{ mint: stock.address, symbol: stock.symbol }} blocked={stockBlock} />
        : prefill?.toMint
          ? <SolanaSwapCard evmAccount={w.account} dest={listChain} toSymbol={prefill.toMint.symbol} toMint={prefill.toMint} />
          : <SolanaSwapCard evmAccount={w.account} dest={dest === "same" ? listChain : dest} toSymbol={toSymbol} />)}
      {build.error && <Notice tone="error">Couldn&apos;t find a price: {build.error.message}. {errFix(build.error) ?? "Try a smaller amount, a different coin, or the same network."}</Notice>}
      {skipped.length > 0 && active.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[var(--si-dim)]">
          <span>{skipped.map((i) => i.asset.symbol).join(", ")} {skipped.length === 1 ? "has" : "have"} no amount and will be skipped.</span>
          <Btn size="sm" variant="ghost" onClick={() => setSel((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !skipped.some((k) => k.asset.id === id))))}>Remove</Btn>
        </div>
      )}
      {blockReason && <p key={nudge} ref={reasonRef} tabIndex={-1} className={cn("px-1 text-center text-[11px] outline-none", nudge ? "si-shake text-[var(--si-amber)]" : "text-[var(--si-dim)]")} role={nudge ? "alert" : undefined}>{blockReason}</p>}
      <div className="si-safe-bottom si-dock sticky bottom-0 z-20 flex gap-2 py-2">
        <Btn variant="ghost" onClick={exit}>Cancel</Btn>
        <Btn variant="cyan" size="lg" className="flex-1" data-blocked={blockReason ? true : undefined} aria-describedby={blockReason ? "swap-block" : undefined} loading={build.isPending} onClick={() => {
          if (!blockReason) return build.mutate();
          setNudge((n) => n + 1);
          reasonRef.current?.focus();
          reasonRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
          if (!active.length) document.querySelector<HTMLInputElement>("[data-swap-amount]")?.focus();
        }}>
          See price · {fmtUsd(totalUsd)}
        </Btn>
        <span id="swap-block" className="sr-only">{blockReason}</span>
      </div>
    </div>
  );
}
