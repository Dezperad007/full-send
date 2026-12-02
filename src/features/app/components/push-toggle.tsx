"use client";

import { Bell, BellOff } from "lucide-react";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { clientEnv } from "@/config/client-env";
import { api, sessionToken } from "@/features/app/lib/schedule-api";
import { Btn, Notice } from "@/features/app/components/ui";
import { cn } from "@/lib/cn";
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

/** iPhone/iPad (and iPadOS posing as a Mac): web push only works once the app is on the Home Screen (iOS 16.4+). */
export const isIos = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isStandalone = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
export const IOS_HINT = "On iPhone and iPad, alerts work once Full Send is added to your Home Screen (Share → Add to Home Screen, iOS 16.4 or later). Then turn them on here.";

/** One place for the opt-in logic, shared by the schedule button, the post-schedule prompt and Settings. Opt-in only; off is one tap. */
export function usePushDevice(account?: string) {
  const actions = useAtomValue(syncActionsAtom);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const can = !!clientEnv.vapidPublicKey && pushSupported();
  const needsInstall = isIos() && !isStandalone() && !pushSupported();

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

  const toggle = async () => {
    if (!account) return;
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
      // Show the real thing once, so they know what to expect.
      void api(account, "/api/push/test", { method: "POST", body: "{}" }).catch(() => undefined);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Push failed");
    } finally {
      setBusy(false);
    }
  };
  return { can, on, busy, err, toggle, needsInstall, blocked: can && typeof Notification !== "undefined" && Notification.permission === "denied" };
}

/** Opt-in Web Push for synced schedules. Notifications only nudge you to open + review; nothing is ever signed from them. */
export function PushToggle({ account, synced, dueCount }: { account?: string; synced: boolean; dueCount: number }) {
  const { can, on, busy, err, toggle, needsInstall } = usePushDevice(account);
  useEffect(() => {
    // App-icon badge for due payments (installed PWA), cleared at 0.
    const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    (dueCount ? n.setAppBadge?.(dueCount) : n.clearAppBadge?.())?.catch(() => undefined);
  }, [dueCount]);
  if (!synced || !account) return null;
  if (!clientEnv.vapidPublicKey) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">Due payments appear on your home screen and as a badge on Plans when you open Full Send. Phone alerts aren&apos;t switched on for this app yet.</p>;
  if (needsInstall) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">{IOS_HINT}</p>;
  if (!can) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">Alerts aren&apos;t available in this browser or in-app view. Due payments appear on your home screen and as a badge on Plans.</p>;
  return (
    <div className="px-3 pb-2">
      <Btn size="sm" variant="ghost" loading={busy} onClick={toggle} aria-pressed={on}>
        {on ? <Bell className="size-3.5 text-[var(--si-cyan)]" /> : <BellOff className="size-3.5" />} {on ? "Phone alerts on" : "Alert me when payments are due"}
      </Btn>
      {err && <Notice tone="warn">{err}</Notice>}
    </div>
  );
}

const NUDGE_KEY = "sendit:push-nudge";

/** Shown once, right after a schedule is saved. Never on first load. "Not now" is remembered. */
export function PushNudge({ account }: { account?: string }) {
  const { can, on, busy, err, toggle, needsInstall, blocked } = usePushDevice(account);
  const [gone, setGone] = useState(() => { try { return localStorage.getItem(NUDGE_KEY) === "1"; } catch { return false; } });
  if (gone || on || blocked || !account || !clientEnv.vapidPublicKey || (!can && !needsInstall)) return null;
  const dismiss = () => { try { localStorage.setItem(NUDGE_KEY, "1"); } catch { /* */ } setGone(true); };
  return (
    <div className={cn("rounded-xl border border-[var(--si-cyan)]/40 bg-[rgba(120,220,255,.06)] p-3 text-xs")} role="region" aria-label="Phone alerts">
      <p className="flex items-center gap-1.5 font-bold text-[var(--si-cyan)]"><Bell className="size-3.5" /> Want a nudge when it&apos;s due?</p>
      <p className="mt-1 text-[var(--si-dim)]">{needsInstall ? IOS_HINT : "Full Send can ping this device when a scheduled payment is ready. You still review and approve it yourself — nothing is ever sent from a notification."}</p>
      <div className="mt-2 flex gap-2">
        {!needsInstall && <Btn size="sm" loading={busy} onClick={toggle}>Turn on alerts</Btn>}
        <Btn size="sm" variant="ghost" onClick={dismiss}>{needsInstall ? "Got it" : "Not now"}</Btn>
      </div>
      {err && <Notice tone="warn">{err}</Notice>}
    </div>
  );
}

/** Settings row: this device's switch. The per-category switches live right below it in Alerts. */
export function PushDeviceRow({ account }: { account?: string }) {
  const { can, on, busy, err, toggle, needsInstall, blocked } = usePushDevice(account);
  if (!clientEnv.vapidPublicKey) return null;
  return (
    <div className="space-y-1">
      {needsInstall ? <p className="text-[11px] text-[var(--si-amber)]">{IOS_HINT}</p> : !can ? <p className="text-[11px] text-[var(--si-dim)]">Phone alerts aren&apos;t available in this browser or in-app view.</p> : (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={on} disabled={busy || blocked} onChange={toggle} />
          Phone alerts on this device
        </label>
      )}
      {blocked && <p className="text-[11px] text-[var(--si-amber)]">Notifications are blocked for this site in your browser settings.</p>}
      {err && <p className="text-[11px] text-[var(--si-amber)]">{err}</p>}
    </div>
  );
}
