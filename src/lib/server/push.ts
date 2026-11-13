import "server-only";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { pushSubs } from "@/db/schema";
import { clientEnv } from "@/config/client-env";
import { privateConfig } from "@/config/private-config";

export const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith("https://"), "https only"),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});
export type PushSub = { endpoint: string; owner: string; p256dh: string; auth: string };

export const pushConfigured = () => !!(clientEnv.vapidPublicKey && privateConfig.vapidPrivateKey);

export interface PushStore {
  save(s: PushSub): Promise<void>;
  remove(endpoint: string, owner: string): Promise<void>;
  forOwners(owners: string[]): Promise<PushSub[]>;
}

export function memoryPushStore(): PushStore {
  const m = new Map<string, PushSub>();
  return {
    async save(s) { m.set(s.endpoint, s); },
    async remove(e, o) { if (m.get(e)?.owner === o) m.delete(e); },
    async forOwners(os) { return [...m.values()].filter((s) => os.includes(s.owner)); },
  };
}

let _store: PushStore | null = null;
export async function getPushStore(): Promise<PushStore | null> {
  if (_store) return _store;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _store = {
    async save(s) {
      await db.insert(pushSubs).values(s).onConflictDoUpdate({ target: pushSubs.endpoint, set: { owner: s.owner, p256dh: s.p256dh, auth: s.auth } });
    },
    async remove(e, o) {
      const row = (await db.select().from(pushSubs).where(eq(pushSubs.endpoint, e)).limit(1))[0];
      if (row?.owner === o) await db.delete(pushSubs).where(eq(pushSubs.endpoint, e));
    },
    async forOwners(os) { return os.length ? db.select().from(pushSubs).where(inArray(pushSubs.owner, os)) : []; },
  };
  return _store;
}
export function _setPushStore(s: PushStore | null) { _store = s; }

export type Sender = (sub: PushSub, payload: string) => Promise<{ gone: boolean }>;

export async function webPushSender(): Promise<Sender | null> {
  if (!pushConfigured()) return null;
  const wp = (await import("web-push")).default;
  wp.setVapidDetails(privateConfig.vapidSubject, clientEnv.vapidPublicKey, privateConfig.vapidPrivateKey);
  return async (s, payload) => {
    try {
      await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600 });
      return { gone: false };
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // 403 = subscription bound to a rotated VAPID key; it can never succeed again.
      return { gone: code === 403 || code === 404 || code === 410 };
    }
  };
}

/** One notification per owner with due reminders. Payload carries NO amounts/addresses — just a nudge to open the app and review. */
export async function notifyDue(store: PushStore, send: Sender, dueByOwner: Map<string, number>): Promise<{ sent: number; pruned: number }> {
  let sent = 0, pruned = 0;
  const subs = await store.forOwners([...dueByOwner.keys()]);
  for (const s of subs) {
    const n = dueByOwner.get(s.owner) ?? 0;
    const payload = JSON.stringify({ title: "Full Send · payment due", body: `${n} scheduled payment${n === 1 ? " is" : "s are"} ready for you to review.`, url: "/?tab=scheduled" });
    const r = await send(s, payload);
    if (r.gone) { await store.remove(s.endpoint, s.owner); pruned++; } else sent++;
  }
  return { sent, pruned };
}

/** Per-owner custom notification (Auto-pay results). Payloads never contain amounts or addresses. */
export async function notifyOwners(store: PushStore, send: Sender, byOwner: Map<string, { title: string; body: string; url?: string }>): Promise<{ sent: number; pruned: number }> {
  let sent = 0, pruned = 0;
  for (const s of await store.forOwners([...byOwner.keys()])) {
    const m = byOwner.get(s.owner);
    if (!m) continue;
    const r = await send(s, JSON.stringify({ title: m.title, body: m.body, url: m.url ?? "/?tab=scheduled" }));
    if (r.gone) { await store.remove(s.endpoint, s.owner); pruned++; } else sent++;
  }
  return { sent, pruned };
}
