"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, ShieldCheck, XCircle } from "lucide-react";
import { CHAINS } from "@/features/app/lib/chains";
import { failReason, runSummary, type ApprovalSummary, type AutopayRunView } from "@/features/app/lib/autopay";
import { api } from "@/features/app/lib/schedule-api";
import { shortAddr } from "@/features/app/lib/format";
import type { Address } from "@/features/app/lib/types";
import { Btn, Notice } from "@/features/app/components/ui";

/** Small pill shown wherever a schedule is Auto-pay (vs. a reminder). */
export function AutoPayBadge({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full border border-[var(--si-accent)]/50 bg-[rgba(255,90,40,.1)] px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-[var(--si-accent)] ${className ?? ""}`} title="Pays automatically within the limits you approved">
      <ShieldCheck className="size-3" aria-hidden /> Auto-pay
    </span>
  );
}

/** The ONE explicit approval the user gives before any Auto-pay permission is signed. Nothing is signed until "Approve". */
export function AutoPayApproval({ s, busy, error, onApprove, onBack }: { s: ApprovalSummary; busy: boolean; error: string | null; onApprove: () => void; onBack: () => void }) {
  return (
    <section aria-label="Approve Auto-pay" className="space-y-2 rounded-xl border border-[var(--si-accent)]/60 bg-[rgba(255,90,40,.06)] p-3 text-xs">
      <p className="flex items-center gap-1.5 text-sm font-bold"><ShieldCheck className="size-4 text-[var(--si-accent)]" aria-hidden /> Approve Auto-pay</p>
      <p className="text-[var(--si-dim)]">Full Send will pay these people for you on schedule — and only within these limits. You&apos;ll sign once in your wallet{s.signatures > 1 ? ` (${s.signatures} signatures, one per person)` : ""}. Nothing moves until a payment is due.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="si-label">Token</dt><dd className="font-bold">{s.tokens} on {s.chain}</dd>
        <dt className="si-label">Limit</dt><dd className="font-bold">{s.caps.join(" · ")}<span className="font-normal text-[var(--si-dim)]"> — enforced onchain by the permission contract</span></dd>
        <dt className="si-label">When</dt><dd>{s.cadence}</dd>
        <dt className="si-label">Ends</dt><dd className="font-bold">{s.endsOn}<span className="font-normal text-[var(--si-dim)]"> — enforced onchain, then it stops on its own</span></dd>
      </dl>
      <div>
        <p className="si-label mb-1">Can only pay</p>
        <ul className="divide-y divide-[var(--si-line)] rounded-lg border border-[var(--si-line)]">
          {s.lines.map((l) => (
            <li key={l.address + l.symbol} className="flex items-center gap-2 px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate">{l.label} <span className="text-[var(--si-dim)]">{shortAddr(l.address)}</span></span>
              <span className="si-num font-bold">{l.amount} {l.symbol}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[var(--si-dim)]">The limit, period and end date are enforced onchain. Who gets paid is signed into the permission and checked by Full Send before every payment. {s.revokeNote}</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <Btn size="sm" variant="ghost" onClick={onBack} disabled={busy}>Back</Btn>
        <Btn size="sm" className="flex-1" loading={busy} onClick={onApprove}>Approve &amp; sign</Btn>
      </div>
    </section>
  );
}

const when = (ms: number) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

/** Execution history (newest first): every Auto-pay attempt with its result and a transaction link. */
export function AutoPayHistory({ account, enabled }: { account?: Address; enabled: boolean }) {
  const { data } = useQuery({
    queryKey: ["autopay-runs", account], enabled: enabled && !!account, staleTime: 30_000, retry: false,
    queryFn: async () => (await api<{ runs: AutopayRunView[] }>(account!, "/api/schedules/runs")).runs,
  });
  if (!data?.length) return null;
  return (
    <section aria-label="Auto-pay history" className="border-t border-[var(--si-line)] px-3 py-2 text-xs">
      <p className="si-label mb-1">Auto-pay history</p>
      <ul className="space-y-1">
        {data.slice(0, 10).map((r) => {
          const ex = Object.values(CHAINS).find((c) => c.id === r.chainId)?.explorerUrl;
          return (
            <li key={r.id} className="flex items-start gap-1.5">
              {r.status === "executed" ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[var(--si-green)]" aria-label="Sent" /> : <XCircle className="mt-0.5 size-3.5 shrink-0 text-[var(--si-red)]" aria-label="Failed" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{runSummary(r)}</span>
                <span className="block text-[var(--si-dim)]">{when(r.at)}{r.status !== "executed" && <> · {failReason(r.error)}</>}</span>
              </span>
              {r.tx && ex && <a className="si-focus p-0.5 text-[var(--si-dim)] hover:text-[var(--si-text)]" href={`${ex}/tx/${r.tx}`} target="_blank" rel="noreferrer" aria-label="View transaction"><ExternalLink className="size-3.5" /></a>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
