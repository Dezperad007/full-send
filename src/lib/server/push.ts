import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "@/lib/zod";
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
  /** Insert or refresh a subscription. False when the endpoint belongs to another owner and the auth secret does not match. */
  save(s: PushSub): Promise<boolean>;
  remove(endpoint: string, owner: string): Promise<void>;
  forOwners(owners: string[]): Promise<PushSub[]>;
  ownerOf(endpoint: string): Promise<string | null>;
  markResult?(endpoint: string, r: { ok: boolean; status?: number }): Promise<void>;
}

export function memoryPushStore(): PushStore {
  const m = new Map<string, PushSub>();
  return {
    async save(s) {
      const prev = m.get(s.endpoint);
      if (prev && prev.owner !== s.owner && prev.auth !== s.auth) return false;
      m.set(s.endpoint, s);
      return true;
    },
    async remove(e, o) { if (m.get(e)?.owner === o) m.delete(e); },
    async forOwners(os) { return [...m.values()].filter((s) => os.includes(s.owner)); },
    async ownerOf(e) { return m.get(e)?.owner ?? null; },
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
      const existing = (await db.select().from(pushSubs).where(eq(pushSubs.endpoint, s.endpoint)).limit(1))[0];
      if (!existing) {
        await db.insert(pushSubs).values(s).onConflictDoNothing();
        const again = (await db.select().from(pushSubs).where(eq(pushSubs.endpoint, s.endpoint)).limit(1))[0];
        if (!again) return false;
        if (again.owner === s.owner || again.auth === s.auth) {
          await db.update(pushSubs).set({ owner: s.owner, p256dh: s.p256dh, auth: s.auth }).where(and(eq(pushSubs.endpoint, s.endpoint), eq(pushSubs.owner, again.owner)));
          return true;
        }
        return false;
      }
      if (existing.owner !== s.owner && existing.auth !== s.auth) return false;
      const updated = await db.update(pushSubs)
        .set({ owner: s.owner, p256dh: s.p256dh, auth: s.auth })
        .where(and(
          eq(pushSubs.endpoint, s.endpoint),
          sql`(${pushSubs.owner} = ${s.owner} OR ${pushSubs.auth} = ${s.auth})`,
        ))
        .returning({ endpoint: pushSubs.endpoint });
      return updated.length === 1;
    },
    async remove(e, o) {
      const row = (await db.select().from(pushSubs).where(eq(pushSubs.endpoint, e)).limit(1))[0];
      if (row?.owner === o) await db.delete(pushSubs).where(eq(pushSubs.endpoint, e));
    },
    async forOwners(os) { return os.length ? db.select().from(pushSubs).where(inArray(pushSubs.owner, os)) : []; },
    async ownerOf(e) { return (await db.select({ o: pushSubs.owner }).from(pushSubs).where(eq(pushSubs.endpoint, e)).limit(1))[0]?.o ?? null; },
    async markResult(endpoint, r) {
      const now = Date.now();
      if (r.ok) await db.update(pushSubs).set({ lastOkAt: now, lastErrorStatus: null, lastErrorAt: null }).where(eq(pushSubs.endpoint, endpoint));
      else await db.update(pushSubs).set({ lastErrorStatus: r.status ?? 0, lastErrorAt: now }).where(eq(pushSubs.endpoint, endpoint));
    },
  };
  return _store;
}
export function _setPushStore(s: PushStore | null) { _store = s; }

export type SendResult = { gone: boolean; ok: boolean; status?: number };
export type Sender = (sub: PushSub, payload: string) => Promise<SendResult>;

export async function webPushSender(): Promise<Sender | null> {
  if (!pushConfigured()) return null;
  const wp = (await import("web-push")).default;
  wp.setVapidDetails(privateConfig.vapidSubject, clientEnv.vapidPublicKey, privateConfig.vapidPrivateKey);
  return async (s, payload) => {
    try {
      await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600 });
      return { gone: false, ok: true, status: 201 };
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // Log status only — never the endpoint, keys, or payload.
      console.warn("push send failed", { status: code ?? 0 });
      // 403 = subscription bound to a rotated VAPID key; it can never succeed again.
      const gone = code === 403 || code === 404 || code === 410;
      return { gone, ok: false, status: code };
    }
  };
}

import { PUSH_COPY, toPayload, type PushMessage } from "@/features/app/lib/push-messages";
import { issueSnoozeToken } from "@/lib/server/push-snooze";

const succeeded = (r: { gone: boolean; ok?: boolean }) => r.ok ?? !r.gone;

/** One themed message per owner, to every device they've opted in. Gone subscriptions (404/410/403) are pruned.
 *  Payloads carry NO amounts or addresses — only a nudge to open the app and review. Snooze-capable messages get a per-device signed token. */
export async function notifyMessages(store: PushStore, send: Sender, byOwner: Map<string, PushMessage>): Promise<{ sent: number; pruned: number; failed: number }> {
  let sent = 0, pruned = 0, failed = 0;
  for (const s of await store.forOwners([...byOwner.keys()])) {
    const m = byOwner.get(s.owner);
    if (!m) continue;
    const wantsSnooze = m.actions.some((a) => a.action === "snooze") && privateConfig.sessionSecret.length >= 32;
    const r = await send(s, toPayload(m, wantsSnooze ? { snooze: issueSnoozeToken(privateConfig.sessionSecret, s.endpoint) } : undefined));
    await store.markResult?.(s.endpoint, { ok: succeeded(r), status: r.status });
    if (r.gone) { await store.remove(s.endpoint, s.owner); pruned++; }
    else if (succeeded(r)) sent++;
    else failed++;
  }
  return { sent, pruned, failed };
}

/** One notification per owner with due reminders. */
export async function notifyDue(store: PushStore, send: Sender, dueByOwner: Map<string, number>): Promise<{ sent: number; pruned: number; failed: number }> {
  return notifyMessages(store, send, new Map([...dueByOwner].map(([o, n]) => [o, PUSH_COPY.due(n)])));
}

/** Heads-up ~1h before a reminder-mode schedule is due. */
export async function notifyAhead(store: PushStore, send: Sender, byOwner: Map<string, number>): Promise<{ sent: number; pruned: number; failed: number }> {
  return notifyMessages(store, send, new Map([...byOwner].map(([o, n]) => [o, PUSH_COPY.ahead(n)])));
}

/** Per-owner custom notification (Auto-pay results). */
export async function notifyOwners(store: PushStore, send: Sender, byOwner: Map<string, { title: string; body: string; url?: string }>): Promise<{ sent: number; pruned: number; failed: number }> {
  return notifyMessages(store, send, new Map([...byOwner].map(([o, m]) => [o, { ...PUSH_COPY.result(m.title, m.body), url: m.url ?? "/?tab=scheduled" }])));
}

/** Send one message to a single device (used when a Snooze comes due). */
export async function notifyEndpoint(store: PushStore, send: Sender, owner: string, endpoint: string, m: PushMessage): Promise<boolean> {
  const s = (await store.forOwners([owner])).find((x) => x.endpoint === endpoint);
  if (!s) return false;
  const r = await send(s, toPayload(m));
  await store.markResult?.(s.endpoint, { ok: succeeded(r), status: r.status });
  if (r.gone) { await store.remove(s.endpoint, s.owner); return false; }
  return succeeded(r);
}
