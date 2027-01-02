"use client";

import { PushNudge } from "@/features/app/components/push-toggle";
import { X } from "lucide-react";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useSetAtom, useStore } from "jotai";
import { useMutation } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { ALL_CHAINS, CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { CHAIN_CAPS } from "@/features/app/lib/chain-caps";
import { maxSendable, maxSendableRaw } from "@/features/app/lib/amounts";
import { clampDecimals, fmtAmount, fmtUsd, isValidAmountInput, shortAddr, toBaseUnits, fromBaseUnits, uid, errFix } from "@/features/app/lib/format";
import { createTargetResolver, planSend, type AllowanceReader, type Plan } from "@/features/app/lib/plan";
import { useConfig } from "wagmi";
import { readContract } from "wagmi/actions";
import { erc20Abi } from "viem";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import type { ResolvedRecipient, TokenAsset, TransferLine } from "@/features/app/lib/types";
import { schedulesAtom, screenAtom, selectionAtom, tabAtom } from "@/features/app/state/atoms";
import type { Cadence } from "@/features/app/lib/schedule";
import { markRun, paidLegIds } from "@/features/app/lib/schedule-local";
import { api } from "@/features/app/lib/schedule-api";
import { ScheduleComposer } from "@/features/app/components/schedules";
import { dockMode, SCHED_SAVE_ID } from "@/features/app/lib/send-dock";
import { useResolver } from "@/features/app/hooks/use-resolve";
import { useRunBatch, useSignaturePlan } from "@/features/app/hooks/use-run-batch";
import type { WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import { Btn, ChainBadge, Hint, Notice, Panel, Segmented, Steps, TokenLogo } from "@/features/app/components/ui";
import { ExecStepper, ResultView, ReviewPanel } from "@/features/app/components/flow";

/** Destination chains: ones a route can land on, plus a chain every picked coin is already on (no bridge needed). */
export function destOptions(from: ChainKey[] = []) {
  return ALL_CHAINS.filter((c) => CHAIN_CAPS[c.key].bridgeIn || (from.length > 0 && from.every((f) => f === c.key) && CHAIN_CAPS[c.key].swap));
}

export function DestChainSelect({ value, onChange, allowSame = true, label = "Recipient receives on", from = [] }: { value: ChainKey | "same"; onChange: (v: ChainKey | "same") => void; allowSame?: boolean; label?: string; from?: ChainKey[] }) {
  return (
    <label className="block text-[11px]">
      <span className="si-label flex items-center gap-1">{label} <Hint term="chain" /></span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as ChainKey | "same")}
        className="mt-1 h-10 w-full min-w-0 max-w-full si-input px-2 text-sm"
      >
        {allowSame && <option value="same">Same network as the coin</option>}
        {destOptions(from).map((c) => (
          <option key={c.key} value={c.key}>{c.name}{!allowSame || (from.length > 0 && from.every((f) => f === c.key)) ? "" : from.some((f) => f === c.key) ? " (some coins moved across — small extra fee)" : " (moved across — small extra fee)"}</option>
        ))}
      </select>
    </label>
  );
}

export function SendFlow({ w, prefill, recipients: startWith, note, schedule, fromSchedule }: { w: WalletAssets; prefill?: TransferLine[]; recipients?: ResolvedRecipient[]; note?: string; schedule?: Cadence | null; fromSchedule?: string }) {
  const setScreen = useSetAtom(screenAtom);
  const setSchedules = useSetAtom(schedulesAtom);
  const store = useStore();
  const setTab = useSetAtom(tabAtom);
  const config = useConfig() as AppWagmiConfig;
  const [repeat, setRepeat] = useState(Boolean(schedule));
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [sel, setSel] = useAtom(selectionAtom);
  const resolve = useResolver();
  const [recipients, setRecipients] = useState<ResolvedRecipient[]>(startWith ?? []);
  const [rInput, setRInput] = useState("");
  const [rError, setRError] = useState<string | null>(null);
  const [rBusy, setRBusy] = useState(false);
  const [split, setSplit] = useState<"each" | "split">("each");
  const [dest, setDest] = useState<ChainKey | "same">("same");
  const [lines, setLines] = useState<TransferLine[] | null>(prefill ?? null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const runner = useRunBatch({ mode: "send", account: w.account, isDemo: w.isDemo });
  const sig = useSignaturePlan(plan?.batches ?? null, w.isDemo);

  const selected: TokenAsset[] = useMemo(() => w.assets.filter((a) => a.id in sel), [w.assets, sel]);

  const addRecipient = async () => {
    const v = rInput.trim();
    if (!v) return;
    setRBusy(true);
    setRError(null);
    try {
      const r = await resolve(v);
      if (recipients.some((x) => x.address.toLowerCase() === r.address.toLowerCase())) throw new Error(`${r.label} is already on the list`);
      setRecipients((rs) => [...rs, r]);
      setRInput("");
    } catch (e) {
      const m = (e as Error).message || "";
      setRError(/not found|resolve|invalid|unknown/i.test(m) ? `We couldn't find "${v}". Use a wallet address (0x…), an ENS name like vitalik.eth, or a Farcaster @username.` : m);
    } finally {
      setRBusy(false);
    }
  };

  const composed: TransferLine[] = useMemo(() => {
    if (lines) return lines;
    if (!recipients.length) return [];
    return selected.flatMap((a) => {
      const amt = sel[a.id] ?? "";
      let per = amt;
      if (split === "split") {
        const raw = toBaseUnits(amt, a.decimals);
        per = raw ? fromBaseUnits(raw / BigInt(recipients.length), a.decimals) : "";
      }
      return recipients.map((r) => ({ id: `${a.id}>${r.address}`, asset: a, recipient: r, amount: per, toChain: dest === "same" || dest === a.chain ? undefined : dest }));
    });
  }, [lines, recipients, selected, sel, split, dest]);

  const eachMult = !lines && split === "each" ? Math.max(1, recipients.length) : 1;
  const missingAmt = composed.length > 0 && composed.some((l) => !Number(l.amount));
  const overBal = selected.some((a) => isAmountOverBalance(sel[a.id] ?? "", a, eachMult));
  const blockReason = !recipients.length && !lines ? "Add who you're sending to" : !selected.length && !lines ? "Pick at least one token" : missingAmt ? "Enter an amount for each token" : overBal ? "One amount is more than you have" : null;
  const totalUsd = composed.reduce((s, l) => s + Number(l.amount || 0) * l.asset.priceUsd, 0);

  const build = useMutation({
    mutationFn: async () => {
      if (!w.account) throw new Error("Connect a wallet");
      const account = w.account;
      const allowance: AllowanceReader | undefined = w.isDemo ? undefined : (chainId, token, spender) =>
        readContract(config, { chainId: chainId as AppWagmiConfig["chains"][number]["id"], address: token, abi: erc20Abi, functionName: "allowance", args: [account, spender] });
      const p = await planSend(composed, account, createTargetResolver(), allowance);
      if (!p.batches.length) throw new Error(Object.values(p.errors)[0] ?? "Nothing to send");
      return p;
    },
    onSuccess: setPlan,
  });

  // A due scheduled payment the user just reviewed + signed → advance that schedule.
  const marked = useRef(false);
  useEffect(() => {
    if (runner.phase !== "done" || !fromSchedule || marked.current || w.isDemo) return;
    marked.current = true;
    const ids = new Set(fromSchedule.split(","));
    const tx = runner.lines.find((l) => l.hash && l.status === "success")?.hash;
    // Partly failed batch: only the legs that landed advance; a failed leg stays due. (Side effects stay out of the state updater.)
    const paid = paidLegIds(store.get(schedulesAtom), ids, { ok: runner.ok, lines: runner.lines });
    for (const s of store.get(schedulesAtom)) {
      // Synced reminder: tell the server this run was paid by the user (it never pays reminders itself).
      if (paid.has(s.id) && s.remoteId && s.mode === "reminder" && w.account) void api(w.account, `/api/schedules/${s.remoteId}`, { method: "PATCH", body: JSON.stringify({ action: "done", ...(tx ? { tx } : {}) }) }).catch(() => undefined);
    }
    const at = Date.now();
    setSchedules((all) => all.map((s) => (paid.has(s.id) ? markRun(s, at, tx) : s)));
  }, [runner.phase, runner.ok, runner.lines, fromSchedule, setSchedules, store, w.isDemo, w.account]);

  const exit = () => {
    setSel({});
    setScreen({ name: "home" });
  };

  if (runner.phase === "running") return <ExecStepper lines={runner.lines} modes={runner.modes} />;
  if (runner.phase === "done")
    return (
      <ResultView
        ok={runner.ok}
        lines={runner.lines}
        modes={runner.modes}
        confirmations={runner.confirmations}
        isDemo={w.isDemo}
        card={{ k: "send", target: null, usd: totalUsd > 0 ? totalUsd : null, count: composed.length }}
        onDone={exit}
        againLabel="Send to someone else"
        onAgain={() => { setSel({}); setScreen({ name: "home" }); }}
      />
    );
  if (plan)
    return (
      <ReviewPanel nativeUsd={Object.fromEntries(w.assets.filter((a) => a.isNative).map((a) => [a.chainId, a.priceUsd]))}
        key={String(plan.expiresAt)}
        mode="send"
        plan={plan}
        sig={sig}
        isDemo={w.isDemo}
        totalUsd={totalUsd} portfolioUsd={w.totalUsd} account={w.account} recipients={uniqRecipients(composed)} onRequote={() => build.mutate()} requoting={build.isPending}
        onBack={() => setPlan(null)}
        onConfirm={() => { const n = new Set(composed.map((l) => l.recipient.label)).size; void runner.run(plan.batches, `Sent ${fmtUsd(totalUsd)} to ${n} ${n === 1 ? "recipient" : "recipients"}`); }}
      />
    );

  return (
    <div className="space-y-3">
      <Steps steps={["Who & how much", "Review", "Confirm in wallet"]} current={0} />
      {note && <Notice tone="info">Grok drafted: {note.replace(/\.+$/, "")}. Check everything below.</Notice>}
      {lines ? (
        <Panel title={`Draft · ${lines.length} transfer${lines.length === 1 ? "" : "s"}`}>
          <ul className="divide-y divide-[var(--si-line)]">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center gap-2 p-3">
                <TokenLogo src={l.asset.logoUrl} symbol={l.asset.symbol} chain={l.asset.chain} address={l.asset.contractAddress} size={28} />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="truncate font-bold">→ {l.recipient.label} <span className="font-normal text-[var(--si-dim)]">{shortAddr(l.recipient.address)}</span></p>
                  <p className="text-[var(--si-dim)]">
                    {l.asset.symbol} on {CHAINS[l.asset.chain].short}
                    {l.toChain && <span className="text-[var(--si-cyan)]"> → receives on {CHAINS[l.toChain].name}</span>}
                  </p>
                </div>
                <AmountInput asset={l.asset} value={l.amount} onChange={(v) => setLines((ls) => ls!.map((x) => (x.id === l.id ? { ...x, amount: v } : x)))} />
                <button aria-label="Remove" onClick={() => setLines((ls) => ls!.filter((x) => x.id !== l.id))} className="px-1 text-[var(--si-dim)] hover:text-[var(--si-red)]"><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : (
        <>
          <Panel title="1 · Who are you sending to?">
            <div className="space-y-2 p-3">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addRecipient(); }}>
                <label htmlFor="rcpt" className="sr-only">Recipient</label>
                <input id="rcpt" value={rInput} onChange={(e) => setRInput(e.target.value)} placeholder="Address, ENS, @name or contact" className="h-10 min-w-0 flex-1 si-input px-2 font-mono text-sm outline-none focus:border-[var(--si-accent)]" autoComplete="off" />
                <Btn type="submit" size="sm" className="h-10" loading={rBusy}>Add</Btn>
              </form>
              {!recipients.length && !rError && <p className="text-[11px] text-[var(--si-dim)]">Paste an address or type a name, then tap Add. You can add several people.</p>}
              {rError && <p className="text-[11px] text-[var(--si-red)]" role="alert">{rError}</p>}
              <ul className="flex flex-wrap gap-1.5">
                {recipients.map((r) => (
                  <li key={r.address} className="flex items-center gap-1 border border-[var(--si-accent)]/40 px-2 py-1 text-[11px]">
                    {r.label}
                    <button aria-label={`Remove ${r.label}`} onClick={() => setRecipients((rs) => rs.filter((x) => x !== r))} className="inline-flex min-h-10 min-w-10 items-center justify-center text-[var(--si-dim)] hover:text-[var(--si-text)]"><X className="size-3.5" /></button>
                  </li>
                ))}
              </ul>
              {recipients.length > 1 && (
                <Segmented label="How to share it" value={split} onChange={setSplit} options={[{ value: "each", label: "Same amount to each" }, { value: "split", label: "Split total evenly" }]} />
              )}
              <DestChainSelect value={dest} onChange={setDest} />
            </div>
          </Panel>
          <Panel title={`2 · What and how much? (${selected.length})`}>
            {selected.length === 0 ? (
              <div className="space-y-2 p-3">
                <p className="text-xs text-[var(--si-dim)]">Pick the coin to send{recipients.length > 1 ? " to each" : ""}:</p>
                <CoinChips assets={w.assets} exclude={sel} onPick={(a) => setSel((s) => ({ ...s, [a.id]: "" }))} />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--si-line)]">
                {selected.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 p-3">
                    <TokenLogo src={a.logoUrl} symbol={a.symbol} chain={a.chain} address={a.contractAddress} size={28} />
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="flex items-center gap-1 font-bold">{a.symbol} <ChainBadge chain={a.chain} /></p>
                      <p className="si-num text-[var(--si-dim)]">You have {fmtAmount(a.balanceNum)}</p>
                    </div>
                    <AmountInput asset={a} value={sel[a.id] ?? ""} multiplier={eachMult} onChange={(v) => setSel((s) => ({ ...s, [a.id]: v }))} />
                  </li>
                ))}
                <li className="p-3"><details><summary className="cursor-pointer text-[11px] text-[var(--si-cyan)]">+ Add another coin</summary><div className="mt-2"><CoinChips assets={w.assets} exclude={sel} onPick={(a) => setSel((s) => ({ ...s, [a.id]: "" }))} /></div></details></li>
              </ul>
            )}
          </Panel>
        </>
      )}
      {composed.length > 0 && !fromSchedule && (
        <label className="flex cursor-pointer items-center gap-2 px-1 text-xs">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} className="accent-[var(--si-accent)]" />
          <span>Schedule this send for later (once or repeating) — nothing is sent now</span>
        </label>
      )}
      {repeat && composed.length > 0 && (
        <ScheduleComposer lines={composed} initial={schedule} isDemo={w.isDemo} account={w.account ?? undefined} assets={w.assets} onAddLines={(more) => setLines((ls) => [...(ls ?? composed), ...more])} saveId={SCHED_SAVE_ID} onSaved={() => { setRepeat(false); setSavedMsg("Schedule saved — nothing was sent. When it's due you'll get a ready-made payment to review and sign. Find it under Scheduled."); }} />
      )}
      {savedMsg && <Notice tone="ok">{savedMsg}</Notice>}
      {savedMsg && <PushNudge account={w.account ?? undefined} />}
      {build.error && <Notice tone="error">Couldn&apos;t prepare this send: {build.error.message}. {errFix(build.error) ?? "Check the amounts and try again."}</Notice>}
      {blockReason && <p className="px-1 text-center text-[11px] text-[var(--si-dim)]" aria-live="polite">{blockReason}</p>}
      <div className="si-dock sticky bottom-0 z-20 flex items-center gap-2">
        <Btn variant="ghost" className="h-14" onClick={exit}>Cancel</Btn>
        {({
          review: (
            <Btn size="lg" className="flex-1" reason={!composed.length ? "Add a recipient and an amount first." : blockReason} loading={build.isPending} onClick={() => build.mutate()}>
              Review {composed.length ? `· ${fmtUsd(totalUsd)}` : ""}
            </Btn>
          ),
          // Scheduling is ON: the main button saves the schedule. It must never fall through to the send-now flow.
          schedule: (
            <Btn size="lg" className="min-w-0 flex-1 whitespace-normal px-2 text-center leading-tight" onClick={() => { const b = document.getElementById(SCHED_SAVE_ID); b?.scrollIntoView({ block: "center", behavior: "smooth" }); b?.click(); }}>
              Save schedule
            </Btn>
          ),
          saved: (
            <Btn size="lg" className="flex-1" onClick={() => { setSel({}); setTab("scheduled"); setScreen({ name: "home" }); }}>
              Done · view Scheduled
            </Btn>
          ),
        })[dockMode({ repeat: repeat && composed.length > 0, saved: !!savedMsg })]}
      </div>
    </div>
  );
}

/** Your biggest holdings as tap-to-add chips, so a quick send can pick its coin without leaving the composer. */
function CoinChips({ assets, exclude, onPick }: { assets: TokenAsset[]; exclude: Record<string, string>; onPick: (a: TokenAsset) => void }) {
  const top = assets.filter((a) => a.balanceNum > 0 && !(a.id in exclude)).sort((a, b) => b.valueUsd - a.valueUsd).slice(0, 8);
  if (!top.length) return <p className="text-[11px] text-[var(--si-dim)]">No other coins with a balance.</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {top.map((a) => (
        <li key={a.id}>
          <button type="button" onClick={() => onPick(a)} className="flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--si-line)] px-2.5 text-xs hover:border-[var(--si-accent)]">
            <TokenLogo src={a.logoUrl} symbol={a.symbol} chain={a.chain} address={a.contractAddress} size={18} />
            <span className="font-bold">{a.symbol}</span><span className="text-[10px] text-[var(--si-dim)]">{CHAINS[a.chain].short} · {fmtUsd(a.valueUsd)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** True when entered amount × multiplier exceeds the asset's available rawBalance. */
export function isAmountOverBalance(value: string, asset: Pick<TokenAsset, "decimals" | "rawBalance">, multiplier = 1): boolean {
  const r = toBaseUnits(value, asset.decimals);
  if (r === null) return false;
  return r * BigInt(Math.max(1, multiplier)) > BigInt(asset.rawBalance);
}

export function AmountInput({ asset, value, onChange, dataSwapAmount, multiplier = 1 }: { asset: TokenAsset; value: string; onChange: (v: string) => void; dataSwapAmount?: boolean; multiplier?: number }) {
  const mult = Math.max(1, multiplier);
  const r = toBaseUnits(value, asset.decimals);
  const needed = r !== null ? r * BigInt(mult) : null;
  const over = needed !== null && needed > BigInt(asset.rawBalance);
  const noGas = !over && asset.isNative && needed !== null && needed > maxSendableRaw(asset);
  const maxForRow = () => (mult > 1 ? fromBaseUnits(maxSendableRaw(asset) / BigInt(mult), asset.decimals) : maxSendable(asset));
  return (
    <div className="si-input flex w-36 items-center">
      <input
        inputMode="decimal"
        data-swap-amount={dataSwapAmount || undefined}
        aria-label={`${asset.symbol} amount`}
        value={value}
        onChange={(e) => isValidAmountInput(e.target.value) && onChange(clampDecimals(e.target.value, asset.decimals))}
        aria-invalid={over || undefined}
        title={over ? "More than you have" : noGas ? "Leave a little for the network fee" : undefined}
        className={cn("si-num h-9 min-w-0 flex-1 bg-transparent px-2 text-right text-sm outline-none", over && "text-[var(--si-red)]", noGas && "text-[var(--si-amber)]")}
        placeholder="0.0"
      />
      <button
        type="button"
        onClick={() => onChange(maxForRow())}
        aria-label={`Use max ${asset.symbol}${asset.isNative ? " (keeps a little for gas)" : ""}`}
        title={asset.isNative ? "Max minus a small gas reserve" : "Use full balance"}
        className="si-focus inline-flex min-h-10 min-w-10 items-center justify-center rounded px-1.5 text-[10px] font-bold uppercase text-[var(--si-accent)]"
      >
        Max
      </button>
      {(over || noGas) && <span className="sr-only" role="alert">{over ? "More than you have" : "Leave a little for the network fee"}</span>}
    </div>
  );
}

export function newLineId() {
  return uid();
}

function uniqRecipients(lines: TransferLine[]): ResolvedRecipient[] {
  const m = new Map<string, ResolvedRecipient>();
  for (const l of lines) m.set(l.recipient.address.toLowerCase(), l.recipient);
  return [...m.values()];
}
