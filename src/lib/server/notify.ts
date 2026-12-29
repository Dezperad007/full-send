import "server-only";
import { DEFAULT_ALERTS, inQuietHours, localHourInTz, prefAllows, type AlertCategory, type AlertPrefs } from "@/features/app/lib/alerts";
import type { PushMessage } from "@/features/app/lib/push-messages";
import { getAlertStore } from "@/lib/server/alerts";
import { notifyFid } from "@/lib/server/fc-notify";
import { getPushStore, notifyMessages, webPushSender } from "@/lib/server/push";

export type NotifyOutcome = { sent: number; pruned: number; failed: number; fc: number; skipped?: string };

/** Send one message to an owner over web push + mini-app notifications, honouring prefs and quiet hours. */
export async function notifyOwner(
  owner: string,
  message: PushMessage,
  cat: AlertCategory,
  opts: { now?: number; skipQuiet?: boolean; prefs?: AlertPrefs | null } = {},
): Promise<NotifyOutcome> {
  const now = opts.now ?? Date.now();
  const store = await getAlertStore();
  const prefs = opts.prefs !== undefined ? opts.prefs : ((await store?.get(owner)) ?? DEFAULT_ALERTS(owner));
  if (!prefAllows(prefs, cat)) return { sent: 0, pruned: 0, failed: 0, fc: 0, skipped: "pref" };
  if (!opts.skipQuiet && prefs && inQuietHours(localHourInTz(now, prefs.tz), prefs.quietStart, prefs.quietEnd)) {
    return { sent: 0, pruned: 0, failed: 0, fc: 0, skipped: "quiet" };
  }
  const [ps, sender] = await Promise.all([getPushStore(), webPushSender()]);
  let sent = 0, pruned = 0, failed = 0;
  if (ps && sender) {
    const r = await notifyMessages(ps, sender, new Map([[owner, message]]));
    sent = r.sent; pruned = r.pruned; failed = r.failed;
  }
  let fc = 0;
  if (prefs?.fid) fc = await notifyFid(prefs.fid, message.title.replace(/^Full Send · /, ""), message.body, message.url);
  return { sent, pruned, failed, fc };
}
