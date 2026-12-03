"use client";
import { priceRisks } from "@/features/app/lib/risk";

import type { LaunchCard } from "@/features/app/lib/launch";
import type { ChainKey } from "@/features/app/lib/chains";
import { useEffect, useMemo, useState } from "react";
import { useAtomValue } from "jotai";
import { addressBookAtom, historyAtom } from "@/features/app/state/atoms";
import { assessRecipient, buildSafetyContext, recipientWarnings } from "@/features/app/lib/recipient-safety";
import { whatWillHappen } from "@/features/app/lib/what-happens";
import { selectActivityItems, type ActivityItem } from "@/features/app/lib/activity";
import { LARGE_SHARE, portfolioShare } from "@/features/app/lib/amounts";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import type { ResolvedRecipient , ExecLine , Address } from "@/features/app/lib/types";
import { formatUnits } from "viem";
import dynamic from "next/dynamic";
import { useMutation, useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { CHAINS, chainById, txUrl } from "@/features/app/lib/chains";
import { fmtUsd, shortAddr } from "@/features/app/lib/format";
import type { ChainBatch } from "@/features/app/lib/calls";
import type { Plan, RouteInfo } from "@/features/app/lib/plan";
import type { SignaturePlan, UiMode } from "@/features/app/lib/executor";
import { Check, X } from "lucide-react";
import { Btn, ChainBadge, Hint, Notice, Panel, Spinner, Steps, SuccessMark, TokenLogo } from "@/features/app/components/ui";
import { RouteArcs } from "@/features/app/components/hud";
import { useSimulation } from "@/features/app/hooks/use-simulation";
import { NATIVE, type SimResult } from "@/features/app/lib/simulate";
import { gasLabel, type GasMode } from "@/features/app/lib/gas";

const ShareSheet = dynamic(() => import("@/features/app/components/share-sheet").then((m) => m.ShareSheet), { ssr: false });

const RocketLaunch = dynamic(() => import("@/features/app/components/rocket-launch").then((m) => m.RocketLaunch), { ssr: false });

function eta(sec: number) {
  if (!sec) return "instant";
  return sec < 90 ? `~${Math.round(sec)}s` : `~${Math.round(sec / 60)}m`;
}

export function RouteTable({ routes }: { routes: RouteInfo[] }) {
  if (!routes.length) return null;
  return (
    <ul className="divide-y divide-[var(--si-line)] overflow-hidden rounded-[var(--si-radius-sm)] border border-[var(--si-line)] bg-[rgba(4,10,24,.35)]">
      {routes.map((r) => (
        <li key={r.id} className="p-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <ChainBadge chain={r.fromChain} />
            {r.crossChain && (
              <>
                <span className="si-arc mx-0.5 h-px w-6 border-t border-dashed border-[var(--si-cyan)]" aria-label="bridges to" />
                <ChainBadge chain={r.toChain} />
              </>
            )}
            <span className="ml-auto text-[10px] uppercase tracking-wider text-[var(--si-dim)]">via {r.tool}</span>
          </div>
          <p className="mt-1 font-bold">{r.label}</p>
          <dl className="si-num mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-[var(--si-muted)] sm:grid-cols-4">
            <div><dt className="inline text-[var(--si-dim)]">You get ~</dt><dd className="inline-flex items-center gap-1 align-middle text-white"><TokenLogo src={r.toLogo} symbol={r.toSymbol} chain={r.toChain} address={r.toAddress} size={14} badge={false} />{Number(r.toAmount).toPrecision(6).replace(/\.?0+$/, "")} {r.toSymbol}</dd></div>
            <div><dt className="inline text-[var(--si-dim)]">At least </dt><dd className="inline">{Number(r.toAmountMin).toPrecision(5)}</dd></div>
            <div><dt className="inline text-[var(--si-dim)]">Fees </dt><dd className="inline">{fmtUsd(r.gasUsd + r.feeUsd + r.appFeeUsd)}{r.appFeePct ? ` (incl. ${r.appFeePct.toFixed(2)}% app fee)` : ""}</dd></div>
            <div><dt className="inline text-[var(--si-dim)]">Takes </dt><dd className="inline">{eta(r.etaSec)}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** What the wallet will do with this chain's steps, in plain words (never claims more than the route guarantees). */
export function sigNote(mode: SignaturePlan["perChain"][number]["mode"], calls: number): string {
  if (calls <= 1) return "single step";
  if (mode === "smart" || mode === "atomic") return "all at once, one signature";
  if (mode === "multicall") return "one transaction";
  if (mode === "batch") return "one confirmation, sent in order";
  return "one by one — your wallet can't bundle these";
}

export function SignatureSummary({ batches, sig, isDemo }: { batches: ChainBatch[]; sig: SignaturePlan | null; isDemo: boolean }) {
  return (
    <div className="rounded-xl border-[length:var(--si-hair)] border-solid border-[var(--si-cyan)]/50 bg-[var(--si-cyan)]/[.05] p-3.5 shadow-[inset_0_0_24px_-12px_rgba(127,220,255,.5)]">
      <p className="si-display text-xs font-bold text-[var(--si-accent)]" aria-live="polite">
        {sig ? `${sig.total} wallet confirmation${sig.total === 1 ? "" : "s"}` : (<span className="flex items-center gap-2"><Spinner /> Checking wallet capabilities…</span>)}
      </p>
      <ul className="mt-2 space-y-1 text-[11px]">
        {batches.map((b) => {
          const p = sig?.perChain.find((x) => x.chainId === b.chainId);
          return (
            <li key={b.chainId} className="flex items-center gap-2">
              <ChainBadge chain={b.chain} />
              <span className="text-[var(--si-muted)]">{b.calls.length} step{b.calls.length > 1 ? "s" : ""}</span>
              <span className="ml-auto text-right">
                {p ? (
                  <>
                    <b>{p.signatures}</b> tap{p.signatures === 1 ? "" : "s"} · {sigNote(p.mode, p.calls)}
                    {p.gasless && <span className="ml-1 text-[var(--si-accent)]">· {p.gasMode === "erc20" ? "network fee paid in USDC" : "no network fee for you"}</span>}
                  </>
                ) : "…"}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[10px] text-[var(--si-dim)]"><Hint term="signature">What&apos;s a confirmation?</Hint></p>
      {isDemo && <p className="mt-2 text-[10px] text-[var(--si-amber)]">Demo mode: nothing will be signed or sent.</p>}
    </div>
  );
}

export function ReviewPanel(props: {
  mode: "send" | "swap";
  plan: Plan;
  sig: SignaturePlan | null;
  isDemo: boolean;
  totalUsd?: number;
  /** Whole-portfolio value — large shares need an extra confirmation. */
  portfolioUsd: number;
  account?: string;
  /** Resolved recipients (sends). Swaps pay the user's own wallet. */
  recipients?: ResolvedRecipient[];
  onBack: () => void;
  onConfirm: () => void;
  onRequote?: () => void;
  requoting?: boolean;
  /** Native token USD price per chainId, for fee estimates. */
  nativeUsd?: Record<number, number>;
}) {
  const { plan, sig } = props;
  const [ok, setOk] = useState(false);
  const [okLarge, setOkLarge] = useState(false);
  const history = useAtomValue(historyAtom);
  const book = useAtomValue(addressBookAtom);
  const now = useNow(plan.expiresAt ? 1000 : 0);
  const expired = plan.expiresAt !== null && now >= plan.expiresAt;
  const secsLeft = plan.expiresAt ? Math.max(0, Math.ceil((plan.expiresAt - now) / 1000)) : null;
  // Total is what will actually move — skipped lines are excluded.
  const totalUsd = plan.batches.reduce((s, b) => s + b.calls.reduce((t, c) => t + (c.kind === "approve" ? 0 : c.valueUsd), 0), 0) || (props.totalUsd ?? 0);
  const share = portfolioShare(totalUsd, props.portfolioUsd);
  const large = share >= LARGE_SHARE;
  // Public onchain activity (same query the History tab uses): folded in when it has loaded; the check never waits for it.
  const activity = useQuery({
    queryKey: ["activity", props.account?.toLowerCase()],
    enabled: !!props.account && !props.isDemo && props.mode === "send",
    staleTime: 120_000,
    retry: false,
    queryFn: async () => {
      const r = await fetch(`/api/activity?address=${props.account}`, { cache: "no-store" });
      if (!r.ok) throw new Error("activity unavailable");
      return (await r.json()) as { items: ActivityItem[]; sources?: Record<string, boolean> };
    },
    // The History tab caches the whole response under this same key; only the list is wanted here.
    select: selectActivityItems,
  });
  const checks = useMemo(() => {
    const ctx = buildSafetyContext({ history, book, activity: activity.data ?? null });
    return (props.recipients ?? []).map((r) => { const c = assessRecipient(r.address, ctx, props.account); return { r, c, warnings: recipientWarnings(c, r.label) }; });
  }, [history, book, activity.data, props.recipients, props.account]);
  // Warnings never block Confirm; each can be dismissed for this send only.
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const extraNative = plan.batches.flatMap((b) => b.calls.filter((c) => c.extraNative).map((c) => ({ chain: b.chain, v: c.extraNative! })));
  const sim = useSimulation(plan.batches, props.account as Address | undefined, !props.isDemo, plan.expiresAt);
  const simBlocked = !props.isDemo && (sim.isPending || !!sim.data?.some((r) => r.blocked));
  const simWarn = !!sim.data?.some((r) => r.flags.some((f) => f.level === "warn"));
  const [okSim, setOkSim] = useState(false);
  const priceFlags = useMemo(() => priceRisks(plan.routes), [plan.routes]);
  const priceBlocked = priceFlags.some((f) => f.level === "block");
  const confirmReason = priceBlocked ? "The price moved too much — tap Re-quote." : expired ? "This quote expired — tap Re-quote." : simBlocked ? "Blocked by the safety check — see the warning above." : !sig || !plan.batches.length ? "Still preparing… one moment." : !ok ? "Tick “I checked who gets it and how much” above first." : large && !okLarge ? "Tick “Yes, move …% of my portfolio” above first." : simWarn && !okSim ? "Acknowledge the safety warning above first." : "Not ready yet.";
  const canConfirm = !priceBlocked && ok && (!large || okLarge) && (!simWarn || okSim) && !simBlocked && !expired && !!sig && plan.batches.length > 0;
  const callCount = plan.batches.reduce((s, b) => s + b.calls.length, 0);
  const explain = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "review",
          signatures: sig?.total,
          lines: plan.batches.flatMap((b) => b.calls.map((c) => ({ label: c.label, chain: b.chain, kind: c.kind }))).slice(0, 60),
        }),
      });
      if (!r.ok) throw new Error("Explain unavailable");
      return (await r.json()) as { text: string; source: string };
    },
  });
  const errors = Object.values(plan.errors);
  const routeFeesUsd = plan.routes.reduce((t, r) => t + r.gasUsd + r.feeUsd + r.appFeeUsd, 0);
  const simGasUsd = (sim.data ?? []).reduce((t, r) => {
    const p = props.nativeUsd?.[r.chainId];
    return t + (p && r.feeWei ? Number(formatUnits(r.feeWei, 18)) * p : 0);
  }, 0);
  const feesUsd = routeFeesUsd + simGasUsd;
  const approvals = plan.batches.reduce((t, b) => t + b.calls.filter((c) => c.kind === "approve").length, 0);
  const chainNames = [...new Set(plan.batches.map((b) => CHAINS[b.chain].name))];
  const recips = props.recipients ?? [];
  const what = whatWillHappen({ mode: props.mode, batches: plan.batches, totalUsd, signatures: sig?.total ?? null, recipientCount: recips.length });

  return (
    <div className="space-y-3">
      <Steps steps={props.mode === "send" ? ["Who & how much", "Review", "Confirm in wallet"] : ["Pick tokens", "Review", "Confirm in wallet"]} current={1} />
      <Panel title="Review before you send">
        <div className="space-y-4 p-4">
          <div>
            <p className="si-tele">WHAT WILL HAPPEN</p>
            <p className="mt-1 text-sm font-bold text-white">{what}</p>
          </div>
          <dl className="si-num grid grid-cols-2 gap-2 text-xs" aria-label="Cost summary">
            <div className="rounded-lg border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.35)] p-2">
              <dt className="text-[10px] uppercase tracking-wider text-[var(--si-dim)]">{props.mode === "send" ? "Amount sent" : "Amount swapped"}</dt>
              <dd className="si-display si-metal text-2xl font-black tracking-[0.04em]">{fmtUsd(totalUsd)}</dd>
              {share > 0.01 && <dd className={cn("text-[10px]", large ? "font-bold text-[var(--si-amber)]" : "text-[var(--si-dim)]")}>{Math.round(share * 100)}% of your portfolio</dd>}
            </div>
            <div className="rounded-lg border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.35)] p-2">
              <dt className="text-[10px] uppercase tracking-wider text-[var(--si-dim)]"><Hint term="gas">Est. fees</Hint></dt>
              <dd className="text-lg font-bold">{props.isDemo ? "none (demo)" : sim.isPending && !routeFeesUsd ? "checking…" : feesUsd < 0.01 ? "< $0.01" : `~${fmtUsd(feesUsd)}`}</dd>
              <dd className="text-[10px] text-[var(--si-dim)]">Total ≈ {fmtUsd(totalUsd + (props.isDemo ? 0 : feesUsd))}</dd>
            </div>
          </dl>
          <p className="text-[11px] text-[var(--si-muted)]">
            On <Hint term="chain">{chainNames.join(", ")}</Hint> · {callCount} step{callCount === 1 ? "" : "s"}
            {approvals > 0 && <> · includes {approvals} <Hint term="approval">approval{approvals === 1 ? "" : "s"}</Hint></>}
          </p>
          {plan.routes.some((r) => r.crossChain) && (
            <div className="rounded-xl border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.4)] px-2 pt-1">
              <p className="si-tele px-1 pt-1">ROUTE TELEMETRY · LIVE</p>
              <RouteArcs legs={plan.routes.filter((r) => r.crossChain).map((r) => ({ from: r.fromChain, to: r.toChain }))} />
            </div>
          )}
          {priceFlags.filter((f) => f.level !== "info").map((f) => <Notice key={f.code + f.callId} tone={f.level === "block" ? "error" : "warn"}>{f.message}</Notice>)}
          {checks.length > 0 && (
            <section aria-label="Recipients">
              <p className="si-tele mb-1">WHO GETS IT · CHECK THE ADDRESS{activity.isFetching ? " · checking onchain history…" : activity.data ? " · onchain history checked" : ""}</p>
              <ul className="space-y-1.5">
                {checks.map(({ r, c, warnings }) => {
                  const shown = warnings.filter((w) => !dismissed.has(w.key));
                  const worst = shown.some((w) => w.level === "alert") ? "alert" : shown.some((w) => w.level === "warn") ? "warn" : null;
                  return (
                    <li key={c.address} className={cn("rounded-lg border-[length:var(--si-hair)] border-solid p-2 text-[11px]", worst === "alert" ? "border-[var(--si-red)] bg-[var(--si-red)]/10" : worst === "warn" ? "border-[var(--si-amber)]/70 bg-[var(--si-amber)]/10" : "border-[var(--si-line)] bg-[rgba(4,10,24,.35)]")}>
                      <p className="flex flex-wrap items-center gap-1.5">
                        <b className="text-white">{r.label}</b>
                        <span className="rounded bg-white/5 px-1 text-[10px] uppercase tracking-wider text-[var(--si-dim)]">{r.source === "ens" ? "ENS" : r.source === "farcaster" ? `Farcaster${r.fid ? ` · fid ${r.fid}` : ""}` : r.source === "addressBook" ? "Contact" : r.source === "basename" ? "Basename" : "Address"}</span>
                        {c.flags.includes("new") && <span className="rounded bg-[var(--si-amber)]/15 px-1 text-[10px] font-bold uppercase text-[var(--si-amber)]">First time</span>}
                        {c.flags.includes("self") && <span className="rounded bg-white/10 px-1 text-[10px] font-bold uppercase">Your wallet</span>}
                      </p>
                      <p className="si-num mt-1 break-all font-mono text-[11px] leading-snug text-[var(--si-text)]" aria-label={`Address ${c.checksum.split("").join(" ")}`}>{c.checksum}</p>
                      {shown.map((w) => (
                        <p key={w.key} role={w.level === "alert" ? "alert" : "status"} className={cn("mt-1.5 flex items-start gap-2 leading-snug", w.level === "alert" ? "font-bold text-[var(--si-red)]" : w.level === "warn" ? "text-[var(--si-amber)]" : "text-[var(--si-muted)]")}>
                          <span className="min-w-0 flex-1">{w.text}</span>
                          <button type="button" className="shrink-0 rounded border border-current px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-90 hover:opacity-100" onClick={() => setDismissed((d) => new Set(d).add(w.key))} aria-label={`Dismiss this warning about ${r.label}`}>Dismiss</button>
                        </p>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <RouteTable routes={plan.routes} />
          {plan.routes.length > 0 && (
            <p className="text-[10px] text-[var(--si-dim)]">
              Routed through the verified LI.FI router {shortAddr(LIFI_DIAMOND[plan.batches[0]?.chainId] ?? "", 4)}. Approvals are for the exact amount, never unlimited.
              {secsLeft !== null && !expired && <> Price held for <span className="si-num">{secsLeft}s</span>.</>}
            </p>
          )}
          {extraNative.length > 0 && (
            <Notice tone="warn">Extra bridge fee (paid in the network&apos;s own coin): {extraNative.map((x) => `${Number(formatUnits(x.v, 18)).toPrecision(3)} ${CHAINS[x.chain].native.symbol}`).join(", ")}</Notice>
          )}
          {expired && (
            <div role="alert" className="flex items-center gap-2 rounded-lg border-[length:var(--si-hair)] border-solid border-[var(--si-amber)]/60 bg-[var(--si-amber)]/10 p-2 text-xs">
              <span className="flex-1">Prices may have changed since this quote. Refresh to get the current price before you confirm.</span>
              {props.onRequote && <Btn size="sm" variant="cyan" loading={props.requoting} onClick={props.onRequote}>Refresh prices</Btn>}
            </div>
          )}
          <details className="text-[11px]">
            <summary className="si-focus cursor-pointer text-[var(--si-dim)]">Show every step ({callCount})</summary>
          <ul className="mt-1 space-y-1">
            {plan.batches.flatMap((b) =>
              b.calls.map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-[11px]">
                  <span className={cn("w-14 shrink-0 text-[10px] font-bold uppercase", c.kind === "approve" ? "text-[var(--si-amber)]" : c.kind === "bridge" ? "text-[var(--si-cyan)]" : "text-[var(--si-dim)]")}>{KIND[c.kind] ?? c.kind}</span>
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  <span className="text-[10px] text-[var(--si-dim)]">{CHAINS[b.chain].short}</span>
                </li>
              )),
            )}
          </ul>
          </details>
          {errors.length > 0 && <Notice tone="warn">Left out (won&apos;t be sent): {Array.from(new Set(errors)).join(" · ")}</Notice>}
          <SimulationPanel isDemo={props.isDemo} loading={sim.isPending && !props.isDemo} error={sim.error ? "Couldn't run the safety check — try again" : null} results={sim.data ?? []} onRetry={() => sim.refetch()} nativeUsd={props.nativeUsd} gasModes={Object.fromEntries((sig?.perChain ?? []).map((c) => [c.chainId, c.gasMode ?? "native"]))} />
          <SignatureSummary batches={plan.batches} sig={sig} isDemo={props.isDemo} />
          <div>
            <Btn size="sm" variant="ghost" onClick={() => explain.mutate()} loading={explain.isPending}>
              Explain this with Grok
            </Btn>
            {explain.data && <pre className="mt-1 whitespace-pre-wrap border-l-2 border-[var(--si-cyan)]/60 pl-2 font-sans text-xs text-[var(--si-text)]">{explain.data.text}</pre>}
            {explain.error && <p className="text-[11px] text-[var(--si-red)]">{explain.error.message}</p>}
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-xs">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 accent-[var(--si-accent)]" />
            <span>I checked who gets it and how much. Crypto transfers can&apos;t be reversed.</span>
          </label>
          {large && (
            <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--si-amber)]">
              <input type="checkbox" checked={okLarge} onChange={(e) => setOkLarge(e.target.checked)} className="mt-0.5 accent-[var(--si-amber)]" />
              <span>Yes, move {Math.round(share * 100)}% of my portfolio.</span>
            </label>
          )}
          {simWarn && !simBlocked && (
            <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--si-amber)]">
              <input type="checkbox" checked={okSim} onChange={(e) => setOkSim(e.target.checked)} className="mt-0.5 accent-[var(--si-amber)]" />
              <span>I read the warnings in the safety check above.</span>
            </label>
          )}
        </div>
      </Panel>
      {!ok && !expired && !simBlocked && !priceBlocked && <p className="px-1 text-center text-[11px] text-[var(--si-dim)]">Tick the box above to continue. Your wallet will still ask you to approve.</p>}
      <div className="si-safe-bottom si-dock sticky bottom-0 z-20 flex gap-2 py-2">
        <Btn variant="ghost" onClick={props.onBack}>Edit</Btn>
        <Btn size="lg" className="flex-1" reason={canConfirm ? null : confirmReason} onClick={props.onConfirm}>
          {props.isDemo ? "Try it (demo)" : simBlocked && sim.isPending ? "Safety check…" : simBlocked ? "Blocked by safety check" : "Confirm in wallet"} · {sig ? `${sig.total} tap${sig.total === 1 ? "" : "s"}` : "…"}
        </Btn>
      </div>
    </div>
  );
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!intervalMs) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const STATUS: Record<ExecLine["status"], string> = { queued: "Waiting", signing: "Approve in your wallet", pending: "Processing on the network", success: "Done", error: "Didn't go through" };
const KIND: Record<string, string> = { approve: "allow", bridge: "move", swap: "swap", transfer: "send" };

export function ExecStepper({ lines, modes }: { lines: ExecLine[]; modes: Record<number, UiMode> }) {
  const done = lines.filter((l) => l.status === "success" || l.status === "error").length;
  return (
    <Panel title={done === lines.length ? `Finished · ${done} of ${lines.length}` : `In progress · ${done} of ${lines.length} done`}>
      <div className="h-1 bg-white/5"><div className="h-full bg-[var(--si-accent)] shadow-[0_0_10px_rgba(127,220,255,.7)] transition-[width] duration-500 ease-out" style={{ width: `${(done / Math.max(lines.length, 1)) * 100}%` }} /></div>
      <ol className="divide-y divide-[var(--si-line)]" aria-live="polite">
        {lines.map((l, i) => {
          const chainId = CHAINS[l.chain].id;
          return (
            <li key={l.id} className={cn("flex items-center gap-2 px-3 py-2 text-xs", l.status === "success" && "si-step-ok")}>
              <span key={l.status} className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold",
                (l.status === "success" || l.status === "error") && "si-pop",
                l.status === "success" ? "border-[var(--si-ok)] text-[var(--si-ok)]" : l.status === "error" ? "border-[var(--si-red)] text-[var(--si-red)]" : "border-[var(--si-line)] text-[var(--si-dim)]")}>
                {l.status === "success" ? <Check className="size-3" strokeWidth={3} /> : l.status === "error" ? <X className="size-3" strokeWidth={3} /> : l.status === "queued" ? i + 1 : <Spinner className="size-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{l.label}</span>
                <span className="text-[10px] text-[var(--si-dim)]">
                  {CHAINS[l.chain].name} · {modes[chainId] === "atomic" ? "together" : modes[chainId] === "batch" ? "one confirmation" : modes[chainId] === "sequential" ? "one by one" : "…"} · {STATUS[l.status]}
                  {l.error && <span className="text-[var(--si-red)]"> — {l.error}</span>}
                  {l.error && l.errorHint && <span className="block text-[11px] text-[var(--si-muted)]">What to do: {l.errorHint}</span>}
                  {l.bridgeStatus && <BridgeTag l={l} />}
                </span>
              </span>
              {l.hash && (
                <a className="text-[10px] text-[var(--si-cyan)] underline" href={txUrl(l.chain, l.hash)} target="_blank" rel="noreferrer">receipt</a>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function BridgeTag({ l }: { l: ExecLine }) {
  const dest = l.bridge ? chainById(l.bridge.toChainId) : undefined;
  const name = dest?.name ?? "the destination chain";
  const TEXT: Partial<Record<NonNullable<ExecLine["bridgeStatus"]>, string>> = {
    DONE: `arrived on ${name}`,
    FAILED: "bridge failed",
    REFUNDED: "bridge refunded to you",
    PARTIAL: `arrived on ${name} as a different token`,
    UNKNOWN: "still settling. Check the receipt later",
  };
  const text = TEXT[l.bridgeStatus ?? "PENDING"] ?? `bridging to ${name}…`;
  const tone = l.bridgeStatus === "DONE" ? "text-[var(--si-ok)]" : l.bridgeStatus === "FAILED" ? "text-[var(--si-red)]" : l.bridgeStatus === "REFUNDED" || l.bridgeStatus === "PARTIAL" ? "text-[var(--si-amber,#f5b942)]" : "text-[var(--si-cyan)]";
  return (
    <span className={cn("ml-1", tone)}>
      · {text}
      {l.receivingTx && dest && (
        <a className="ml-1 underline" href={txUrl(dest.key, l.receivingTx)} target="_blank" rel="noreferrer">arrival receipt</a>
      )}
    </span>
  );
}

export function ResultView(props: {
  ok: boolean;
  lines: ExecLine[];
  modes: Record<number, UiMode>;
  /** wallet prompts this run actually used */
  confirmations?: number | null;
  isDemo: boolean;
  /** Launch card data; usd is only put on the card if the user ticks "show amount". */
  card?: Omit<LaunchCard, "chains" | "count"> & { count?: number };
  onDone: () => void;
  /** Optional next steps on the success screen. */
  onAgain?: () => void;
  againLabel?: string;
  onSchedule?: () => void;
}) {
  const [launched, setLaunched] = useState(false);
  const [sharing, setSharing] = useState(false);
  const succeeded = props.lines.filter((l) => l.status === "success").length;
  // Demo results are only shareable in the ?fcsim=1 QA mode (screenshots); real results always.
  const [sim] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fcsim") === "1");
  const canShare = props.ok && (!props.isDemo || sim);
  const card: LaunchCard = { k: props.card?.k ?? "send", target: props.card?.target ?? null, usd: props.card?.usd ?? null, from: props.card?.from, dest: props.card?.dest, ta: props.card?.ta, sg: props.confirmations ?? null, count: props.card?.count ?? Math.max(succeeded, 1), chains: [...new Set(props.lines.map((l) => l.chain))] as ChainKey[] };
  return (
    <div className="space-y-3">
      {props.ok && !launched && <RocketLaunch count={Math.max(succeeded, 1)} chains={Array.from(new Set(props.lines.map((l) => l.chain)))} isSuccess onComplete={() => setLaunched(true)} />}
      <div className="si-rise text-center">
        {props.ok && <SuccessMark />}
        <p className={cn("si-display si-metal text-3xl font-black", props.ok ? "text-[var(--si-accent)]" : "text-[var(--si-amber)]")}>{props.ok ? "FULL SENT." : succeeded ? "PARTLY SENT" : "NOT SENT"}</p>
        <p className="mt-1 text-xs text-[var(--si-muted)]">
          {props.ok ? `All ${props.lines.length} step${props.lines.length === 1 ? "" : "s"} went through` : `${succeeded} of ${props.lines.length} steps went through`}{props.isDemo ? " (demo — nothing real moved)" : ""}
        </p>
        {!props.ok && <p className="mx-auto mt-2 max-w-sm text-[11px] text-[var(--si-amber)]">{succeeded ? "Some steps finished and can't be undone. Anything that failed stayed in your wallet — check the list below and try those again." : "Nothing left your wallet. Go back and try again — common causes are a declined wallet pop-up or not enough for the network fee."}</p>}
      </div>
      <ExecStepper lines={props.lines} modes={props.modes} />
      {props.ok && (
        <section aria-label="What next" className="rounded-xl border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.35)] p-3 text-[11px] text-[var(--si-muted)]">
          <p className="si-tele mb-1">WHAT&apos;S NEXT</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {props.lines.some((l) => l.bridgeStatus && l.bridgeStatus !== "DONE") && <li>Cross-chain moves can take a few minutes to arrive — keep this screen open to watch, or check the receipt later.</li>}
            {!props.isDemo && <li>Tap <b>receipt</b> next to any step to see it on the public block explorer.</li>}
            {props.onAgain && <li><button type="button" className="underline" onClick={props.onAgain}>{props.againLabel ?? "Do another"}</button></li>}
            {props.onSchedule && <li><button type="button" className="underline" onClick={props.onSchedule}>Repeat this on a schedule</button></li>}
          </ul>
        </section>
      )}
      <div className="flex gap-2">
        {canShare && <Btn variant="cyan" className="flex-1" onClick={() => setSharing(true)}>Share</Btn>}
        <Btn variant="outline" className="flex-1" onClick={props.onDone}>Back to wallet</Btn>
      </div>
      {sharing && <ShareSheet card={card} onClose={() => setSharing(false)} />}
    </div>
  );
}

/** Pre-sign simulation: predicted balance changes per chain + risk flags. Any block-level flag disables confirm. */
function SimulationPanel(props: { isDemo: boolean; loading: boolean; error: string | null; results: SimResult[]; onRetry: () => void; nativeUsd?: Record<number, number>; gasModes: Record<number, GasMode> }) {
  if (props.isDemo) return <p className="si-tele">SAFETY CHECK · demo mode — nothing is checked or signed</p>;
  return (
    <section aria-label="Simulation" aria-live="polite" className="rounded-xl border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.4)] p-2">
      <p className="si-tele mb-1 flex items-center gap-2">SAFETY CHECK {props.loading && <Spinner />}</p>
      {props.loading && <p className="text-[11px] text-[var(--si-dim)]">Test-running every step so you see the result before anything moves…</p>}
      {props.error && (
        <p className="text-[11px] text-[var(--si-red)]">{props.error} <button type="button" className="underline" onClick={props.onRetry}>Retry</button></p>
      )}
      {props.results.map((r) => {
        const chain = chainById(r.chainId);
        return (
          <div key={r.chainId} className="mt-1.5 text-[11px]">
            <p className="flex items-center gap-1.5 text-[var(--si-dim)]">
              {chain && <ChainBadge chain={chain.key} />}
              <span>{r.method === "simulateV1" ? "Whole transaction test-run" : r.method === "eth_call" ? "Each step test-run" : "Couldn't test-run here"}</span>
              {r.blocked ? <X className="size-3 text-[var(--si-red)]" aria-label="Blocked" /> : <Check className="size-3 text-[var(--si-ok)]" aria-label="Passed" />}
            </p>
            {!r.blocked && r.method !== "unavailable" && (
              <p className="si-num mt-0.5 pl-1 text-[var(--si-dim)]">{gasLabel(r.feeWei, chain ? CHAINS[chain.key].native.symbol : "ETH", props.nativeUsd?.[r.chainId], props.gasModes[r.chainId] ?? "native")}</p>
            )}
            {r.deltas.length > 0 && (
              <ul className="mt-0.5 space-y-0.5 pl-1">
                {r.deltas.map((d) => (
                  <li key={d.token} className="si-num flex justify-between">
                    <span>{d.token === NATIVE ? (chain ? CHAINS[chain.key].native.symbol : "native") : d.symbol}</span>
                    <span className={d.diff < 0n ? "text-[var(--si-amber)]" : "text-[var(--si-ok)]"}>{d.diff > 0n ? "+" : ""}{Number(formatUnits(d.diff, d.decimals)).toLocaleString(undefined, { maximumSignificantDigits: 6 })}</span>
                  </li>
                ))}
              </ul>
            )}
            {r.flags.filter((f) => f.level !== "info" || f.code.startsWith("recipient")).map((f, i) => (
              <p key={i} role={f.level === "block" ? "alert" : undefined} className={cn("mt-0.5", f.level === "block" ? "font-bold text-[var(--si-red)]" : f.level === "warn" ? "text-[var(--si-amber)]" : "text-[var(--si-dim)]")}>
                {f.level === "block" ? "Blocked: " : f.level === "warn" ? "Heads up: " : ""}{f.message}
              </p>
            ))}
          </div>
        );
      })}
    </section>
  );
}
