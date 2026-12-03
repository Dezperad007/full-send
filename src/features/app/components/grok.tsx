"use client";
import { isScam } from "@/features/app/lib/risk";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { ShieldCheck, Sparkles } from "lucide-react";
import { Btn, Notice, Panel, Skeleton } from "@/features/app/components/ui";
import { useAppStatus } from "@/features/app/hooks/use-app-status";
import { useIntentRunner } from "@/features/app/hooks/use-intent-runner";
import type { WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import type { CommandResponse } from "@/features/app/lib/intent";
import { useAtomValue } from "jotai";
import { addressBookAtom } from "@/features/app/state/atoms";
import { HScroll } from "@/features/app/components/h-scroll";

const EXAMPLES = [
  "send $5 of USDC to vitalik.eth",
  "swap all my dust under $5 to USDC on base",
  "send 0.01 ETH from base to dwr.eth on arbitrum",
  "consolidate everything into USDC on base",
];

function digest(w: WalletAssets) {
  return w.assets.filter((a) => !isScam(a)).slice(0, 80).map((a) => ({ symbol: a.symbol, chain: a.chain, balance: a.balanceNum, valueUsd: a.valueUsd }));
}

export function GrokBadge({ ai }: { ai: boolean | undefined }) {
  return (
    <span className={cn("rounded-full border px-2 py-px font-mono text-[10px] font-semibold uppercase tracking-[.14em]", ai ? "si-holo border-[var(--si-violet)]/50 text-[var(--si-violet)]" : "border-[var(--si-line)] text-[var(--si-dim)]")}>
      {ai ? "Grok" : "Local parser"}
    </span>
  );
}

const userTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; } };

export function CommandBar({ w }: { w: WalletAssets }) {
  const status = useAppStatus();
  const contacts = useAtomValue(addressBookAtom);
  const runIntent = useIntentRunner(w.assets);
  const [text, setText] = useState("");
  const [problems, setProblems] = useState<string[]>([]);

  const m = useMutation({
    mutationFn: async (command: string) => {
      const r = await fetch("/api/ai/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ command, tz: userTz(), portfolio: digest(w), contacts: contacts.map((c) => c.label) }),
      });
      const j = (await r.json().catch(() => ({}))) as CommandResponse & { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Command failed");
      return j;
    },
    onSuccess: async (res) => {
      const p = [...res.intent.warnings, ...(await runIntent(res.intent))];
      setProblems(p);
    },
  });

  return (
    <Panel title={<span className="flex items-center gap-2">Command <GrokBadge ai={status.data?.ai} /></span>}>
      <form
        className="space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim().length > 1 && w.account) m.mutate(text.trim());
        }}
      >
        <label htmlFor="cmd" className="sr-only">Tell Full Send what to do</label>
        <div className="si-input si-scanfocus flex items-stretch shadow-[0_0_30px_-12px_rgba(167,139,250,.55)]">
          <span className="flex items-center pl-3 text-[var(--si-violet)]" aria-hidden><Sparkles className="size-4" strokeWidth={1.75} /></span>
          <input
            id="cmd"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={w.account ? "send $20 of eth to @dwr on base…" : "Connect a wallet to use commands"}
            disabled={!w.account}
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent px-2 py-3 text-sm outline-none placeholder:text-[var(--si-dim)]"
          />
          <Btn type="submit" size="sm" className="m-1.5 h-auto" loading={m.isPending} disabled={!w.account || text.trim().length < 2}>
            Plan
          </Btn>
        </div>
        <HScroll className="gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => setText(ex)} className="si-lift shrink-0 rounded-full border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(10,20,42,.5)] px-3 py-1.5 text-[11px] text-[var(--si-muted)] hover:border-[var(--si-line-strong)] hover:text-[var(--si-text)]">
              {ex}
            </button>
          ))}
        </HScroll>
        <p className="si-tele flex items-center gap-1.5"><ShieldCheck className="size-3 text-[var(--si-ok)]" strokeWidth={2} /> Draft only · you review &amp; confirm every signature</p>
        {m.error && <div><Notice tone="error">{m.error.message}</Notice></div>}
        {problems.length > 0 && (
          <div>
            <Notice tone="warn">{problems.join(" · ")}</Notice>
          </div>
        )}
        {m.data && !problems.length && <p className="text-[11px] text-[var(--si-cyan)]">{m.data.intent.summary}</p>}
      </form>
    </Panel>
  );
}

type Insights = { headline: string; insights: { title: string; body: string; command?: string | null }[]; source: "grok" | "local" };

export function InsightsCard({ w }: { w: WalletAssets }) {
  const status = useAppStatus();
  const runIntent = useIntentRunner(w.assets);
  const key = w.assets.map((a) => `${a.id}:${Math.round(a.valueUsd)}`).join(",");
  const q = useQuery({
    queryKey: ["insights", key],
    enabled: !w.isLoading && w.assets.length > 0 && w.scannedChains >= 16,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<Insights> => {
      const r = await fetch("/api/ai/insights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ portfolio: digest(w) }) });
      if (!r.ok) throw new Error("Insights unavailable");
      return r.json();
    },
  });
  const run = useMutation({
    mutationFn: async (command: string) => {
      const r = await fetch("/api/ai/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command, tz: userTz(), portfolio: digest(w) }) });
      const j = (await r.json()) as CommandResponse;
      return runIntent(j.intent);
    },
  });
  if (!w.account || (!w.isLoading && !w.assets.length)) return null;
  return (
    <Panel title={<span className="flex items-center gap-2">Insights <GrokBadge ai={status.data?.ai} /></span>}>
      <div className="si-stagger space-y-3 p-4">
        {q.isLoading || !q.data ? (
          q.error ? (
            <Notice tone="warn">Insights unavailable right now.</Notice>
          ) : (
            <>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-12 w-full" />
            </>
          )
        ) : (
          <>
            <p className="text-sm font-bold">{q.data.headline}</p>
            {q.data.insights.map((i) => (
              <div key={i.title} className="border-l-2 border-[var(--si-violet)]/60 pl-3">
                <p className="text-xs font-bold text-[var(--si-cyan)]">{i.title}</p>
                <p className="text-xs text-[var(--si-muted)]">{i.body}</p>
                {i.command && (
                  <button className="si-tele mt-1.5 text-left text-[var(--si-accent)] hover:text-[var(--si-text)]" onClick={() => run.mutate(i.command!)}>
                    Draft it → {i.command}
                  </button>
                )}
              </div>
            ))}
          </>
        )}
      </div>
    </Panel>
  );
}
