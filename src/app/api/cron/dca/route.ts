import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { getDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import { getStore } from "@/lib/server/schedule-store";
import { runDueAutoSend } from "@/lib/server/auto-send-runner";
import { privyFastConfigured, privyFastMissing } from "@/lib/server/privy-wallet";
import { notifyAutoSendReports, notifyDcaReports, tickCowPlans } from "@/lib/server/dca-notify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function tick() {
  const store = await getDcaStore();
  const sched = await getStore();
  if (!store && !sched) return NextResponse.json({ ok: true, skipped: "no database" });
  const now = Date.now();
  const cow = store ? await tickCowPlans(store, now) : { checked: 0, notified: 0 };
  if (!privyFastConfigured()) {
    return NextResponse.json({
      ok: true,
      skipped: "privy-fast-unconfigured",
      missing: privyFastMissing(),
      cow,
      message: "Automatic sends and Fast DCA aren't enabled yet. Reminders and CoW TWAP still work.",
    });
  }
  const report = store ? await runDueDca(store, now) : [];
  const sends = sched ? await runDueAutoSend(sched, now) : [];
  const dcaNotified = await notifyDcaReports(report, now);
  const autoSendNotified = await notifyAutoSendReports(sends, now);
  return NextResponse.json({
    ok: true,
    ran: report.length,
    executed: report.filter((r) => r.outcome === "executed" || r.outcome === "done").length,
    failed: report.filter((r) => r.outcome === "failed").length,
    report: report.map((r) => ({ id: r.id, outcome: r.outcome })),
    dcaNotified,
    cow,
    autoSend: { ran: sends.length, executed: sends.filter((r) => r.outcome === "executed" || r.outcome === "done").length, notified: autoSendNotified },
  });
}

export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}

export async function POST(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}
