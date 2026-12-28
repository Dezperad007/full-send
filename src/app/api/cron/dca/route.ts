import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { getDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import { privyFastConfigured, privyFastMissing } from "@/lib/server/privy-wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function tick() {
  const store = await getDcaStore();
  if (!store) return NextResponse.json({ ok: true, skipped: "no database" });
  if (!privyFastConfigured()) {
    return NextResponse.json({
      ok: true,
      skipped: "privy-fast-unconfigured",
      missing: privyFastMissing(),
      message: "Privy Fast DCA is not configured. CoW TWAP plans are unaffected.",
    });
  }
  const report = await runDueDca(store, Date.now());
  return NextResponse.json({
    ok: true,
    ran: report.length,
    executed: report.filter((r) => r.outcome === "executed" || r.outcome === "done").length,
    failed: report.filter((r) => r.outcome === "failed").length,
    report: report.map((r) => ({ id: r.id, outcome: r.outcome })),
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
