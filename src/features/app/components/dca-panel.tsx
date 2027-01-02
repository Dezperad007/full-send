"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSetAtom, useAtomValue } from "jotai";
import { ArrowLeft } from "lucide-react";
import { useAccount, useConfig, useReadContract, useSendTransaction, useSignTypedData, useSwitchChain } from "wagmi";
import { readContract, waitForTransactionReceipt } from "wagmi/actions";
import { erc20Abi, formatUnits, type Address } from "viem";
import { CHAINS, NATIVE_TOKEN, type ChainKey } from "@/features/app/lib/chains";
import { SWAP_CHAINS } from "@/features/app/lib/chain-caps";
import { fmtAmount, toBaseUnits } from "@/features/app/lib/format";
import { DCA_FREQS, dcaExpiresAt, firstDcaRunAt, routeDca, type DcaFreq } from "@/features/app/lib/dca";
import { fastDcaLead } from "@/features/app/lib/dca-fund";
import { usdcOn } from "@/features/app/lib/usdc";
import { DcaFundRow } from "@/features/app/components/dca-fund";
import { buildCowCancelCalls, buildCowSetupCalls, COW_SHED_FACTORY, hashConditionalOrder, randomSalt, resolveCowTokens, twapParams, buildCowTwapData } from "@/features/app/lib/cow-twap";
import { createDca, fetchDcaStatus, listDca, patchDca, type DcaPlanDto } from "@/features/app/lib/dca-api";
import { sessionToken, signIn } from "@/features/app/lib/schedule-api";
import { signFastDcaPlan } from "@/features/app/lib/plan-auth-client";
import { attributeData } from "@/lib/base-attribution";
import { screenAtom, privyAuthAtom, privyBootAtom } from "@/features/app/state/atoms";
import type { WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import { TokenPicker, type PickedToken } from "@/features/app/components/token-picker";
import { Btn, Notice, Panel, Spinner } from "@/features/app/components/ui";
import { GetAlertsPrompt } from "@/features/app/components/push-toggle";
import { fmtPlanNext, plainPlanError } from "@/features/app/lib/plan-error";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";

const FREQ_LABEL: Record<DcaFreq, string> = { "1m": "1 min", "5m": "5 min", "15m": "15 min", "1h": "Hourly", daily: "Daily", weekly: "Weekly" };

type PrivyDca = {
  authenticated: boolean;
  embeddedAddress: string | null;
  loginIsExternal?: boolean;
  creatingWallet?: boolean;
  delegated: boolean;
  ensureWallet?: () => Promise<string>;
  sendFromEmbedded?: (tx: { chainId: number; to: `0x${string}`; data: `0x${string}`; value?: bigint }) => Promise<`0x${string}`>;
  grant: () => Promise<void>;
  revoke: () => Promise<void>;
};

export function DcaPanel({ w, privy }: { w: WalletAssets; privy: PrivyDca | null }) {
  const setScreen = useSetAtom(screenAtom);
  const { address } = useAccount();
  const account = (w.account ?? address) as Address | undefined;
  const qc = useQueryClient();
  const config = useConfig() as AppWagmiConfig;
  const { sendTransactionAsync } = useSendTransaction();
  const { switchChainAsync } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();

  const [chain, setChain] = useState<ChainKey>("base");
  const sellables = useMemo(() => w.assets.filter((a) => a.chain === chain && !a.viewOnly && !a.spam), [w.assets, chain]);
  const [sellId, setSellId] = useState<string>("");
  const defaultSell = sellables.find((a) => a.symbol.toUpperCase() === "USDC") ?? sellables[0];
  const sell = sellables.find((a) => a.id === sellId) ?? defaultSell;
  const [buy, setBuy] = useState<PickedToken | null>(null);
  const [amount, setAmount] = useState("10");
  const [amountTouched, setAmountTouched] = useState(false);
  useEffect(() => {
    if (!sell || amountTouched) return;
    const sym = sell.symbol.toUpperCase();
    if (["USDC", "USDT", "DAI", "USDS", "USDE"].includes(sym)) setAmount("10");
    else if (sell.isNative || sym === "ETH" || sym === "WETH") setAmount("0.005");
    else setAmount("1");
  }, [sell, amountTouched]);
  const [freq, setFreq] = useState<DcaFreq>("1h");
  const [maxRuns, setMaxRuns] = useState(8);
  const [slip, setSlip] = useState(50);
  const [confirming, setConfirming] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [demoFunded, setDemoFunded] = useState(false);

  const status = useQuery({ queryKey: ["dca-status"], queryFn: fetchDcaStatus, staleTime: 30_000 });
  const plans = useQuery({
    queryKey: ["dca", account],
    enabled: !!account && !!sessionToken(account) && !w.isDemo,
    queryFn: () => listDca(account!),
    refetchInterval: 20_000,
  });

  const sliceUsd = sell ? Number(amount || 0) * (sell.priceUsd || 0) : 0;
  const route = routeDca({
    chainId: CHAINS[chain].id,
    freq,
    sellSymbol: sell?.symbol ?? "USDC",
    buySymbol: buy?.symbol ?? "ETH",
    sellToken: sell?.contractAddress ?? NATIVE_TOKEN,
    buyToken: buy?.address ?? NATIVE_TOKEN,
    sliceUsd,
    maxRuns,
    privyEmbedded: !!privy?.embeddedAddress || (w.isDemo && freq === "1m"),
    privyFastReady: !!status.data?.fast || w.isDemo,
  });

  const demoFast = w.isDemo && freq === "1m";
  const embedded = privy?.embeddedAddress ?? (demoFast ? "0x0000000000000000000000000000000000000dca" : null);
  const usesFullSendWallet = demoFast || (!!embedded && !!account && embedded.toLowerCase() !== account.toLowerCase());
  const fastCase = route.engine === "privy" || freq === "1m";
  const usdc = usdcOn(CHAINS[chain].id);
  const embeddedUsdc = useReadContract({
    chainId: CHAINS[chain].id,
    address: usdc?.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: embedded ? [embedded as Address] : undefined,
    query: { enabled: !!embedded && !!usdc && usesFullSendWallet && !w.isDemo },
  });
  const embeddedUsdcBal = w.isDemo && demoFast ? (demoFunded ? Number(amount || 0) * maxRuns : 0) : usdc && embeddedUsdc.data != null ? Number(formatUnits(embeddedUsdc.data, usdc.decimals)) : null;
  const needsUsdc = usesFullSendWallet && fastCase && (sell?.symbol.toUpperCase() === "USDC" || freq === "1m") && embeddedUsdcBal != null && embeddedUsdcBal + 1e-12 < Number(amount || 0);
  const lead = fastDcaLead({
    freq,
    engine: route.engine,
    privyEmbedded: !!privy?.embeddedAddress || demoFast,
    privyFastReady: !!status.data?.fast || w.isDemo,
    creatingWallet: !!privy?.creatingWallet,
    needsUsdc,
    cowBlockers: route.cowBlockers,
    privyBlockers: route.privyBlockers,
  });

  const ensureSession = async () => {
    if (!account) throw new Error("Connect a wallet first");
    if (!sessionToken(account)) await signIn(account, CHAINS[chain].id, async (m) => {
      const { signMessage } = await import("wagmi/actions");
      return signMessage(config, { message: m });
    });
  };

  const place = useMutation({
    mutationFn: async () => {
      if (w.isDemo) throw new Error("Demo never signs");
      if (!account || !sell) throw new Error("Pick a coin to spend");
      if (!buy) throw new Error("Pick a coin to buy");
      if (!route.engine) throw new Error(route.reasons[0] ?? "This plan isn't eligible");
      const raw = toBaseUnits(amount, sell.decimals);
      if (!raw) throw new Error("Enter an amount per buy");
      await switchChainAsync({ chainId: CHAINS[chain].id }).catch(() => undefined);
      await ensureSession();

      const expiresAt = dcaExpiresAt(freq, maxRuns, Date.now());
      const cap = (raw * BigInt(maxRuns)).toString();

      if (route.engine === "cow") {
        const shed = await readContract(config, {
          chainId: CHAINS[chain].id,
          address: COW_SHED_FACTORY,
          abi: [{ type: "function", name: "proxyOf", stateMutability: "view", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "address" }] }],
          functionName: "proxyOf",
          args: [account],
        }) as Address;
        const salt = randomSalt();
        const tokens = resolveCowTokens(chain, sell.contractAddress ?? NATIVE_TOKEN, buy.address);
        const quote = await fetch("/api/swap/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fromChainId: CHAINS[chain].id, toChainId: CHAINS[chain].id,
            fromToken: tokens.sell, toToken: tokens.buy, fromAmount: raw.toString(), fromAddress: account, slippage: slip / 10_000,
          }),
        }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Couldn't price this pair"); return j as { toAmountMin: string }; });
        const plan = {
          chain, chainId: CHAINS[chain].id, owner: account,
          sellToken: (sell.contractAddress ?? NATIVE_TOKEN) as Address,
          buyToken: buy.address, sellIsNative: !!sell.isNative, buyIsNative: buy.address.toLowerCase() === NATIVE_TOKEN,
          partSellAmount: raw, minPartLimit: BigInt(quote.toAmountMin || "1"), parts: Math.max(2, maxRuns),
          intervalSec: { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, daily: 86400, weekly: 604800 }[freq],
          startSec: Math.floor(Date.now() / 1000) + 30, salt, wrapAmount: sell.isNative ? raw * BigInt(Math.max(2, maxRuns)) : 0n,
        };
        const data = buildCowTwapData(plan, shed);
        const params = twapParams(data, salt);
        const orderHash = hashConditionalOrder(params);
        let setupTx: `0x${string}` | undefined;
        for (const call of buildCowSetupCalls(plan, shed)) {
          const hash = await sendTransactionAsync({
            chainId: CHAINS[chain].id,
            to: call.to,
            data: attributeData(CHAINS[chain].id, call.data),
            value: call.value,
          });
          setupTx = hash;
          const rcpt = await waitForTransactionReceipt(config, { hash, chainId: CHAINS[chain].id });
          if (rcpt.status !== "success") throw new Error(`${call.label} failed`);
        }
        return createDca(account, {
          engine: "cow", chainId: CHAINS[chain].id,
          sellToken: tokens.sell, sellSymbol: sell.isNative ? "WETH" : sell.symbol, sellDecimals: sell.decimals,
          buyToken: tokens.buy, buySymbol: buy.symbol, buyDecimals: buy.decimals,
          amount: raw.toString(), freq, maxRuns: Math.max(2, maxRuns), expiresAt, slippageBps: slip,
          minBuyAmount: quote.toAmountMin || "1", capAmount: cap, label: `${sell.symbol} → ${buy.symbol}`,
          cow: { salt, shed, orderHash, setupTx },
        });
      }

      if (!privy?.embeddedAddress) throw new Error("Fast DCA needs your Full Send wallet");
      if (needsUsdc) throw new Error("Add USDC to your Full Send wallet to start");
      if (!optIn) throw new Error("Confirm the Fast DCA safety limits first");
      if (!privy.delegated) await privy.grant();
      const planAuth = await signFastDcaPlan({
        address: account, chainId: CHAINS[chain].id,
        sellToken: sell.contractAddress ?? NATIVE_TOKEN, buyToken: buy.address,
        amount: raw.toString(), capAmount: cap, maxRuns, expiresAt, slippageBps: slip, freq,
        signTypedData: (args) => signTypedDataAsync(args as never),
      });
      return createDca(account, {
        engine: "privy", chainId: CHAINS[chain].id,
        sellToken: sell.contractAddress ?? NATIVE_TOKEN, sellSymbol: sell.symbol, sellDecimals: sell.decimals,
        buyToken: buy.address, buySymbol: buy.symbol, buyDecimals: buy.decimals,
        amount: raw.toString(), freq, maxRuns, expiresAt, slippageBps: slip,
        minBuyAmount: "0", capAmount: cap, label: `${sell.symbol} → ${buy.symbol}`, planAuth,
      });
    },
    onSuccess: () => { setConfirming(false); void qc.invalidateQueries({ queryKey: ["dca"] }); },
  });

  const act = useMutation({
    mutationFn: async ({ plan, action }: { plan: DcaPlanDto; action: "pause" | "resume" | "cancel" | "revoke" }) => {
      if (!account) throw new Error("Connect a wallet");
      if (plan.engine === "cow" && action === "cancel" && plan.cowSalt && plan.cowShed && plan.cowOrderHash) {
        await switchChainAsync({ chainId: plan.chainId }).catch(() => undefined);
        for (const call of buildCowCancelCalls({ owner: account, shed: plan.cowShed as Address, salt: plan.cowSalt as `0x${string}`, orderHash: plan.cowOrderHash as `0x${string}` })) {
          const hash = await sendTransactionAsync({ chainId: plan.chainId, to: call.to, data: attributeData(plan.chainId, call.data), value: 0n });
          await waitForTransactionReceipt(config, { hash, chainId: plan.chainId });
        }
      }
      if (action === "revoke" && privy) await privy.revoke();
      return patchDca(account, plan.id, action);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["dca"] }); },
  });

  const active = (plans.data?.plans ?? []).filter((p) => p.status === "active" || p.status === "paused");
  const past = (plans.data?.plans ?? []).filter((p) => p.status !== "active" && p.status !== "paused");

  return (
    <div className="si-settle min-w-0 max-w-full space-y-3 overflow-x-hidden">
      <div className="flex min-w-0 items-center gap-2">
        <button className="si-focus flex min-h-10 shrink-0 items-center gap-1 text-[11px] uppercase tracking-wider text-[var(--si-muted)] hover:text-[var(--si-text)]" onClick={() => setScreen({ name: "home" })}>
          <ArrowLeft className="size-3.5" aria-hidden /> Wallet
        </button>
        <h2 className="si-display si-metal ml-auto min-w-0 text-right text-[15px] font-bold tracking-[0.08em] min-[360px]:text-lg min-[360px]:tracking-[0.16em]">AUTO DCA</h2>
      </div>

      {status.data && !status.data.fast && !w.isDemo && (
        <Notice tone="warn"><span className="break-words">{status.data.message}</span></Notice>
      )}
      <GetAlertsPrompt account={account} />

      <Panel title="New DCA plan">
        <div className="space-y-3 p-4">
          <label className="block text-[11px] text-[var(--si-muted)]">Chain
            <select className="mt-1 w-full rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" value={chain} onChange={(e) => { setChain(e.target.value as ChainKey); setSellId(""); setBuy(null); setAmountTouched(false); }}>
              {SWAP_CHAINS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </label>
          <label className="block text-[11px] text-[var(--si-muted)]">Spend
            <select className="mt-1 w-full rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" value={sell?.id ?? ""} onChange={(e) => { setSellId(e.target.value); setAmountTouched(false); }}>
              {sellables.map((a) => <option key={a.id} value={a.id}>{a.symbol} · {fmtAmount(a.balanceNum)}</option>)}
            </select>
          </label>
          {sell?.isNative && route.engine === "cow" && (
            <Notice>This plan spends wrapped {sell.symbol} (WETH). Full Send will ask you to wrap {sell.symbol} first. You pay the network fee for that wrap. Your private key stays in your wallet.</Notice>
          )}
          <div>
            <p className="mb-1 text-[11px] text-[var(--si-muted)]">Buy</p>
            <TokenPicker chain={chain} value={{ symbol: buy?.symbol ?? "", address: buy?.address }} selected={buy} onPick={setBuy} onClear={() => setBuy(null)} excludeAddress={sell?.contractAddress ?? NATIVE_TOKEN} excludeSymbol={sell?.symbol} />
          </div>
          <label className="block text-[11px] text-[var(--si-muted)]">Amount per buy
            <input className="mt-1 w-full rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" value={amount} onChange={(e) => { setAmountTouched(true); setAmount(e.target.value); }} inputMode="decimal" />
          </label>
          {sell && !usesFullSendWallet && Number(amount) > sell.balanceNum && (
            <p className="text-[11px] text-[var(--si-amber)]" role="status">Not enough {sell.symbol} for one buy. You have {fmtAmount(sell.balanceNum)} {sell.symbol}.</p>
          )}
          {sell && !usesFullSendWallet && Number(amount) > 0 && Number(amount) * maxRuns > sell.balanceNum && Number(amount) <= sell.balanceNum && (
            <p className="text-[11px] text-[var(--si-muted)]" role="status">This plan can spend up to {fmtAmount(Number(amount) * maxRuns)} {sell.symbol}, which is more than the {fmtAmount(sell.balanceNum)} {sell.symbol} you hold now. Later buys will wait until the wallet has enough.</p>
          )}
          <div className="min-w-0">
            <p className="mb-1 text-[11px] text-[var(--si-muted)]">Frequency</p>
            <FreqPicker value={freq} onChange={setFreq} />
          </div>
          <label className="block text-[11px] text-[var(--si-muted)]">Max buys
            <input className="mt-1 w-full rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" type="number" min={1} max={500} value={maxRuns} onChange={(e) => setMaxRuns(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <label className="block text-[11px] text-[var(--si-muted)]">Slippage / price protection
            <select className="mt-1 w-full rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" value={slip} onChange={(e) => setSlip(Number(e.target.value))}>
              <option value={30}>0.3%</option>
              <option value={50}>0.5%</option>
              <option value={100}>1%</option>
              <option value={200}>2%</option>
            </select>
          </label>

          <div className="min-w-0 rounded-md border border-[var(--si-line)] p-3 text-xs">
            <p className="si-label mb-1">How this plan runs</p>
            {lead.lead && (
              <div className="space-y-1">
                <p className="text-[var(--si-amber)]">
                  {lead.lead}{" "}
                  {lead.why && (
                    <button type="button" className="si-focus inline-flex min-h-10 min-w-10 items-center justify-center px-1 text-[var(--si-cyan)]" aria-expanded={whyOpen} onClick={() => setWhyOpen((v) => !v)}>Why?</button>
                  )}
                </p>
                {whyOpen && lead.why && <p className="text-[11px] text-[var(--si-muted)]">{lead.why}</p>}
                {lead.action === "create-wallet" && privy?.ensureWallet && (
                  <Btn className="w-full" onClick={() => void privy.ensureWallet?.()}>Create Full Send wallet</Btn>
                )}
              </div>
            )}
            {route.engine === "cow" && <p>Standard buys use CoW TWAP. You sign once in your wallet, then each buy happens on the schedule you set.</p>}
            {route.engine === "privy" && !lead.lead && (
              <p>
                Fast DCA places the buys you approve.{" "}
                {route.cowBlockers.length > 0 && (
                  <button type="button" className="si-focus inline-flex min-h-10 min-w-10 items-center justify-center px-1 text-[var(--si-cyan)]" aria-expanded={whyOpen} onClick={() => setWhyOpen((v) => !v)}>Why?</button>
                )}
              </p>
            )}
            {route.engine === "privy" && !lead.lead && whyOpen && route.cowBlockers.length > 0 && (
              <p className="mt-1 text-[11px] text-[var(--si-muted)]">{route.cowBlockers.join(" ")}</p>
            )}
            {!route.engine && !lead.lead && (
              <ul className="list-disc space-y-0.5 pl-4 text-[var(--si-amber)]">
                {route.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            )}
          </div>

          {usesFullSendWallet && fastCase && embedded && account && (privy?.sendFromEmbedded || w.isDemo) && (
            <DcaFundRow
              chain={chain}
              account={account}
              embeddedAddress={embedded}
              amountPerBuy={amount}
              maxRuns={maxRuns}
              buySymbol={buy?.symbol ?? null}
              buyAddress={buy?.address ?? null}
              isDemo={w.isDemo}
              needsUsdc={needsUsdc}
              demoFunded={demoFunded}
              onDemoFunded={() => setDemoFunded(true)}
              sendFromExternal={async (tx) => {
                await switchChainAsync({ chainId: tx.chainId }).catch(() => undefined);
                return sendTransactionAsync({ chainId: tx.chainId, to: tx.to, data: tx.data, value: tx.value ?? 0n });
              }}
              sendFromEmbedded={privy?.sendFromEmbedded ?? (async () => { throw new Error("Demo never signs"); })}
              onMoved={() => { void embeddedUsdc.refetch(); w.refetch(); }}
            />
          )}

          {route.engine && !needsUsdc && (
            <SafetyNote
              engine={route.engine}
              sell={sell?.symbol ?? "the coin you spend"}
              buy={buy?.symbol ?? "the coin you buy"}
              amount={amount}
              maxRuns={maxRuns}
              freq={FREQ_LABEL[freq]}
            />
          )}

          {route.engine === "privy" && !needsUsdc && (
            <label className="flex items-start gap-2 text-[11px] leading-relaxed">
              <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} className="mt-0.5" />
              <span>I allow Full Send to place this Fast DCA plan only: up to {maxRuns} buys of {amount} {sell?.symbol ?? ""}, {FREQ_LABEL[freq]}, and never more than {fmtAmount(Number(amount) * maxRuns)} {sell?.symbol ?? ""} in total. Spending is capped and never unlimited. I can pause, cancel, or revoke in one tap. Full Send never sees my private key.</span>
            </label>
          )}

          {!confirming ? (
            needsUsdc ? null : (
              <Btn className="w-full" onClick={() => setConfirming(true)} reason={!account ? "Connect a wallet" : w.isDemo ? "Demo never signs" : !route.engine ? (lead.lead ?? route.reasons[0]) : null}>Review DCA</Btn>
            )
          ) : (
            <div className="space-y-2">
              <Notice>First buy {new Date(firstDcaRunAt(freq, Date.now())).toLocaleString()}. {route.engine === "privy" ? "Your wallet will ask you to approve this exact plan: coins, amount per buy, total cap, max buys, and end date. " : ""}Nothing moves until you confirm. Full Send never sees your private key.</Notice>
              <div className="flex gap-2">
                <Btn variant="ghost" className="flex-1" onClick={() => setConfirming(false)}>Back</Btn>
                <Btn className="flex-1" loading={place.isPending} onClick={() => place.mutate()}>Confirm {route.engine === "cow" ? "CoW TWAP" : "Fast DCA"}</Btn>
              </div>
              {place.error && <p className="text-[11px] text-[var(--si-red)]">{(place.error as Error).message}</p>}
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Active plans">
        <div className="space-y-2 p-4">
          {plans.isLoading && <Spinner />}
          {!active.length && <p className="text-xs text-[var(--si-muted)]">No active DCA plans.</p>}
          {active.map((p) => <PlanRow key={p.id} p={p} onAct={(action) => act.mutate({ plan: p, action })} busy={act.isPending} />)}
        </div>
      </Panel>
      <Panel title="Past plans">
        <div className="space-y-2 p-4">
          {!past.length && <p className="text-xs text-[var(--si-muted)]">No past DCA plans.</p>}
          {past.map((p) => <PlanRow key={p.id} p={p} onAct={(action) => act.mutate({ plan: p, action })} busy={act.isPending} />)}
        </div>
      </Panel>
      {privy?.delegated && (
        <Btn variant="danger" className="w-full" onClick={() => privy.revoke().then(() => qc.invalidateQueries({ queryKey: ["dca"] }))}>Revoke Fast DCA access</Btn>
      )}
    </div>
  );
}

function SafetyNote({ engine, sell, buy, amount, maxRuns, freq }: { engine: "cow" | "privy"; sell: string; buy: string; amount: string; maxRuns: number; freq: string }) {
  return (
    <div className="min-w-0 rounded-md border border-[var(--si-line)] p-3 text-[11px] leading-relaxed text-[var(--si-muted)]">
      <p className="si-label mb-1 text-[var(--si-text)]">Your safety limits</p>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>Full Send never sees your private key. You stay in control of the wallet.</li>
        <li>Spending is strictly capped: {amount || "0"} {sell} per buy, up to {maxRuns} buys, and never unlimited.</li>
        <li>This plan can only spend {sell} and buy {buy === "the coin you buy" ? "the coin you choose" : buy}. It cannot switch coins or send funds to anyone else.</li>
        {engine === "cow" ? (
          <li>You sign the setup once. After that, you can cancel this plan in one tap.</li>
        ) : (
          <li>You can pause, cancel, or revoke this plan in one tap. Revoke stops Full Send from placing any more buys.</li>
        )}
        <li>Schedule: {freq}.</li>
      </ul>
    </div>
  );
}

function FreqPicker({ value, onChange }: { value: DcaFreq; onChange: (v: DcaFreq) => void }) {
  return (
    <div role="radiogroup" aria-label="Frequency" className="grid min-w-0 grid-cols-3 gap-1 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.6)] p-1 min-[420px]:grid-cols-6">
      {DCA_FREQS.map((f) => (
        <button
          key={f}
          type="button"
          role="radio"
          aria-checked={value === f}
          onClick={() => onChange(f)}
          className={`si-display min-h-10 min-w-0 rounded-md px-1 py-2 text-[10px] font-bold ${value === f ? "si-btn-chrome text-[#06122a]" : "text-[var(--si-muted)] hover:text-[var(--si-text)]"}`}
        >
          {FREQ_LABEL[f]}
        </button>
      ))}
    </div>
  );
}

function PlanRow({ p, onAct, busy }: { p: DcaPlanDto; onAct: (a: "pause" | "resume" | "cancel" | "revoke") => void; busy: boolean }) {
  const pct = p.maxRuns ? Math.min(100, Math.round((p.runs / p.maxRuns) * 100)) : 0;
  return (
    <div className="min-w-0 rounded-md border border-[var(--si-line)] p-3 text-xs">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <b className="min-w-0 break-words">{p.label || `${p.sellSymbol} → ${p.buySymbol}`}</b>
        <span className="uppercase tracking-wider text-[10px] text-[var(--si-muted)]">{p.engine === "cow" ? "CoW TWAP" : "Fast DCA"} · {p.status}</span>
      </div>
      <p className="mt-1 text-[var(--si-muted)]">{p.runs}/{p.maxRuns} buys · {pct}%{p.status === "active" && fmtPlanNext(p.nextRunAt) ? ` · next ${fmtPlanNext(p.nextRunAt)}` : ""}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[var(--si-accent)]" style={{ width: `${pct}%` }} /></div>
      {plainPlanError(p.lastError) && <p className="mt-1 text-[var(--si-amber)]">{plainPlanError(p.lastError)}</p>}
      {(p.status === "active" || p.status === "paused") && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {p.engine === "privy" && p.status === "active" && <Btn size="sm" variant="outline" className="min-h-10" disabled={busy} onClick={() => onAct("pause")}>Pause</Btn>}
          {p.engine === "privy" && p.status === "paused" && <Btn size="sm" variant="outline" className="min-h-10" disabled={busy} onClick={() => onAct("resume")}>Resume</Btn>}
          <Btn size="sm" variant="danger" className="min-h-10" disabled={busy} onClick={() => onAct("cancel")}>Cancel</Btn>
          {p.engine === "privy" && <Btn size="sm" variant="ghost" className="min-h-10" disabled={busy} onClick={() => onAct("revoke")}>Revoke</Btn>}
        </div>
      )}
    </div>
  );
}

/** Loads Privy delegated-signer hooks only when the Privy tree is mounted. */
export function DcaScreen({ w }: { w: WalletAssets }) {
  const boot = useAtomValue(privyBootAtom);
  const auth = useAtomValue(privyAuthAtom);
  if (boot === "on" && auth) return <DcaPrivyBridgeLazy w={w} />;
  return <DcaPanel w={w} privy={null} />;
}

const DcaPrivyBridgeLazy = dynamic(() => import("@/features/app/components/dca-privy-bridge").then((m) => m.DcaPrivyBridge), { ssr: false });
