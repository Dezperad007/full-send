import "server-only";
import { MAX_SCHEDULE_SECONDS, NEVER, nextRun, periodSeconds, type Cadence } from "@/features/app/lib/schedule";
import type { ScheduleRow as Row } from "@/lib/server/schedule-store";


/**
 * Edit rules. Reminders: anything. Auto-pay rows are bound by the signed spend permission, so an edit may only
 * stay inside it: amount ≤ allowance, same period length, end ≤ permission end. Anything else → revoke + re-create.
 */
export function editPatch(row: Row, e: { cadence?: Cadence; amount?: string; label?: string; groupLabel?: string | null; expiresAt?: number }, now: number): { patch?: Partial<Row>; error?: string } {
  const cadence = e.cadence ?? (row.cadence as Cadence);
  const amount = e.amount ?? row.amount;
  const expiresAt = e.expiresAt ?? row.expiresAt;
  const nowSec = Math.floor(now / 1000);
  if (expiresAt <= nowSec || expiresAt > nowSec + MAX_SCHEDULE_SECONDS) return { error: "End date must be within a year" };
  if (row.mode === "delegated") {
    if (e.amount && e.amount !== row.amount) return { error: "Auto-send amount is locked. Cancel and create a new schedule to change it." };
    if (e.cadence) return { error: "Auto-send timing is locked. Cancel and create a new schedule to change it." };
    if (expiresAt > row.expiresAt) return { error: "Auto-send can only end sooner, not later." };
    // Keep the signed caps and the already-queued next run. Label / end-sooner only.
    return {
      patch: {
        expiresAt,
        maxRuns: row.maxRuns,
        nextRunAt: row.nextRunAt,
        cadence: row.cadence,
        amount: row.amount,
        dueSince: row.dueSince,
        ...(e.label != null ? { label: e.label } : {}),
        ...(e.groupLabel !== undefined ? { groupLabel: e.groupLabel } : {}),
        updatedAt: new Date(now),
      },
    };
  }
  if (row.mode === "permission") {
    const d = (row.permission as { data?: { allowance: string; period: number; end: number } } | null)?.data;
    if (!d) return { error: "Permission missing" };
    if (BigInt(amount) > BigInt(d.allowance)) return { error: "Auto-pay amount can't exceed the signed allowance — revoke and re-create" };
    if (periodSeconds(cadence) !== d.period) return { error: "Changing the frequency of an auto-pay needs a new permission — revoke and re-create" };
    if (expiresAt > d.end) return { error: "Auto-pay can't run past the signed permission end" };
  }
  const nextRunAt = nextRun(cadence, now);
  if (nextRunAt === NEVER) return { error: "No upcoming run with this cadence" };
  return {
    patch: {
      cadence, amount, expiresAt, nextRunAt, dueSince: null,
      maxRuns: cadence.freq === "once" ? row.runs + 1 : cadence.count != null ? cadence.count : null,
      ...(e.label != null ? { label: e.label } : {}),
      ...(e.groupLabel !== undefined ? { groupLabel: e.groupLabel } : {}),
      updatedAt: new Date(now),
    },
  };
}

