"use client";

import { Bell, BellOff } from "lucide-react";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { clientEnv } from "@/config/client-env";
import { api, sessionToken } from "@/features/app/lib/schedule-api";
import { Btn, Notice } from "@/features/app/components/ui";
import { syncActionsAtom } from "@/features/app/state/atoms";

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** True when a browser subscription was made with a different (rotated) VAPID public key. */
export const keyMismatch = (sub: PushSubscription | null | undefined, vapidPublicKey: string) => {
  const k = sub?.options?.applicationServerKey;
  if (!sub || !k || !vapidPublicKey) return false;
  const a = new Uint8Array(k), b = b64ToBytes(vapidPublicKey);
  return a.length !== b.length || a.some((x, i) => x !== b[i]);
};

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.self === window.top;

/** Opt-in Web Push for synced schedules. Notifications only nudge you to open + review; nothing is ever signed from them. */
export function PushToggle({ account, synced, dueCount }: { account?: string; synced: boolean; dueCount: number }) {
  const actions = useAtomValue(syncActionsAtom);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const can = !!clientEnv.vapidPublicKey && pushSupported();

  useEffect(() => {
    // App-icon badge for due payments (installed PWA), cleared at 0.
    const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    (dueCount ? n.setAppBadge?.(dueCount) : n.clearAppBadge?.())?.catch(() => undefined);
  }, [dueCount]);

  useEffect(() => {
    if (!can) return;
    // After a VAPID key rotation, old subscriptions are dead: drop them and silently re-subscribe if permission is already granted.
    (async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      let s = await reg?.pushManager.getSubscription();
      if (reg && s && keyMismatch(s, clientEnv.vapidPublicKey)) {
        await s.unsubscribe().catch(() => undefined);
        s = null;
        if (account && Notification.permission === "granted" && sessionToken(account)) {
          s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(clientEnv.vapidPublicKey) });
          await api(account, "/api/push/subscribe", { method: "POST", body: JSON.stringify(s.toJSON()) }).catch(() => undefined);
        }
      }
      setOn(!!s);
    })().catch(() => setOn(false));
  }, [can, account]);

  if (!can || !synced || !account) return null;
  const toggle = async () => {
    setBusy(true); setErr(null);
    try {
      if (!sessionToken(account) && !(await actions?.enable())) throw new Error("Couldn't sign you in to your account — try again.");
      const reg = await navigator.serviceWorker.ready;
      let existing = await reg.pushManager.getSubscription();
      if (existing && keyMismatch(existing, clientEnv.vapidPublicKey)) { await existing.unsubscribe().catch(() => undefined); existing = null; }
      if (on && existing) {
        await api(account, "/api/push/subscribe", { method: "DELETE", body: JSON.stringify({ endpoint: existing.endpoint }) }).catch(() => undefined);
        await existing.unsubscribe();
        setOn(false);
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked in your browser settings.");
      const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(clientEnv.vapidPublicKey) }));
      await api(account, "/api/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
      setOn(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Push failed");
    } finally {
      setBusy(false);
    }
  };
  // Never show a button that can't work: say plainly where due payments will appear instead.
  if (!clientEnv.vapidPublicKey) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">Due payments appear on your home screen and as a badge on Plans when you open Full Send. Phone alerts aren&apos;t switched on for this app yet.</p>;
  if (!can) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">Alerts aren&apos;t available in this browser or in-app view. Due payments appear on your home screen and as a badge on Plans.</p>;
  return (
    <div className="px-3 pb-2">
      <Btn size="sm" variant="ghost" loading={busy} onClick={toggle} aria-pressed={on}>
        {on ? <Bell className="size-3.5 text-[var(--si-cyan)]" /> : <BellOff className="size-3.5" />} {on ? "Due alerts on" : "Alert me when payments are due"}
      </Btn>
      {err && <Notice tone="warn">{err}</Notice>}
    </div>
  );
}
