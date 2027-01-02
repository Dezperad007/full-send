"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatUnits, type Address } from "viem";
import { useConfig, useReadContract } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { CHAINS, NATIVE_TOKEN, type ChainKey } from "@/features/app/lib/chains";
import { fmtAmount } from "@/features/app/lib/format";
import { buildTokenTransfer, buildUsdcTransfer, planTotalHuman } from "@/features/app/lib/dca-fund";
import { usdcOn } from "@/features/app/lib/usdc";
import { attributeData } from "@/lib/base-attribution";
import { Btn } from "@/features/app/components/ui";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import type { TokenAsset } from "@/features/app/lib/types";

type Scan = { results: { chain: ChainKey; assets: TokenAsset[] }[] };

/** Compact Fast DCA funding row. Hidden unless the plan actually uses the Full Send wallet. */
export function DcaFundRow({
  chain,
  account,
  embeddedAddress,
  amountPerBuy,
  maxRuns,
  buySymbol,
  buyAddress,
  isDemo,
  needsUsdc,
  demoFunded,
  onDemoFunded,
  sendFromExternal,
  sendFromEmbedded,
  onMoved,
}: {
  chain: ChainKey;
  account: Address;
  embeddedAddress: string;
  amountPerBuy: string;
  maxRuns: number;
  buySymbol: string | null;
  buyAddress: string | null;
  isDemo: boolean;
  needsUsdc: boolean;
  demoFunded?: boolean;
  onDemoFunded?: () => void;
  sendFromExternal: (tx: { chainId: number; to: Address; data: `0x${string}`; value?: bigint }) => Promise<`0x${string}`>;
  sendFromEmbedded: (tx: { chainId: number; to: `0x${string}`; data: `0x${string}`; value?: bigint }) => Promise<`0x${string}`>;
  onMoved: () => void;
}) {
  const chainId = CHAINS[chain].id;
  const usdc = usdcOn(chainId);
  const prefill = usdc ? (planTotalHuman(amountPerBuy, usdc.decimals, maxRuns) ?? "") : "";
  const [addAmount, setAddAmount] = useState(prefill);
  const [addTouched, setAddTouched] = useState(false);
  const [adding, setAdding] = useState(needsUsdc);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!addTouched && prefill) setAddAmount(prefill);
  }, [prefill, addTouched]);
  useEffect(() => { if (needsUsdc) setAdding(true); }, [needsUsdc]);

  const config = useConfig() as AppWagmiConfig;
  const externalUsdc = useReadContract({
    chainId,
    address: usdc?.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account],
    query: { enabled: !!usdc && !isDemo },
  });
  const embeddedUsdc = useReadContract({
    chainId,
    address: usdc?.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [embeddedAddress as Address],
    query: { enabled: !!usdc && !!embeddedAddress && !isDemo },
  });

  const scan = useQuery({
    queryKey: ["balances", embeddedAddress, false],
    enabled: !!embeddedAddress && !isDemo,
    staleTime: 20_000,
    queryFn: async () => {
      const r = await fetch(`/api/balances?address=${embeddedAddress}`);
      if (!r.ok) throw new Error("Couldn't load Full Send wallet balances");
      return r.json() as Promise<Scan>;
    },
  });

  const holdings = useMemo(() => {
    if (isDemo && demoFunded) {
      return [{ id: "demo-usdc", symbol: "USDC", balance: prefill || "80", balanceNum: Number(prefill || 80), decimals: 6, rawBalance: "80000000", contractAddress: usdc?.address ?? null, isNative: false }] as Pick<TokenAsset, "id" | "symbol" | "balance" | "balanceNum" | "decimals" | "rawBalance" | "contractAddress" | "isNative">[];
    }
    const rows = scan.data?.results.find((x) => x.chain === chain)?.assets ?? [];
    return rows.filter((a) => !a.spam && a.balanceNum > 0);
  }, [scan.data, chain, isDemo, demoFunded, prefill, usdc?.address]);

  const preferred = useMemo(() => {
    const usdcRow = holdings.find((a) => a.symbol.toUpperCase() === "USDC");
    const buyRow = buyAddress ? holdings.find((a) => (a.contractAddress ?? NATIVE_TOKEN).toLowerCase() === buyAddress.toLowerCase()) : holdings.find((a) => a.symbol === buySymbol);
    return usdcRow ?? buyRow ?? holdings[0] ?? null;
  }, [holdings, buyAddress, buySymbol]);

  const [backId, setBackId] = useState("");
  const back = holdings.find((a) => a.id === backId) ?? preferred;
  const [backAmount, setBackAmount] = useState("");
  const [busy, setBusy] = useState<"add" | "back" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const extBal = isDemo ? 1250.5 : usdc && externalUsdc.data != null ? Number(formatUnits(externalUsdc.data, usdc.decimals)) : null;
  const fsBal = isDemo ? (demoFunded ? Number(prefill || 80) : 0) : usdc && embeddedUsdc.data != null ? Number(formatUnits(embeddedUsdc.data, usdc.decimals)) : null;

  const add = async () => {
    setErr(null);
    if (isDemo) { onDemoFunded?.(); setAdding(false); return; }
    const built = buildUsdcTransfer({ chainId, to: embeddedAddress, amount: addAmount });
    if ("error" in built) { setErr(built.error); return; }
    setBusy("add");
    try {
      const hash = await sendFromExternal({ chainId, to: built.token, data: attributeData(chainId, built.data) });
      const rcpt = await waitForTransactionReceipt(config, { hash, chainId });
      if (rcpt.status !== "success") throw new Error("The USDC transfer did not go through");
      setAdding(false);
      void externalUsdc.refetch();
      void embeddedUsdc.refetch();
      void scan.refetch();
      onMoved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't move USDC");
    } finally {
      setBusy(null);
    }
  };

  const moveBack = async () => {
    setErr(null);
    if (isDemo) { setMoving(false); return; }
    if (!back) { setErr("Nothing to move back yet"); return; }
    const amount = backAmount.trim() || back.balance;
    setBusy("back");
    try {
      if (back.isNative || !back.contractAddress) {
        const entered = backAmount.trim();
        if (!entered) throw new Error("Enter an amount, and leave a little for fees");
        const { parseEther } = await import("viem");
        const raw = parseEther(entered);
        if (raw <= 0n) throw new Error("Enter an amount to move");
        await sendFromEmbedded({ chainId, to: account, data: "0x", value: raw });
      } else {
        const built = buildTokenTransfer({ token: back.contractAddress, to: account, amount, decimals: back.decimals });
        if ("error" in built) throw new Error(built.error);
        await sendFromEmbedded({ chainId, to: built.token, data: attributeData(chainId, built.data) });
      }
      setMoving(false);
      void embeddedUsdc.refetch();
      void scan.refetch();
      onMoved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't move funds back");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div id="dca-add-usdc" className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-baseline justify-between gap-2 text-[11px] text-[var(--si-muted)]">
        <p className="min-w-0 truncate">Full Send {fsBal == null ? "…" : `${fmtAmount(fsBal)} USDC`}</p>
        <p className="shrink-0">You {extBal == null ? "…" : `${fmtAmount(extBal)} USDC`}</p>
      </div>

      {needsUsdc || adding ? (
        <div className="flex min-w-0 items-center gap-2">
          <input
            aria-label="USDC to add"
            className="min-h-10 min-w-0 flex-1 rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs"
            value={addAmount}
            onChange={(e) => { setAddTouched(true); setAddAmount(e.target.value); }}
            inputMode="decimal"
          />
          <Btn className="min-h-10 shrink-0 px-3" loading={busy === "add"} onClick={() => void add()}>Add USDC</Btn>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          <button type="button" className="si-focus inline-flex min-h-10 min-w-10 items-center px-1 text-[11px] text-[var(--si-accent)]" onClick={() => setAdding(true)}>Add USDC</button>
          {holdings.length > 0 && (
            <button type="button" className="si-focus inline-flex min-h-10 min-w-10 items-center px-1 text-[11px] text-[var(--si-muted)] underline-offset-2 hover:underline" onClick={() => setMoving((v) => !v)}>Move back</button>
          )}
        </div>
      )}

      {moving && holdings.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select aria-label="Coin to move back" className="min-h-10 min-w-0 flex-1 rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" value={back?.id ?? ""} onChange={(e) => { setBackId(e.target.value); setBackAmount(""); }}>
            {holdings.map((a) => <option key={a.id} value={a.id}>{a.symbol} · {fmtAmount(a.balanceNum)}</option>)}
          </select>
          <input aria-label="Amount to move back" className="min-h-10 w-20 rounded-md border border-[var(--si-line)] bg-transparent px-2 py-2 text-xs" value={backAmount} placeholder={back?.balance ?? ""} onChange={(e) => setBackAmount(e.target.value)} inputMode="decimal" />
          <Btn variant="outline" className="min-h-10 shrink-0 px-3" loading={busy === "back"} onClick={() => void moveBack()}>Send</Btn>
        </div>
      )}
      {err && <p className="break-words text-[11px] text-[var(--si-red)]" role="alert">{err}</p>}
    </div>
  );
}
