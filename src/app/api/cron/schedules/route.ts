import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { liveExecutor, runDue } from "@/lib/server/schedule-runner";
import { getStore } from "@/lib/server/schedule-store";
import { getPushStore, notifyAhead, notifyDue, notifyEndpoint, notifyOwners, webPushSender } from "@/lib/server/push";
import { getSnoozeStore } from "@/lib/server/push-snooze";
import { PUSH_COPY } from "@/features/app/lib/push-messages";
import { getRunStore } from "@/lib/server/autopay-runs";
import { autopayMessages } from "@/lib/server/autopay-notify";
import { getAlertStore } from "@/lib/server/alerts";
import { cronAuthorized } from "@/lib/server/session";
import { tickTracks } from "@/lib/server/tx-track";
import { verifyQstash } from "@/lib/server/qstash";
import { runDueAutoSend } from "@/lib/server/auto-send-runner";
import { privyFastConfigured } from "@/lib/server/privy-wallet";
import { notifyOwner } from "@/lib/server/notify";
import { notifyFid } from "@/lib/server/fc-notify";
import { notifyAutoSendReports, tickCowPlans } from "@/lib/server/dca-notify";
import { getDcaStore } from "@/lib/server/dca-store";
import { getMarkStore, takeOnce } from "@/lib/server/alert-marks";
import { inQuietHours, localHourInTz } from "@/features/app/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PATH = "/api/cron/schedules";
const DAY = 24 * 60 * 60_000;

async function quiet(owner: string, now: number) {
  const p = await (await getAlertStore())?.get(owner);
  return !!(p && inQuietHours(localHourInTz(now, p.tz), p.quietStart, p.quietEnd));
}

async function tick() {
  const store = await getStore();
  if (!store) return NextResponse.json({ ok: true, skipped: "no database" });
  const now = Date.now();
  const due = await store.due(now, 50);
  const runs = await getRunStore();
  const report = await runDue(store, now, liveExecutor(), 50, runs ? (e) => runs.add({ id: crypto.randomUUID(), owner: e.owner, scheduleId: e.scheduleId, label: e.label.slice(0, 80), chainId: e.chainId, symbol: e.symbol, decimals: e.decimals, amount: e.amount, recipient: e.recipient, status: e.status, tx: e.tx ?? null, spendTx: e.spendTx ?? null, error: e.error?.slice(0, 300) ?? null, at: e.at }) : undefined);
  const autoSend = privyFastConfigured() ? await runDueAutoSend(store, now) : [];
  const owners = new Map<string, number>();
  for (const r of report) if (r.outcome === "reminded") { const o = due.find((d) => d.id === r.id)?.owner; if (o) owners.set(o, (owners.get(o) ?? 0) + 1); }
  let push: { sent: number; pruned: number; failed?: number } | null = null;
  const [ps, sender, as0] = await Promise.all([getPushStore(), webPushSender(), getAlertStore()]);
  const dueOn = async (o: string) => (await as0?.get(o))?.due !== false && !(await quiet(o, now));
  const allow = async (m: Map<string, number>) => { const out = new Map<string, number>(); for (const [o, n] of m) if (await dueOn(o)) out.set(o, n); return out; };
  if (owners.size && ps && sender) push = await notifyDue(ps, sender, await allow(owners));
  let ahead = 0;
  if (ps && sender) {
    const auto = !!liveExecutor();
    const soon = (await store.upcoming(now + 55 * 60_000, now + 60 * 60_000, 100)).filter((r) => r.mode === "reminder" || !auto);
    const per = new Map<string, number>();
    for (const r of soon) per.set(r.owner, (per.get(r.owner) ?? 0) + 1);
    if (per.size) ahead = (await notifyAhead(ps, sender, await allow(per))).sent;
  }
  let snoozed = 0;
  const sn = await getSnoozeStore();
  if (sn && ps && sender) for (const z of await sn.takeDue(now, 50)) if (await notifyEndpoint(ps, sender, z.owner, z.endpoint, PUSH_COPY.snoozed())) snoozed++;
  let fc = 0;
  if (owners.size && as0) {
    for (const [o, n] of owners) {
      const prefs = await as0.get(o);
      if (prefs?.due === false) continue;
      if (prefs?.fid && !(await quiet(o, now))) fc += await notifyFid(prefs.fid, "Payment due", PUSH_COPY.due(n).body, "/?tab=scheduled");
    }
  }
  const msgs = autopayMessages(report);
  let autopayNotified = 0;
  if (msgs.size) {
    const wanted = new Map<string, { title: string; body: string; url: string }>();
    for (const [o, m] of msgs) if (await dueOn(o)) wanted.set(o, m);
    if (ps && sender) autopayNotified += (await notifyOwners(ps, sender, wanted)).sent;
    if (as0) for (const [o, m] of msgs) {
      const prefs = await as0.get(o);
      if (prefs?.due === false || !prefs?.fid) continue;
      if (!(await quiet(o, now))) autopayNotified += (await notifyFid(prefs.fid, m.title.replace(/^Full Send · /, ""), m.body, "/?tab=scheduled")) > 0 ? 1 : 0;
    }
  }
  const autoSendNotified = await notifyAutoSendReports(autoSend, now);
  let waiting = 0;
  const marks = await getMarkStore();
  if (marks) {
    for (const row of await store.listWaiting(now - DAY, 50)) {
      if (!(await takeOnce(marks, row.owner, "wait", row.id, now))) continue;
      const r = await notifyOwner(row.owner, PUSH_COPY.waiting(), "due", { now });
      if (r.sent || r.fc) waiting++;
    }
  }
  const tracks = await tickTracks(now);
  const dca = await getDcaStore();
  const cow = dca ? await tickCowPlans(dca, now) : { checked: 0, notified: 0 };
  return NextResponse.json({ ok: true, ran: report.length, push, ahead, snoozed, fc, waiting, autopay: { notified: autopayNotified }, autoSend: { ran: autoSend.length, executed: autoSend.filter((r) => r.outcome === "executed" || r.outcome === "done").length, notified: autoSendNotified }, tracks, cow, executed: report.filter((r) => r.outcome === "executed").length, failed: report.filter((r) => r.outcome === "failed").length, report: report.map((r) => ({ id: r.id, outcome: r.outcome })) });
}

export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}

export async function POST(req: Request) {
  const raw = await req.text();
  const keys = [privateConfig.qstashCurrentSigningKey, privateConfig.qstashNextSigningKey];
  const ok = cronAuthorized(req, privateConfig.cronSecret) || verifyQstash(req.headers.get("upstash-signature"), raw, keys, { path: PATH });
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}
