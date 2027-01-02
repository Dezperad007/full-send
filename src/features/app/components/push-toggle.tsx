"use client";

import { Bell, BellOff } from "lucide-react";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { clientEnv } from "@/config/client-env";
import { api, sessionToken } from "@/features/app/lib/schedule-api";
import { Btn, Notice } from "@/features/app/components/ui";
import { cn } from "@/lib/cn";
import { demoModeAtom, environmentAtom, syncActionsAtom } from "@/features/app/state/atoms";

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export const keyMismatch = (sub: PushSubscription | null | undefined, vapidPublicKey: string) => {
  const k = sub?.options?.applicationServerKey;
  if (!sub || !k || !vapidPublicKey) return false;
  const a = new Uint8Array(k), b = b64ToBytes(vapidPublicKey);
  return a.length !== b.length || a.some((x, i) => x !== b[i]);
};

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.self === window.top;

export const isIos = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isStandalone = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
export const IOS_HINT = "On iPhone and iPad, alerts work once Full Send is added to your Home Screen (Share → Add to Home Screen, iOS 16.4 or later). Then turn them on here.";
export const DENIED_HELP = "Notifications are blocked for this site. Open your browser or phone settings, find Full Send, and allow notifications. Then come back and turn alerts on.";

type TestReply = { ok?: boolean; sent?: number; error?: string };

export async function sendTestAlert(account: string): Promise<string> {
  try {
    const r = await api<TestReply>(account, "/api/push/test", { method: "POST", body: "{}" });
    if (r.ok === false) return r.error ?? "The sample couldn't be sent.";
    if ((r.sent ?? 0) > 0) return "Sample sent — switch away or lock your phone to see it.";
    return "Sample sent. If nothing appears, switch away or lock your phone.";
  } catch (e) {
    return e instanceof Error ? e.message : "The sample couldn't be sent.";
  }
}

export function usePushDevice(account?: string) {
  const actions = useAtomValue(syncActionsAtom);
  const env = useAtomValue(environmentAtom);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const can = !!clientEnv.vapidPublicKey && pushSupported();
  const needsInstall = isIos() && !isStandalone() && !pushSupported();
  const miniApp = env.isMiniApp;

  useEffect(() => {
    if (!can) return;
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
    setBusy(true); setErr(null); setHint(null);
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
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error(DENIED_HELP);
      const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(clientEnv.vapidPublicKey) }));
      await api(account, "/api/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
      setOn(true);
      setHint(await sendTestAlert(account));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Push failed");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!account) return;
    setBusy(true); setErr(null); setHint(null);
    try {
      if (!sessionToken(account) && !(await actions?.enable())) throw new Error("Couldn't sign you in to your account — try again.");
      setHint(await sendTestAlert(account));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The sample couldn't be sent.");
    } finally {
      setBusy(false);
    }
  };

  return { can, on, busy, err, hint, toggle, test, needsInstall, miniApp, blocked: can && typeof Notification !== "undefined" && Notification.permission === "denied" };
}

export function PushToggle({ account, synced, dueCount }: { account?: string; synced: boolean; dueCount: number }) {
  const { can, on, busy, err, hint, toggle, needsInstall, blocked } = usePushDevice(account);
  useEffect(() => {
    const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    (dueCount ? n.setAppBadge?.(dueCount) : n.clearAppBadge?.())?.catch(() => undefined);
  }, [dueCount]);
  if (!synced || !account) return null;
  if (!clientEnv.vapidPublicKey) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">Due payments appear on your home screen and as a badge on Plans when you open Full Send. Phone alerts aren't switched on for this app yet.</p>;
  if (needsInstall) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">{IOS_HINT}</p>;
  if (!can) return <p className="px-3 pb-2 text-[11px] text-[var(--si-muted)]">Phone alerts aren't available in this browser or in-app view. Mini-app alerts still work when this account is linked. Due payments appear on your home screen and as a badge on Plans.</p>;
  return (
    <div className="min-w-0 px-3 pb-2">
      <Btn size="sm" variant="ghost" className="min-h-10" loading={busy} onClick={toggle} aria-pressed={on}>
        {on ? <Bell className="size-3.5 text-[var(--si-cyan)]" /> : <BellOff className="size-3.5" />} {on ? "Phone alerts on" : "Get alerts"}
      </Btn>
      {blocked && <Notice tone="warn">{DENIED_HELP}</Notice>}
      {hint && <p className="mt-1 text-[11px] text-[var(--si-cyan)]">{hint}</p>}
      {err && <Notice tone="warn">{err}</Notice>}
    </div>
  );
}

const NUDGE_KEY = "sendit:push-nudge";

export function PushNudge({ account }: { account?: string }) {
  const { can, on, busy, err, hint, toggle, needsInstall, blocked } = usePushDevice(account);
  const [gone, setGone] = useState(() => { try { return localStorage.getItem(NUDGE_KEY) === "1"; } catch { return false; } });
  if (gone || on || blocked || !account || !clientEnv.vapidPublicKey || (!can && !needsInstall)) return null;
  const dismiss = () => { try { localStorage.setItem(NUDGE_KEY, "1"); } catch { /* */ } setGone(true); };
  return (
    <div className={cn("min-w-0 rounded-xl border border-[var(--si-cyan)]/40 bg-[rgba(120,220,255,.06)] p-3 text-xs")} role="region" aria-label="Phone alerts">
      <p className="flex items-center gap-1.5 font-bold text-[var(--si-cyan)]"><Bell className="size-3.5" /> Want a nudge when it's due?</p>
      <p className="mt-1 text-[var(--si-dim)]">{needsInstall ? IOS_HINT : "Full Send can ping this device when a scheduled payment is ready. You still review and approve it yourself — nothing is ever sent from a notification."}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {!needsInstall && <Btn size="sm" loading={busy} onClick={toggle}>Turn on alerts</Btn>}
        <Btn size="sm" variant="ghost" onClick={dismiss}>{needsInstall ? "Got it" : "Not now"}</Btn>
      </div>
      {hint && <p className="mt-1 text-[11px] text-[var(--si-cyan)]">{hint}</p>}
      {err && <Notice tone="warn">{err}</Notice>}
    </div>
  );
}

export function GetAlertsPrompt({ account }: { account?: string }) {
  const demo = useAtomValue(demoModeAtom);
  const { can, on, busy, err, hint, toggle, needsInstall, blocked, miniApp } = usePushDevice(account);
  if (!account) return null;
  if (on) return null;
  if (miniApp) return <p className="min-w-0 px-1 text-[11px] leading-relaxed text-[var(--si-dim)]">Get alerts: mini-app notifications are linked automatically when you use Full Send here. Turn on the categories in Settings → Alerts.</p>;
  if (demo) {
    return (
      <div className="min-w-0 rounded-xl border border-[var(--si-cyan)]/40 bg-[rgba(120,220,255,.06)] p-3 text-xs" role="region" aria-label="Get alerts">
        <p className="flex items-center gap-1.5 font-bold text-[var(--si-cyan)]"><Bell className="size-3.5" /> Get alerts</p>
        <p className="mt-1 leading-relaxed text-[var(--si-dim)]">Connect or sign in first to get alerts on this device.</p>
      </div>
    );
  }
  if (!clientEnv.vapidPublicKey) return null;
  return (
    <div className="min-w-0 rounded-xl border border-[var(--si-cyan)]/40 bg-[rgba(120,220,255,.06)] p-3 text-xs" role="region" aria-label="Get alerts">
      <p className="flex items-center gap-1.5 font-bold text-[var(--si-cyan)]"><Bell className="size-3.5" /> Get alerts</p>
      <p className="mt-1 leading-relaxed text-[var(--si-dim)]">{demo ? "Connect or sign in first to get alerts on this device." : needsInstall ? IOS_HINT : blocked ? DENIED_HELP : "Turn on alerts for this device so Full Send can ping you about due payments, DCA, and Auto-send. Nothing is ever sent from a notification."}</p>
      {!demo && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!needsInstall && !blocked && can && <Btn size="sm" className="min-h-10" loading={busy} onClick={toggle}>Get alerts</Btn>}
        </div>
      )}
      {hint && <p className="mt-1 text-[11px] text-[var(--si-cyan)]">{hint}</p>}
      {!demo && err && <Notice tone="warn">{err}</Notice>}
    </div>
  );
}

export function PushDeviceRow({ account }: { account?: string }) {
  const { can, on, busy, err, hint, toggle, test, needsInstall, blocked, miniApp } = usePushDevice(account);
  if (miniApp) return <p className="text-[11px] leading-relaxed text-[var(--si-dim)]">You're in the mini app, so alerts use mini-app notifications. They're linked automatically.</p>;
  if (!clientEnv.vapidPublicKey) return null;
  return (
    <div className="min-w-0 space-y-1">
      {needsInstall ? <p className="text-[11px] text-[var(--si-amber)]">{IOS_HINT}</p> : !can ? <p className="text-[11px] text-[var(--si-dim)]">Phone alerts aren't available in this browser or in-app view.</p> : (
        <label className="flex min-w-0 items-center gap-2 text-xs">
          <input type="checkbox" checked={on} disabled={busy || blocked} onChange={toggle} />
          Phone alerts on this device
        </label>
      )}
      {on && can && <Btn size="sm" variant="outline" loading={busy} onClick={() => void test()}>Send a test alert</Btn>}
      {blocked && <p className="text-[11px] leading-relaxed text-[var(--si-amber)]">{DENIED_HELP}</p>}
      {hint && <p className="text-[11px] leading-relaxed text-[var(--si-cyan)]">{hint}</p>}
      {err && <p className="text-[11px] leading-relaxed text-[var(--si-amber)]">{err}</p>}
    </div>
  );
}
