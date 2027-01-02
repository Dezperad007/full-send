"use client";

import { useConfirm } from "@/features/app/components/confirm-dialog";
import { scheduledCount } from "@/features/app/lib/schedule";
import { CalendarClock, Pause, Pencil, Play, Repeat, Share2, Trash2, Users } from "lucide-react";
import dynamic from "next/dynamic";
import { nextDay, type Cadence as ShareCadence, type LaunchCard } from "@/features/app/lib/launch";
import { useEffect, useMemo, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMutation, useQuery } from "@tanstack/react-query";
import { encodeFunctionData } from "viem";
import { useAccount, useSendTransaction, useSignMessage, useSignTypedData, useSwitchChain } from "wagmi";
import { cn } from "@/lib/cn";
import { CHAINS } from "@/features/app/lib/chains";
import { fromBaseUnits, fmtAmount, shortAddr, toBaseUnits } from "@/features/app/lib/format";
import { crewToLines } from "@/features/app/lib/crews";
import { buildSpendPermission, describeCadence, nextRun, SPEND_PERMISSION_MANAGER, spendPermissionAbi, spendPermissionDomain, spendPermissionTypes, upcomingRuns, WEEKDAYS, zonedParts, zonedToUtc, type Cadence, type Freq } from "@/features/app/lib/schedule";
import { GetAlertsPrompt, PushToggle } from "@/features/app/components/push-toggle";
import { plainPlanError } from "@/features/app/lib/plan-error";
import { editSchedule, remoteBody, groupSchedules, groupUpcoming, isDue, prefillFor, schedulesFromLines, skipRun, type LocalSchedule, type ScheduleEnds, type ScheduleGroup } from "@/features/app/lib/schedule-local";
import { api, sessionToken, signIn } from "@/features/app/lib/schedule-api";
import { signAutoSendPlan } from "@/features/app/lib/plan-auth-client";
import { overdueSchedules } from "@/features/app/lib/wallet-sync";
import { ownedBy } from "@/features/app/components/due-banner";
import type { Address, TokenAsset, TransferLine } from "@/features/app/lib/types";
import { SyncHint } from "@/features/app/components/sync-hint";
import { addressBookAtom, crewsAtom, privyAuthAtom, privyBootAtom, schedulesAtom, screenAtom } from "@/features/app/state/atoms";
import { AutoSendApproval } from "@/features/app/components/auto-send-ui";
import { fetchDcaStatus } from "@/features/app/lib/dca-api";
import { attributeData } from "@/lib/base-attribution";
import { Btn, ChainBadge, Empty, Notice, Panel } from "@/features/app/components/ui";
import { AutoPayApproval, AutoPayBadge, AutoPayHistory } from "@/features/app/components/autopay-ui";
import { approvalSummary, failReason, periodLabel } from "@/features/app/lib/autopay";

const ShareSheet = dynamic(() => import("@/features/app/components/share-sheet").then((m) => m.ShareSheet), { ssr: false });

const NATIVE_SP = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as Address;
const AUTO_PAY_CHAINS = [8453];

const browserTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
const TZS = (() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return ["UTC"]; } })();
const pad = (n: number) => String(n).padStart(2, "0");
/** yyyy-mm-dd + HH:MM for an instant, in a zone */
function localInputs(ms: number, tz: string) { const p = zonedParts(ms, tz); return { date: `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` }; }
function fromInputs(date: string, time: string, tz: string): number | null {
  const dm = date.match(/^(\d{4})-(\d{2})-(\d{2})$/); const tm = time.match(/^(\d{2}):(\d{2})$/);
  return dm && tm ? zonedToUtc(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2], tz) : null;
}
const fmtRun = (ms: number, tz: string) => new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

/** Next occurrence of the cadence's wall-clock time (today if still ahead, else tomorrow). */
function defaultStart(c: Cadence): number {
  const tz = c.tz ?? "UTC";
  const t = `${pad(c.hour ?? c.hourUtc)}:${pad(c.minute ?? 0)}`;
  const today = fromInputs(localInputs(Date.now(), tz).date, t, tz) ?? Date.now();
  return today > Date.now() ? today : fromInputs(localInputs(Date.now() + 86400_000, tz).date, t, tz) ?? today + 86400_000;
}

export const DEFAULT_CADENCE: Cadence = { freq: "weekly", weekday: 5, hourUtc: 15, hour: 9, minute: 0, count: null };

/** Normalise any cadence (incl. v1 UTC-hour rows) to v2 with an explicit zone + wall time. */
function toV2(c: Cadence | null | undefined): Cadence {
  const base = c ?? DEFAULT_CADENCE;
  if (base.tz) return base;
  // Parsed "at 9am" (hour, no zone) = the user's local time; legacy v1 rows = UTC hour.
  if (c && c.hour == null) return { ...base, tz: "UTC", hour: base.hourUtc, minute: 0 };
  return { ...base, tz: browserTz(), hour: base.hour ?? 9, minute: base.minute ?? 0 };
}

const FREQ_OPTS: { value: Freq; label: string }[] = [
  { value: "once", label: "Once" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "2-wk" }, { value: "monthly", label: "Monthly" }, { value: "custom", label: "Custom" },
];

/** Frequency / zone / time / start editor shared by the composer and the edit sheet. */
function CadenceEditor({ cad, setCad }: { cad: Cadence; setCad: (f: (c: Cadence) => Cadence) => void }) {
  const tz = cad.tz ?? "UTC";
  const start = localInputs(cad.startAt ?? defaultStart(cad), tz);
  const time = `${pad(cad.hour ?? cad.hourUtc)}:${pad(cad.minute ?? 0)}`;
  const setStart = (date: string, t: string) => { const ms = fromInputs(date, t, tz); if (ms != null) setCad((c) => ({ ...c, startAt: ms, hour: +t.slice(0, 2), minute: +t.slice(3, 5) })); };
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="How often" className="grid grid-cols-3 gap-1 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.6)] p-1 min-[420px]:grid-cols-6">
        {FREQ_OPTS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={cad.freq === o.value}
            onClick={() => setCad((c) => ({
              ...c, freq: o.value,
              weekday: o.value === "weekly" || o.value === "biweekly" ? (c.weekday ?? 5) : c.weekday,
              dayOfMonth: o.value === "monthly" ? (c.dayOfMonth ?? 1) : c.dayOfMonth,
              every: o.value === "custom" ? (c.every ?? 10) : c.every, unit: o.value === "custom" ? (c.unit ?? "day") : c.unit,
              startAt: o.value === "once" || o.value === "biweekly" || o.value === "custom" ? (c.startAt ?? defaultStart(c)) : c.startAt,
            }))}
            className={cn("si-display min-h-10 min-w-0 rounded-md px-1 py-2 text-[10px] font-bold", cad.freq === o.value ? "bg-[var(--si-accent)] text-[#06122a]" : "text-[var(--si-muted)]")}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(cad.freq === "weekly" || cad.freq === "biweekly") && (
          <label className="block"><span className="si-label">Day</span>
            <select className="si-input mt-1 h-9 w-full px-2" value={cad.weekday ?? 5} onChange={(e) => setCad((c) => ({ ...c, weekday: Number(e.target.value) }))}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d[0].toUpperCase() + d.slice(1)}</option>)}
            </select>
          </label>
        )}
        {cad.freq === "monthly" && (
          <label className="block"><span className="si-label">Day of month</span>
            <input type="number" min={1} max={31} className="si-input si-num mt-1 h-9 w-full px-2" value={cad.dayOfMonth ?? 1} onChange={(e) => setCad((c) => ({ ...c, dayOfMonth: Math.min(31, Math.max(1, Number(e.target.value) || 1)) }))} />
          </label>
        )}
        {cad.freq === "custom" && (
          <label className="block"><span className="si-label">Every</span>
            <span className="mt-1 flex gap-1">
              <input type="number" min={1} max={cad.unit === "week" ? 52 : 365} aria-label="Interval" className="si-input si-num h-9 w-16 px-2" value={cad.every ?? 1} onChange={(e) => setCad((c) => ({ ...c, every: Math.min(c.unit === "week" ? 52 : 365, Math.max(1, Number(e.target.value) || 1)) }))} />
              <select aria-label="Unit" className="si-input h-9 flex-1 px-1" value={cad.unit ?? "day"} onChange={(e) => setCad((c) => ({ ...c, unit: e.target.value as "day" | "week", every: Math.min(e.target.value === "week" ? 52 : 365, c.every ?? 1) }))}>
                <option value="day">days</option><option value="week">weeks</option>
              </select>
            </span>
          </label>
        )}
        {cad.freq === "once" || cad.freq === "biweekly" || cad.freq === "custom" ? (
          <label className="block"><span className="si-label">{cad.freq === "once" ? "Date" : "Starting"}</span>
            <input type="date" className="si-input mt-1 h-9 w-full px-2" value={start.date} min={localInputs(Date.now(), tz).date} onChange={(e) => setStart(e.target.value, time)} />
          </label>
        ) : null}
        <label className="block"><span className="si-label">Time</span>
          <input type="time" className="si-input mt-1 h-9 w-full px-2" value={time} onChange={(e) => { const t = e.target.value; if (!/^\d{2}:\d{2}$/.test(t)) return; if (cad.startAt != null) setStart(start.date, t); else setCad((c) => ({ ...c, hour: +t.slice(0, 2), minute: +t.slice(3, 5) })); }} />
        </label>
        <label className="col-span-2 block"><span className="si-label">Time zone</span>
          <select className="si-input mt-1 h-9 w-full px-2" value={tz} onChange={(e) => {
            const z = e.target.value;
            // Keep the same wall-clock date/time in the new zone.
            setCad((c) => ({ ...c, tz: z, startAt: c.startAt != null ? fromInputs(localInputs(c.startAt, tz).date, localInputs(c.startAt, tz).time, z) ?? c.startAt : undefined }));
          }}>
            {(TZS.includes(tz) ? TZS : [tz, ...TZS]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

function UpcomingList({ runs, tz }: { runs: number[]; tz: string }) {
  if (!runs.length) return <p className="text-[var(--si-dim)]">No payments coming up — check the start date and end date.</p>;
  return (
    <ol className="si-upcoming space-y-0.5" aria-label="Upcoming runs">
      {runs.map((t, i) => <li key={t} className="si-num flex gap-2"><span className="w-4 text-[var(--si-dim)]">{i + 1}</span>{fmtRun(t, tz)}</li>)}
    </ol>
  );
}

/** Schedule builder + save. Saving a schedule never moves funds. */
export function ScheduleComposerInner(props: { lines: TransferLine[]; initial?: Cadence | null; isDemo: boolean; account?: Address; onSaved: () => void; saveId?: string; assets?: TokenAsset[]; onAddLines?: (l: TransferLine[]) => void; privy?: { embeddedAddress: string | null; delegated: boolean; grant: () => Promise<void> } | null }) {
  const [cad, setCadRaw] = useState<Cadence>(() => toV2(props.initial));
  const setCad = (f: (c: Cadence) => Cadence) => setCadRaw(f);
  const [endKind, setEndKind] = useState<"count" | "date">(props.initial?.count ? "count" : "date");
  const [count, setCount] = useState(props.initial?.count ?? 4);
  const [until, setUntil] = useState(() => new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10));
  const [mode, setMode] = useState<"reminder" | "permission" | "delegated">("reminder");
  const [groupLabel, setGroupLabel] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [, setAll] = useAtom(schedulesAtom);
  const [crews] = useAtom(crewsAtom);
  const [book] = useAtom(addressBookAtom);
  const [crewErr, setCrewErr] = useState<string | null>(null);
  const { connector } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { signTypedDataAsync } = useSignTypedData();
  // Auto-pay needs the server-side executor; only offer it where this deployment really has it (never promise what can't run).
  const { data: health } = useQuery({ queryKey: ["health-autopay"], staleTime: 5 * 60_000, retry: false, queryFn: async () => (await (await fetch("/api/health")).json()) as { autopay?: boolean } });
  const autoPayOn = health?.autopay === true;
  const autoPayEligible = autoPayOn && !props.isDemo && cad.freq !== "once" && /coinbase/i.test(connector?.id ?? "") && props.lines.every((l) => AUTO_PAY_CHAINS.includes(l.asset.chainId));
  const { data: autoSendStatus } = useQuery({ queryKey: ["dca-status"], staleTime: 30_000, retry: false, queryFn: fetchDcaStatus });
  const autoSendReady = !!props.privy?.embeddedAddress && autoSendStatus?.fast === true && !props.isDemo;
  const effMode = mode === "permission" && autoPayEligible ? "permission" : mode === "delegated" && autoSendReady ? "delegated" : "reminder";
  const tz = cad.tz ?? "UTC";

  const ends: ScheduleEnds = endKind === "count" ? { kind: "count", count } : { kind: "date", at: fromInputs(until, "23:59", tz) ?? Date.parse(until + "T23:59:59Z") };
  const preview = useMemo(() => schedulesFromLines(props.lines, cad, ends, Date.now(), effMode, groupLabel), [props.lines, cad, endKind, count, until, effMode, groupLabel]); // eslint-disable-line react-hooks/exhaustive-deps
  const runs = useMemo(() => upcomingRuns({ ...cad, count: cad.freq === "once" ? null : endKind === "count" ? count : null }, Date.now(), 5, { expiresAt: Math.floor(preview.schedules[0]?.expiresAt / 1000) || undefined }), [cad, endKind, count, preview.schedules]);

  const addCrew = (id: string) => {
    const c = crews.find((x) => x.id === id);
    if (!c || !props.assets || !props.onAddLines) return;
    const r = crewToLines(c, book, props.assets);
    setCrewErr(r.errors[0] ?? null);
    if (r.lines.length) { props.onAddLines(r.lines); if (!groupLabel) setGroupLabel(c.name); }
  };

  const save = useMutation({
    mutationFn: async () => {
      const { schedules, errors } = preview;
      if (errors.length) throw new Error(errors[0]);
      const account = props.account;
      const post = (s: LocalSchedule, extra: object) => api<{ id: string }>(account!, "/api/schedules", { method: "POST", body: JSON.stringify(remoteBody(s, extra)) });
      if (effMode === "permission") {
        if (!sessionToken(account!)) await signIn(account!, schedules[0].chainId, (m) => signMessageAsync({ message: m }));
        const { spender } = await api<{ spender: Address | null }>(account!, "/api/schedules");
        if (!spender) throw new Error("Auto-pay isn't enabled on this deployment — save as a reminder instead");
        for (const s of schedules) {
          const nowSec = Math.floor(Date.now() / 1000);
          const end = Math.floor(s.expiresAt / 1000);
          const perm = buildSpendPermission({ account: account!, spender, token: s.token ?? NATIVE_SP, amount: BigInt(s.amount), cadence: s.cadence, start: nowSec, end, salt: BigInt(Date.now()), recipient: s.recipient.address as Address });
          // The wallet shows the exact cap, period and expiry — the user approves (or rejects) each leg.
          const signature = await signTypedDataAsync({ domain: spendPermissionDomain(s.chainId), types: spendPermissionTypes, primaryType: "SpendPermission", message: perm });
          s.remoteId = (await post(s, { permission: { signature, data: { ...perm, allowance: perm.allowance.toString(), salt: perm.salt.toString() } } })).id;
        }
      } else if (effMode === "delegated") {
        if (!account) throw new Error("Sign in to turn on Auto-send");
        if (!sessionToken(account)) await signIn(account, schedules[0].chainId, (m) => signMessageAsync({ message: m }));
        if (!props.privy?.embeddedAddress) throw new Error("Auto-send needs a Full Send wallet created when you sign in");
        if (!props.privy.delegated) await props.privy.grant();
        const groups = new Map<string, typeof schedules>();
        for (const s of schedules) {
          const k = `${s.chainId}:${(s.token ?? NATIVE_SP).toLowerCase()}`;
          groups.set(k, [...(groups.get(k) ?? []), s]);
        }
        for (const legs of groups.values()) {
          const first = legs[0];
          const recipients = legs.map((s) => s.recipient.address);
          const amounts = legs.map((s) => s.amount);
          const totalCap = legs.reduce((sum, s) => sum + BigInt(s.totalCap ?? "0"), 0n).toString();
          const maxRuns = first.maxRuns ?? 1;
          const planAuth = await signAutoSendPlan({
            address: account, chainId: first.chainId, recipients, token: first.token ?? NATIVE_SP,
            amounts, totalCap, maxRuns, expiresAt: Math.floor(first.expiresAt / 1000),
            signTypedData: (args) => signTypedDataAsync(args as never),
          });
          for (const s of legs) s.remoteId = (await post(s, { planAuth: { ...planAuth, recipients, amounts, totalCap, maxRuns } })).id;
        }
      } else if (account && !props.isDemo && sessionToken(account)) {
        // Already signed in (push on): sync reminders so the server can push when they're due. Best effort.
        for (const s of schedules) s.remoteId = await post(s, {}).then((r) => r.id, () => undefined);
      }
      setAll((all) => [...all, ...schedules]);
      return schedules.length;
    },
    onSuccess: props.onSaved,
  });

  const legs = props.lines.length;
  return (
    <Panel title={<span className="flex items-center gap-1.5"><Repeat className="size-3.5" aria-hidden /> Schedule this send</span>}>
      <div className="si-sched space-y-4 p-4 text-xs">
        <GetAlertsPrompt account={props.account} />
        <div className="flex items-center gap-2">
          <p className="si-tele flex-1">{legs} RECIPIENT{legs === 1 ? "" : "S"} · {new Set(props.lines.map((l) => `${l.asset.chainId}:${l.asset.symbol}`)).size} TOKEN{new Set(props.lines.map((l) => `${l.asset.chainId}:${l.asset.symbol}`)).size === 1 ? "" : "S"} · {new Set(props.lines.map((l) => l.asset.chain)).size} CHAIN{new Set(props.lines.map((l) => l.asset.chain)).size === 1 ? "" : "S"}</p>
          {crews.length > 0 && props.onAddLines && (
            <select aria-label="Add a crew" className="si-input h-8 px-2" value="" onChange={(e) => addCrew(e.target.value)}>
              <option value="">+ Add crew</option>
              {crews.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.members.length})</option>)}
            </select>
          )}
        </div>
        {crewErr && <Notice tone="warn">{crewErr}</Notice>}
        {legs > 1 && (
          <ul className="si-legs divide-y divide-[var(--si-line)] rounded-lg border border-[var(--si-line)]">
            {props.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-2 px-2 py-1.5">
                <ChainBadge chain={l.asset.chain} />
                <span className="min-w-0 flex-1 truncate">{l.recipient.label}</span>
                <span className="si-num font-bold">{l.amount || "—"} {l.asset.symbol}</span>
              </li>
            ))}
          </ul>
        )}
        {legs > 1 && (
          <label className="block"><span className="si-label">Name (optional)</span>
            <input className="si-input mt-1 h-9 w-full px-2" maxLength={60} placeholder="e.g. Team payroll" value={groupLabel} onChange={(e) => setGroupLabel(e.target.value)} />
          </label>
        )}
        <CadenceEditor cad={cad} setCad={setCad} />
        {cad.freq !== "once" && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="si-label">Ends</span>
              <select className="si-input mt-1 h-9 w-full px-2" value={endKind} onChange={(e) => setEndKind(e.target.value as "count" | "date")}>
                <option value="date">On a date</option><option value="count">After a number of payments</option>
              </select>
            </label>
            {endKind === "count" ? (
              <label className="block"><span className="si-label">Runs</span>
                <input type="number" min={1} max={366} className="si-input si-num mt-1 h-9 w-full px-2" value={count} onChange={(e) => setCount(Math.min(366, Math.max(1, Number(e.target.value) || 1)))} />
              </label>
            ) : (
              <label className="block"><span className="si-label">Last day</span>
                <input type="date" className="si-input mt-1 h-9 w-full px-2" value={until} min={new Date().toISOString().slice(0, 10)} max={new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10)} onChange={(e) => setUntil(e.target.value)} />
              </label>
            )}
          </div>
        )}
        <fieldset className="space-y-2.5">
          <legend className="si-label mb-1">When it&apos;s due…</legend>
          <label className="flex cursor-pointer items-start gap-2">
            <input type="radio" name="sched-mode" checked={effMode === "reminder"} onChange={() => setMode("reminder")} className="mt-0.5 accent-[var(--si-accent)]" />
            <span><b>Remind me</b> (recommended) — when it&apos;s due it shows on your home screen with a ready-made payment to review and approve (plus a notification where alerts are on). Works with any wallet. Nothing moves on its own.</span>
          </label>
          <label className={cn("flex items-start gap-2", autoPayEligible ? "cursor-pointer" : "opacity-50")}>
            <input type="radio" name="sched-mode" disabled={!autoPayEligible} checked={effMode === "permission"} onChange={() => setMode("permission")} className="mt-0.5 accent-[var(--si-accent)]" />
            <span><b>Auto-pay</b> — you approve once per person. It can only pay that person, only that token, and only up to this amount each time. Spending is never unlimited. It stops on the end date. You can revoke it in one tap. Full Send never sees your private key. {!autoPayEligible && <i>{autoPayOn ? "(needs a Coinbase Smart Wallet on Base and a repeating schedule)" : "(not available yet — schedules are reminders you confirm and pay yourself)"}</i>}</span>
          </label>
          <label className={cn("flex items-start gap-2", props.privy?.embeddedAddress ? "cursor-pointer" : "opacity-50")}>
            <input type="radio" name="sched-mode" disabled={!props.privy?.embeddedAddress || props.isDemo} checked={mode === "delegated"} onChange={() => setMode("delegated")} className="mt-0.5 accent-[var(--si-accent)]" />
            <span><b>Auto-send</b> — for a Full Send wallet. Each send uses the amount, token, and person you set. A hard total cap and end date are required. Spending is never unlimited. You can pause, cancel, or revoke in one tap. Full Send never sees your private key. {!autoSendReady && <i>{props.privy?.embeddedAddress ? " (not enabled on this deployment yet — save as a reminder)" : " (sign in with a Full Send wallet)"}</i>}</span>
          </label>
        </fieldset>
        {mode === "delegated" && autoSendStatus && !autoSendStatus.fast && <Notice tone="warn">Auto-send isn&apos;t enabled on this deployment yet. You can still save this as a reminder and approve each send yourself.</Notice>}
        <div className="rounded-lg border border-[var(--si-line)] bg-[rgba(120,170,255,.05)] p-3">
          <p className="si-tele mb-1" aria-live="polite">{describeCadence({ ...cad, count: cad.freq === "once" ? null : endKind === "count" ? count : null })}</p>
          <p className="si-label mb-1">Next {Math.min(5, runs.length) || ""} payment{runs.length === 1 ? "" : "s"}</p>
          <UpcomingList runs={runs} tz={tz} />
        </div>
        {preview.errors.length > 0 && <Notice tone="warn">{preview.errors[0]}</Notice>}
        {save.error && !(reviewing && effMode === "permission") && <Notice tone="error">{(save.error as Error).message}</Notice>}
        {reviewing && effMode === "permission" && preview.schedules.length > 0 ? (
          <AutoPayApproval s={approvalSummary(preview.schedules, tz)} busy={save.isPending} error={save.error ? (save.error as Error).message : null} onBack={() => setReviewing(false)} onApprove={() => save.mutate()} />
        ) : reviewing && effMode === "delegated" && preview.schedules.length > 0 ? (
          <AutoSendApproval legs={preview.schedules} busy={save.isPending} error={save.error ? (save.error as Error).message : null} onBack={() => setReviewing(false)} onApprove={() => save.mutate()} account={props.account} />
        ) : (
          <Btn id={props.saveId} variant="outline" className="w-full" reason={props.isDemo ? "Scheduling is off in demo." : mode === "delegated" && !autoSendReady ? "Auto-send isn't available yet — save as a reminder instead." : preview.errors[0] ?? (!preview.schedules.length ? "Add a recipient and amount first." : null)} loading={save.isPending} onClick={() => (effMode === "permission" || effMode === "delegated" ? setReviewing(true) : save.mutate())}>
            <CalendarClock className="size-4" aria-hidden /> {props.isDemo ? "Scheduling is off in demo" : effMode === "permission" ? "Review Auto-pay" : effMode === "delegated" ? "Review Auto-send" : `Save schedule${legs > 1 ? ` · ${legs} recipients` : ""}`}
          </Btn>
        )}
      </div>
    </Panel>
  );
}

/** Inline edit for a group: cadence, end date, label and per-leg amounts. Auto-pay legs stay inside their signed permission. */
function GroupEditor({ g, account, onDone }: { g: ScheduleGroup; account?: Address; onDone: () => void }) {
  const [, setAll] = useAtom(schedulesAtom);
  const [cad, setCadRaw] = useState<Cadence>(() => toV2(g.cadence));
  const [label, setLabel] = useState(g.legs[0].groupLabel ?? "");
  const [until, setUntil] = useState(() => new Date(g.legs[0].expiresAt).toISOString().slice(0, 10));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(g.legs.map((l) => [l.id, fromBaseUnits(BigInt(l.amount), l.decimals)])));
  const isAuto = g.mode === "permission";
  const isDelegated = g.mode === "delegated";
  const save = useMutation({
    mutationFn: async () => {
      const now = Date.now();
      const exp = fromInputs(until, "23:59", cad.tz ?? "UTC") ?? Date.parse(until + "T23:59:59Z");
      const cadence: Cadence = { ...cad, count: g.cadence.count ?? null };
      const next: LocalSchedule[] = [];
      for (const l of g.legs) {
        if (isDelegated) {
          const expiresAt = Math.min(l.expiresAt, exp);
          if (expiresAt <= now) throw new Error("End date must be in the future");
          next.push({ ...l, groupLabel: label.trim() || l.groupLabel, expiresAt, updatedAt: now });
          continue;
        }
        const raw = toBaseUnits(amounts[l.id] ?? "", l.decimals);
        if (!raw || raw <= 0n) throw new Error(`Enter an amount for ${l.recipient.label}`);
        const r = editSchedule(l, { cadence, amount: raw.toString(), expiresAt: cad.freq === "once" ? Math.max(exp, (cad.startAt ?? now) + 86400_000) : exp, groupLabel: label }, now);
        if (typeof r === "string") throw new Error(r);
        next.push(r);
      }
      for (const n of next) if (n.remoteId && account) {
        const body = isDelegated
          ? { action: "edit", groupLabel: n.groupLabel ?? null, expiresAt: Math.floor(n.expiresAt / 1000) }
          : { action: "edit", cadence: n.cadence, amount: n.amount, groupLabel: n.groupLabel ?? null, expiresAt: Math.floor(n.expiresAt / 1000) };
        await api(account, `/api/schedules/${n.remoteId}`, { method: "PATCH", body: JSON.stringify(body) });
      }
      setAll((xs) => xs.map((x) => next.find((n) => n.id === x.id) ?? x));
    },
    onSuccess: onDone,
  });
  return (
    <div className="si-sched space-y-2 border-t border-[var(--si-line)] p-3 text-xs">
      {g.legs.length > 1 && <label className="block"><span className="si-label">Name</span><input className="si-input mt-1 h-9 w-full px-2" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} /></label>}
      {isAuto ? <Notice tone="info">Auto-pay: you can lower amounts, change the day or time, or end sooner. A higher amount or a different frequency needs a new approval — cancel and create it again. Spending stays capped. Full Send never sees your private key.</Notice> : null}
      {isDelegated ? <Notice tone="info">Auto-send: you can rename this plan or end it sooner. Amount, timing, and caps stay locked to what you approved. To change those, cancel and create a new plan.</Notice> : <CadenceEditor cad={cad} setCad={(f) => setCadRaw(f)} />}
      {!isDelegated && (
      <ul className="space-y-1">
        {g.legs.map((l) => (
          <li key={l.id} className="flex items-center gap-2">
            <ChainBadge chain={l.chain} /><span className="min-w-0 flex-1 truncate">{l.recipient.label}</span>
            <input aria-label={`Amount for ${l.recipient.label}`} inputMode="decimal" className="si-input si-num h-8 w-24 px-2 text-right" value={amounts[l.id] ?? ""} onChange={(e) => setAmounts((a) => ({ ...a, [l.id]: e.target.value.replace(/[^0-9.]/g, "") }))} />
            <span className="w-12 text-[var(--si-dim)]">{l.symbol}</span>
          </li>
        ))}
      </ul>
      )}
      {cad.freq !== "once" && <label className="block"><span className="si-label">Last day</span><input type="date" className="si-input mt-1 h-9 w-full px-2" value={until} min={new Date().toISOString().slice(0, 10)} max={new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10)} onChange={(e) => setUntil(e.target.value)} /></label>}
      {save.error && <Notice tone="error">{(save.error as Error).message}</Notice>}
      <div className="flex gap-2"><Btn size="sm" variant="ghost" onClick={onDone}>Cancel</Btn><Btn size="sm" className="flex-1" loading={save.isPending} onClick={() => save.mutate()}>Save changes</Btn></div>
    </div>
  );
}

const SchedulePrivyLazy = dynamic(() => import("@/features/app/components/schedules-privy-bridge").then((m) => m.ScheduleComposerWithPrivy), { ssr: false });
const SchedulesPanelPrivyLazy = dynamic(() => import("@/features/app/components/schedules-privy-bridge").then((m) => m.SchedulesPanelWithPrivy), { ssr: false });

export function ScheduleComposer(props: { lines: TransferLine[]; initial?: Cadence | null; isDemo: boolean; account?: Address; onSaved: () => void; saveId?: string; assets?: TokenAsset[]; onAddLines?: (l: TransferLine[]) => void }) {
  const boot = useAtomValue(privyBootAtom);
  const auth = useAtomValue(privyAuthAtom);
  if (boot === "on" && auth) return <SchedulePrivyLazy {...props} />;
  return <ScheduleComposerInner {...props} privy={null} />;
}

/** "Scheduled" tab: due batch, grouped schedules with pause / resume / edit / cancel and upcoming runs. */
export function SchedulesPanel(props: { assets: TokenAsset[]; account?: Address }) {
  const boot = useAtomValue(privyBootAtom);
  const auth = useAtomValue(privyAuthAtom);
  if (boot === "on" && auth) return <SchedulesPanelPrivyLazy {...props} />;
  return <SchedulesPanelInner {...props} privy={null} />;
}

export function SchedulesPanelInner({ assets, account, privy }: { assets: TokenAsset[]; account?: Address; privy?: { revoke: () => Promise<void> } | null }) {
  const ask = useConfirm();
  const [all, setAll] = useAtom(schedulesAtom);
  const setScreen = useSetAtom(screenAtom);
  const { sendTransactionAsync } = useSendTransaction();
  const { switchChainAsync } = useSwitchChain();
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [sharing, setSharing] = useState<LaunchCard | null>(null);
  const now = Date.now();
  const mine = all.filter((s) => s.status !== "revoked" && ownedBy(s, account));
  const due = mine.filter((s) => isDue(s, now));
  const missed = overdueSchedules(mine, now).missed;
  const groups = useMemo(() => groupSchedules(mine), [mine]);
  // Auto-pay runs on the server: fold its results (runs, status, next run, last error) back into this device's plans.
  const hasAuto = mine.some((s) => (s.mode === "permission" || s.mode === "delegated") && !!s.remoteId);
  const { data: serverRows } = useQuery({
    queryKey: ["autopay-state", account], enabled: hasAuto && !!account && !!sessionToken(account), staleTime: 30_000, refetchInterval: 60_000, retry: false,
    queryFn: async () => (await api<{ schedules: { id: string; status: LocalSchedule["status"]; runs: number; nextRunAt: number; lastTx: string | null; lastError: string | null }[] }>(account!, "/api/schedules")).schedules,
  });
  const serverById = useMemo(() => new Map((serverRows ?? []).map((r) => [r.id, r])), [serverRows]);
  useEffect(() => {
    if (!serverRows) return;
    setAll((xs) => {
      let changed = false;
      const out = xs.map((x) => {
        const r = (x.mode === "permission" || x.mode === "delegated") && x.remoteId ? serverById.get(x.remoteId) : undefined;
        // The server no longer lists it → it was revoked (in the wallet or elsewhere): stop showing it as active.
        if (!r && x.mode === "permission" && x.remoteId && x.status !== "revoked" && x.status !== "done") { changed = true; return { ...x, status: "revoked" as const }; }
        if (!r || (r.runs === x.runs && r.status === x.status && r.nextRunAt === x.nextRunAt && (r.lastTx ?? undefined) === x.lastTx)) return x;
        changed = true;
        return { ...x, runs: r.runs, status: r.status, nextRunAt: r.nextRunAt, lastTx: r.lastTx ?? undefined };
      });
      return changed ? out : xs;
    });
  }, [serverRows, serverById, setAll]);
  const patchLocal = (ids: string[], f: (s: LocalSchedule) => LocalSchedule) => setAll((xs) => xs.map((x) => (ids.includes(x.id) ? f(x) : x)));
  const remote = (s: LocalSchedule, action: string) => (s.remoteId && account ? api(account, `/api/schedules/${s.remoteId}`, { method: "PATCH", body: JSON.stringify({ action }) }).catch(() => undefined) : Promise.resolve(undefined));

  const sendDue = (list: LocalSchedule[]) => {
    const lines = list.map((s) => prefillFor(s, assets)).filter((x): x is TransferLine => !!x);
    if (!lines.length) { setMsg("You no longer hold the scheduled token on that chain."); return; }
    if (lines.length < list.length) setMsg(`${list.length - lines.length} leg(s) skipped — you don't hold that token right now.`);
    setScreen({ name: "send", prefill: lines, note: `Scheduled: ${list.length} due payment${list.length === 1 ? "" : "s"}`, fromSchedule: list.map((s) => s.id).join(",") });
  };

  const toggle = useMutation({
    mutationFn: async (g: ScheduleGroup) => {
      const pause = g.status === "active";
      const legs = g.legs.filter((l) => l.status === (pause ? "active" : "paused"));
      await Promise.all(legs.map((l) => remote(l, pause ? "pause" : "resume")));
      const t = Date.now();
      patchLocal(legs.map((l) => l.id), (x) => (pause ? { ...x, status: "paused" } : { ...x, status: "active", nextRunAt: x.nextRunAt > t ? x.nextRunAt : nextRun(x.cadence, t) }));
    },
  });

  const cancel = useMutation({
    mutationFn: async (g: ScheduleGroup) => {
      for (const s of g.legs) {
        if (s.mode === "permission" && s.remoteId && account) {
          const res = await api<{ schedules: { id: string; permissionData: Record<string, string | number> | null }[] }>(account, "/api/schedules");
          const d = res.schedules.find((r) => r.id === s.remoteId)?.permissionData;
          if (d) {
            // A normal wallet transaction per leg — the user confirms each one in their wallet.
            await switchChainAsync({ chainId: s.chainId });
            const data = encodeFunctionData({
              abi: spendPermissionAbi, functionName: "revoke",
              args: [{ account: d.account as Address, spender: d.spender as Address, token: d.token as Address, allowance: BigInt(d.allowance), period: Number(d.period), start: Number(d.start), end: Number(d.end), salt: BigInt(d.salt), extraData: d.extraData as `0x${string}` }],
            });
            await sendTransactionAsync({ to: SPEND_PERMISSION_MANAGER, data: attributeData(s.chainId, data) }); // Base Builder Code (Base only)
          }
        }
        if (s.mode === "delegated" && privy) await privy.revoke().catch(() => undefined);
        await remote(s, "revoke");
        patchLocal([s.id], (x) => ({ ...x, status: "revoked" }));
      }
    },
  });

  if (!mine.length) return <Panel title="Scheduled"><SyncHint /><div className="px-3 pt-2"><GetAlertsPrompt account={account} /></div><Empty art="plans" title="Nothing scheduled" body={<>Type a plan in the command bar, like <i>“send 10 USDC to alice.eth every other Friday at 9am”</i>, or tick <b>Repeat</b> on any send — one or many recipients.</>} /></Panel>;

  const err = toggle.error || cancel.error;
  return (
    <Panel title={`Scheduled · ${scheduledCount(groups)}`}>
      <SyncHint />
      {due.length > 0 && (
        <div className="m-2 rounded-xl border border-[var(--si-accent)]/50 bg-[rgba(255,90,40,.08)] p-3 text-xs" role="status">
          <p className="font-bold">{due.length} payment{due.length === 1 ? "" : "s"} due</p>
          <p className="mt-0.5 text-[var(--si-dim)]">Opens one prefilled batch. You&apos;ll review and sign it yourself.</p>
          <div className="mt-2 flex gap-2">
            <Btn size="sm" onClick={() => sendDue(due)}>Review & pay now</Btn>
            <Btn size="sm" variant="ghost" onClick={() => { due.forEach((s) => void remote(s, "skip")); patchLocal(due.map((s) => s.id), (x) => skipRun(x, Date.now())); }}>Skip this time</Btn>
          </div>
        </div>
      )}
      {missed.length > 0 && (
        <div className="m-2 rounded-xl border border-[var(--si-amber)]/60 bg-[rgba(255,190,40,.08)] p-3 text-xs" role="status">
          <p className="font-bold text-[var(--si-amber)]">Missed: {missed.length} scheduled payment{missed.length === 1 ? "" : "s"} never sent</p>
          <p className="mt-0.5 text-[var(--si-dim)]">{missed.slice(0, 3).map((s) => `${fmtAmount(Number(fromBaseUnits(BigInt(s.amount), s.decimals)))} ${s.symbol} → ${s.recipient.label} (was due ${fmtRun(s.nextRunAt, s.cadence.tz ?? "UTC")})`).join("; ")}{missed.length > 3 ? "…" : ""}. Nothing was sent automatically. Review it and pay now, or dismiss it.</p>
          <div className="mt-2 flex gap-2">
            <Btn size="sm" onClick={() => sendDue(missed)}>Review & pay now</Btn>
            <Btn size="sm" variant="ghost" onClick={() => { missed.forEach((s) => void remote(s, "skip")); patchLocal(missed.map((s) => s.id), (x) => ({ ...skipRun(x, Date.now()), status: x.cadence.freq === "once" ? "done" : x.status })); }}>Dismiss</Btn>
          </div>
        </div>
      )}
      <GetAlertsPrompt account={account} />
      <PushToggle account={account} synced={mine.some((s) => !!s.remoteId)} dueCount={due.length} />
      {msg && <div className="px-2"><Notice tone="warn">{msg}</Notice></div>}
      {err && <div className="px-2"><Notice tone="error">{(err as Error).message}</Notice></div>}
      <ul className="divide-y divide-[var(--si-line)]">
        {groups.map((g) => {
          const tz = g.cadence.tz ?? "UTC";
          const isOpen = open === g.key;
          const totals = Object.entries(g.legs.reduce<Record<string, number>>((acc, l) => { acc[l.symbol] = (acc[l.symbol] ?? 0) + Number(fromBaseUnits(BigInt(l.amount), l.decimals)); return acc; }, {}));
          const chains = [...new Set(g.legs.map((l) => l.chain))];
          const live = g.status === "active" || g.status === "paused";
          return (
            <li key={g.key} className={cn("text-xs", g.status === "paused" && "opacity-70")}>
              <div className="flex items-center gap-2 p-3">
                <span className="flex -space-x-1">{chains.slice(0, 3).map((c) => <ChainBadge key={c} chain={c} />)}</span>
                <button type="button" className="si-focus min-w-0 flex-1 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.key)}>
                  <p className="truncate font-bold">
                    {g.legs.length > 1 ? <><Users className="mr-1 inline size-3.5" aria-hidden />{g.label}</> : <>{totals.map(([sym, v]) => `${fmtAmount(v)} ${sym}`).join(" + ")} → {g.label}</>}
                    {g.legs.length === 1 && <span className="font-normal text-[var(--si-dim)]"> {shortAddr(g.legs[0].recipient.address)}</span>}
                  </p>
                  <p className="text-[var(--si-dim)]">
                    {g.legs.length > 1 && <>{totals.map(([sym, v]) => `${fmtAmount(v)} ${sym}`).join(" + ")} · </>}
                    {describeCadence(g.cadence)} · {g.mode === "permission" ? <AutoPayBadge /> : g.mode === "delegated" ? "Auto-send" : "reminder"}
                    {g.status === "active" && g.nextRunAt < Number.MAX_SAFE_INTEGER ? <> · next {fmtRun(g.nextRunAt, tz)}</> : g.status !== "active" ? <> · {g.status}</> : null}
                    {g.legs[0].runs > 0 && <> · ran {g.legs[0].runs}×</>}
                  </p>
                  {g.legs.map((l) => l.remoteId && plainPlanError(serverById.get(l.remoteId)?.lastError) ? <p key={l.id} className="mt-0.5 text-[11px] text-[var(--si-amber)]">{plainPlanError(serverById.get(l.remoteId)?.lastError)}</p> : null)}
                </button>
                {live && (
                  <>
                    <button type="button" className="si-focus p-1 text-[var(--si-dim)] hover:text-[var(--si-text)]" aria-label={`${g.status === "active" ? "Pause" : "Resume"} ${g.label}`} onClick={() => toggle.mutate(g)}>
                      {g.status === "active" ? <Pause className="size-4" /> : <Play className="size-4" />}
                    </button>
                    {g.mode !== "delegated" && (
                      <button type="button" className="si-focus p-1 text-[var(--si-dim)] hover:text-[var(--si-text)]" aria-label={`Edit ${g.label}`} onClick={() => { setEditing(editing === g.key ? null : g.key); setOpen(g.key); }}>
                        <Pencil className="size-4" />
                      </button>
                    )}
                  </>
                )}
                {live && (
                  <button type="button" className="si-focus p-1 text-[var(--si-dim)] hover:text-[var(--si-accent)]" aria-label={`Share ${g.label}`}
                    onClick={() => setSharing({ k: "plan", count: g.legs.length, chains: chains as LaunchCard["chains"], target: null, usd: null, cad: (["daily", "weekly", "biweekly", "monthly", "once"] as const).includes(g.cadence.freq as ShareCadence) ? (g.cadence.freq as ShareCadence) : null, nx: g.status === "active" ? nextDay(g.nextRunAt, tz) : null })}>
                    <Share2 className="size-4" />
                  </button>
                )}
                <button type="button" className="si-focus p-1 text-[var(--si-dim)] hover:text-[var(--si-red)]" aria-label={`Cancel ${g.label}`} disabled={cancel.isPending}
                  onClick={async () => (await ask(g.mode === "permission" ? { title: "Cancel and revoke?", body: `This stops Auto-pay for ${g.legs.length} ${g.legs.length === 1 ? "person" : "people"}. Your wallet will ask you to confirm. Nothing more will be paid.`, confirm: "Revoke", cancel: "Keep", danger: true } : g.mode === "delegated" ? { title: "Revoke Auto-send?", body: "This stops future automatic sends. You can turn Auto-send back on later. Nothing more will be sent.", confirm: "Revoke", cancel: "Keep", danger: true } : { title: "Delete this schedule?", body: "Future payments in this plan won't come due.", confirm: "Delete", cancel: "Keep", danger: true })) && cancel.mutate(g)}>
                  <Trash2 className="size-4" />
                </button>
              </div>
              {isOpen && editing !== g.key && (
                <div className="grid grid-cols-2 gap-3 border-t border-[var(--si-line)] px-3 py-2">
                  <div>
                    <p className="si-label mb-1">Upcoming</p>
                    <UpcomingList runs={g.status === "active" ? groupUpcoming(g, now) : []} tz={tz} />
                  </div>
                  <div>
                    <p className="si-label mb-1">Recipients</p>
                    <ul className="space-y-0.5">{g.legs.map((l) => <li key={l.id} className="truncate"><span className="si-num">{fmtAmount(Number(fromBaseUnits(BigInt(l.amount), l.decimals)))}</span> {l.symbol} → {l.recipient.label}</li>)}</ul>
                  </div>
                </div>
              )}
              {isOpen && editing !== g.key && g.mode === "delegated" && (
                <div className="space-y-1.5 border-t border-[var(--si-line)] px-3 py-2">
                  <p className="si-label">Auto-send limits</p>
                  <p className="text-[var(--si-dim)]">Capped at {totals.map(([sym, v]) => `${fmtAmount(v)} ${sym}`).join(" + ")} each send, hard total cap locked, never unlimited · ends {new Date(g.legs[0].expiresAt).toLocaleDateString()} · pays only {g.legs.length === 1 ? g.legs[0].recipient.label : `${g.legs.length} approved people`}. Pause, cancel, or revoke in one tap. Full Send never sees your private key.</p>
                </div>
              )}
              {isOpen && editing !== g.key && g.mode === "permission" && (
                <div className="space-y-1.5 border-t border-[var(--si-line)] px-3 py-2">
                  <p className="si-label flex items-center gap-1"><AutoPayBadge /> limits</p>
                  <p className="text-[var(--si-dim)]">Capped at {totals.map(([sym, v]) => `${fmtAmount(v)} ${sym}`).join(" + ")} per {periodLabel(g.cadence)}, never unlimited · ends {new Date(g.legs[0].expiresAt).toLocaleDateString()} · pays only {g.legs.length === 1 ? g.legs[0].recipient.label : `${g.legs.length} approved people`}. Revoke in one tap. Full Send never sees your private key.</p>
                  {g.legs.map((l) => (l.remoteId && serverById.get(l.remoteId)?.lastError ? <Notice key={l.id} tone="warn">Last attempt failed: {failReason(serverById.get(l.remoteId)!.lastError)}. Nothing was lost; it will try again next time.</Notice> : null))}
                  {live && (
                    <Btn size="sm" variant="ghost" disabled={cancel.isPending}
                      onClick={async () => (await ask({ title: "Revoke Auto-pay?", body: `This ends Auto-pay for ${g.legs.length} ${g.legs.length === 1 ? "person" : "people"}. Your wallet will ask you to confirm. Nothing more will be paid.`, confirm: "Revoke", cancel: "Keep", danger: true })) && cancel.mutate(g)}>
                      Revoke Auto-pay
                    </Btn>
                  )}
                </div>
              )}
              {editing === g.key && <GroupEditor g={g} account={account} onDone={() => setEditing(null)} />}
            </li>
          );
        })}
      </ul>
      <AutoPayHistory account={account} enabled={hasAuto} />
      <p className="si-tele px-3 pb-2">REMINDERS NEVER SIGN FOR YOU · {CHAINS.base.short} AUTO-PAY NEEDS A SMART WALLET</p>
      {sharing && <ShareSheet card={sharing} onClose={() => setSharing(null)} />}
    </Panel>
  );
}

/** Small badge for the header/tab when something is due. */
export function useDueCount() {
  const [all] = useAtom(schedulesAtom);
  const now = Date.now();
  return all.filter((s) => isDue(s, now)).length;
}
