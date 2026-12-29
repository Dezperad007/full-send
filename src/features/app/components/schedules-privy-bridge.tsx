"use client";

import { ScheduleComposerInner, SchedulesPanelInner } from "@/features/app/components/schedules";
import { useSchedulePrivy } from "@/features/app/components/schedules-privy";
import type { Address, TokenAsset, TransferLine } from "@/features/app/lib/types";
import type { Cadence } from "@/features/app/lib/schedule";

export function ScheduleComposerWithPrivy(props: { lines: TransferLine[]; initial?: Cadence | null; isDemo: boolean; account?: Address; onSaved: () => void; saveId?: string; assets?: TokenAsset[]; onAddLines?: (l: TransferLine[]) => void }) {
  const privy = useSchedulePrivy();
  return <ScheduleComposerInner {...props} privy={privy} />;
}

export function SchedulesPanelWithPrivy(props: { assets: TokenAsset[]; account?: Address }) {
  const privy = useSchedulePrivy();
  return <SchedulesPanelInner {...props} privy={privy} />;
}
