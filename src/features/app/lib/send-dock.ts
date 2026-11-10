/** id of the schedule composer's Save button (the send screen's main button clicks it while scheduling). */
export const SCHED_SAVE_ID = "sched-save";

/**
 * Which primary action the send screen's bottom button runs.
 * - "schedule": the schedule composer is open → the button SAVES the schedule. It must never start a send.
 * - "saved": a schedule was just saved → no send-now button (a future one-time send must not go out today).
 * - "review": the normal review → confirm-in-wallet flow.
 */
export function dockMode(s: { repeat: boolean; saved: boolean }): "review" | "schedule" | "saved" {
  if (s.repeat) return "schedule";
  if (s.saved) return "saved";
  return "review";
}
