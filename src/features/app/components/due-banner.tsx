"use client";
import { useAtomValue, useSetAtom } from "jotai";
import { cn } from "@/lib/cn";
import { Btn } from "@/features/app/components/ui";
import { overdueSchedules } from "@/features/app/lib/wallet-sync";
import { schedulesAtom, tabAtom } from "@/features/app/state/atoms";

/** A schedule belongs on screen when it has no owner yet (older device data) or it is this wallet's. */
export const ownedBy = (s: { owner?: string }, account?: string | null) => !s.owner || !account || s.owner.toLowerCase() === account.toLowerCase();

/** Due or missed (never sent) payments for this wallet. */
export function useAttentionCount(account?: string | null) {
  const all = useAtomValue(schedulesAtom);
  const { due, missed } = overdueSchedules(all.filter((s) => ownedBy(s, account)), Date.now());
  return { due: due.length, missed: missed.length, total: due.length + missed.length };
}

/** Top-of-home banner: a scheduled send that is due (or was missed) is never hidden behind a tab. */
export function DueBanner({ account }: { account?: string | null }) {
  const n = useAttentionCount(account);
  const setTab = useSetAtom(tabAtom);
  if (!n.total) return null;
  return (
    <div role="status" className={cn("mb-3 rounded-xl border p-3 text-xs", n.due ? "border-[var(--si-accent)]/60 bg-[rgba(255,90,40,.08)]" : "border-[var(--si-amber)]/60 bg-[rgba(255,190,40,.08)]")}>
      <p className="font-bold">{n.due ? `${n.due} scheduled payment${n.due === 1 ? "" : "s"} due` : `${n.missed} scheduled payment${n.missed === 1 ? "" : "s"} missed`}{n.due && n.missed ? ` · ${n.missed} missed` : ""}</p>
      <p className="mt-0.5 text-[var(--si-dim)]">Nothing is sent automatically. Open Plans to review and pay, or dismiss.</p>
      <Btn size="sm" className="mt-2" onClick={() => setTab("scheduled")}>Open Plans</Btn>
    </div>
  );
}

