import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { liveExecutor, runDue } from "@/lib/server/schedule-runner";
import { getStore } from "@/lib/server/schedule-store";
import { getPushStore, notifyDue, notifyOwners, webPushSender } from "@/lib/server/push";
import { getRunStore } from "@/lib/server/autopay-runs";
import { autopayMessages } from "@/lib/server/autopay-notify";
import { getAlertStore } from "@/lib/server/alerts";
import { notifyFid } from "@/lib/server/fc-notify";
import { cronAuthorized } from "@/lib/server/session";
import { verifyQstash } from "@/lib/server/qstash";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PATH = "/api/cron/schedules";

async function tick() {
  const store = await getStore();
  if (!store) return NextResponse.json({ ok: true, skipped: "no database" });
  const now = Date.now();
  const due = await store.due(now, 50);
  const runs = await getRunStore();
  const report = await runDue(store, now, liveExecutor(), 50, runs ? (e) => runs.add({ id: crypto.randomUUID(), owner: e.owner, scheduleId: e.scheduleId, label: e.label.slice(0, 80), chainId: e.chainId, symbol: e.symbol, decimals: e.decimals, amount: e.amount, recipient: e.recipient, status: e.status, tx: e.tx ?? null, spendTx: e.spendTx ?? null, error: e.error?.slice(0, 300) ?? null, at: e.at }) : undefined);
  // Push a nudge for reminders that just became due (never executes anything).
  const owners = new Map<string, number>();
  for (const r of report) if (r.outcome === "reminded") { const o = due.find((d) => d.id === r.id)?.owner; if (o) owners.set(o, (owners.get(o) ?? 0) + 1); }
  let push: { sent: number; pruned: number } | null = null;
  const [ps, sender] = await Promise.all([getPushStore(), webPushSender()]);
  if (owners.size && ps && sender) push = await notifyDue(ps, sender, owners);
  // Farcaster mini-app notifications for owners who opted in (prefs.due + fid).
  let fc = 0;
  if (owners.size) {
    const as = await getAlertStore();
    if (as) for (const [o, n] of owners) {
      const prefs = await as.get(o);
      if (prefs?.due === false) continue;
      if (prefs?.fid) fc += await notifyFid(prefs.fid, "Payment due", `${n} scheduled payment${n === 1 ? " is" : "s are"} ready to review.`, "/?tab=scheduled");
    }
  }
  // Auto-pay results: one notification per wallet (executed / failed / revoked), web push + Farcaster, honouring prefs.due.
  const msgs = autopayMessages(report);
  let autopayNotified = 0;
  if (msgs.size) {
    if (ps && sender) autopayNotified += (await notifyOwners(ps, sender, msgs)).sent;
    const as = await getAlertStore();
    if (as) for (const [o, m] of msgs) {
      const prefs = await as.get(o);
      if (prefs?.due === false || !prefs?.fid) continue;
      autopayNotified += (await notifyFid(prefs.fid, m.title, m.body, "/?tab=scheduled")) > 0 ? 1 : 0;
    }
  }
  return NextResponse.json({ ok: true, ran: report.length, push, fc, autopay: { notified: autopayNotified }, executed: report.filter((r) => r.outcome === "executed").length, failed: report.filter((r) => r.outcome === "failed").length, report: report.map((r) => ({ id: r.id, outcome: r.outcome })) });
}

/**
 * Three interchangeable triggers (runs are idempotent — each row is claimed atomically):
 *  - Vercel Cron (daily fallback, vercel.json) and Supabase pg_cron + pg_net → GET with Bearer $CRON_SECRET
 *  - Upstash QStash schedule (every 5 min) → POST signed with Upstash-Signature
 */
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
