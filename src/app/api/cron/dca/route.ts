import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { getDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import { getStore } from "@/lib/server/schedule-store";
import { runDueAutoSend } from "@/lib/server/auto-send-runner";
import { privyFastConfigured, privyFastMissing } from "@/lib/server/privy-wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function tick() {
  const store = await getDcaStore();
  const sched = await getStore();
  if (!store && !sched) return NextResponse.json({ ok: true, skipped: "no database" });
  if (!privyFastConfigured()) {
    return NextResponse.json({
      ok: true,
      skipped: "privy-fast-unconfigured",
      missing: privyFastMissing(),
      message: "Automatic sends and Fast DCA aren't enabled yet. Reminders and CoW TWAP still work.",
    });
  }
  const now = Date.now();
  const report = store ? await runDueDca(store, now) : [];
  const sends = sched ? await runDueAutoSend(sched, now) : [];
  return NextResponse.json({
    ok: true,
    ran: report.length,
    executed: report.filter((r) => r.outcome === "executed" || r.outcome === "done").length,
    failed: report.filter((r) => r.outcome === "failed").length,
    report: report.map((r) => ({ id: r.id, outcome: r.outcome })),
    autoSend: { ran: sends.length, executed: sends.filter((r) => r.outcome === "executed" || r.outcome === "done").length },
  });
}

/** Supabase pg_cron (every minute) and any Bearer $CRON_SECRET caller. */
export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}

export async function POST(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}
