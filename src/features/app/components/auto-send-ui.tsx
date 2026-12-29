"use client";

import { fmtAmount, fromBaseUnits, shortAddr } from "@/features/app/lib/format";
import { describeCadence } from "@/features/app/lib/schedule";
import type { LocalSchedule } from "@/features/app/lib/schedule-local";
import { Btn, Notice } from "@/features/app/components/ui";
import { GetAlertsPrompt } from "@/features/app/components/push-toggle";

export function AutoSendApproval({ legs, busy, error, onApprove, onBack, account }: { legs: LocalSchedule[]; busy: boolean; error: string | null; onApprove: () => void; onBack: () => void; account?: string }) {
  const first = legs[0];
  const ends = first ? new Date(first.expiresAt).toLocaleDateString() : "";
  return (
    <section aria-label="Approve Auto-send" className="min-w-0 space-y-2 rounded-xl border border-[var(--si-accent)]/60 bg-[rgba(127,220,255,.06)] p-3 text-xs">
      <p className="text-sm font-bold">Approve Auto-send</p>
      <GetAlertsPrompt account={account} />
      <p className="leading-relaxed text-[var(--si-dim)]">Full Send will send these payments for you on schedule, and only within these limits. Next, your wallet will ask you to approve this exact plan: who gets paid, which coin, how much each time, the total cap, how many sends, and the end date. Full Send never sees your private key. Spending is capped and never unlimited. It stops on its own at the cap or end date. You can pause, cancel, or revoke in one tap.</p>
      <ul className="divide-y divide-[var(--si-line)] rounded-lg border border-[var(--si-line)]">
        {legs.map((l) => (
          <li key={l.id} className="min-w-0 px-2 py-1.5">
            <p className="truncate font-bold">{fmtAmount(Number(fromBaseUnits(BigInt(l.amount), l.decimals)))} {l.symbol} → {l.recipient.label}</p>
            <p className="truncate text-[var(--si-dim)]">{shortAddr(l.recipient.address)} · {l.chain}</p>
            <p className="text-[var(--si-dim)]">Up to {l.maxRuns} sends · hard cap {fmtAmount(Number(fromBaseUnits(BigInt(l.totalCap ?? "0"), l.decimals)))} {l.symbol}</p>
          </li>
        ))}
      </ul>
      {first && <p className="text-[var(--si-dim)]">{describeCadence(first.cadence)} · ends {ends}</p>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Btn size="sm" variant="ghost" onClick={onBack} disabled={busy}>Back</Btn>
        <Btn size="sm" className="min-w-0 flex-1" loading={busy} onClick={onApprove}>Approve Auto-send</Btn>
      </div>
    </section>
  );
}
