import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { liveExecutor, runDue } from "@/lib/server/schedule-runner";
import { getStore } from "@/lib/server/schedule-store";
import { getPushStore, notifyDue, webPushSender } from "@/lib/server/push";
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
  const report = await runDue(store, now, liveExecutor());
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
  return NextResponse.json({ ok: true, ran: report.length, push, fc, report: report.map((r) => ({ id: r.id, outcome: r.outcome })) });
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
