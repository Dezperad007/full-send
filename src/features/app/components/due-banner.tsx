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
/** Where the Plans panel sits on screen: the visible copy (phones show one, wide screens another). */
export function visiblePlansAnchor(root: ParentNode = document): HTMLElement | null {
  const all = Array.from(root.querySelectorAll<HTMLElement>("[data-plans-anchor]"));
  return all.find((e) => e.getClientRects().length > 0) ?? null;
}

/** Switch to Plans AND bring it on screen — on a phone the panel is far below the banner, so a bare tab switch looked like a dead button. */
export function openPlans(setTab: (t: "scheduled") => void) {
  setTab("scheduled");
  if (typeof window === "undefined") return;
  let tries = 0;
  const go = () => {
    const el = visiblePlansAnchor();
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else if (++tries < 10) window.setTimeout(go, 50);
  };
  window.requestAnimationFrame(() => window.requestAnimationFrame(go));
}

export function DueBanner({ account }: { account?: string | null }) {
  const n = useAttentionCount(account);
  const setTab = useSetAtom(tabAtom);
  if (!n.total) return null;
  const open = () => openPlans(setTab);
  return (
    <div role="status" data-testid="due-banner" onClick={open} className={cn("relative z-20 mb-3 cursor-pointer rounded-xl border p-3 text-xs [touch-action:manipulation]", n.due ? "border-[var(--si-accent)]/60 bg-[rgba(255,90,40,.08)]" : "border-[var(--si-amber)]/60 bg-[rgba(255,190,40,.08)]")}>
      <p className="font-bold">{n.due ? `${n.due} scheduled payment${n.due === 1 ? "" : "s"} due` : `${n.missed} scheduled payment${n.missed === 1 ? "" : "s"} missed`}{n.due && n.missed ? ` · ${n.missed} missed` : ""}</p>
      <p className="mt-0.5 text-[var(--si-dim)]">Nothing is sent automatically. Tap to open Plans and review each one.</p>
      <Btn size="sm" className="mt-2 min-h-11" onClick={(e) => { e.stopPropagation(); open(); }}>Open Plans</Btn>
    </div>
  );
}

