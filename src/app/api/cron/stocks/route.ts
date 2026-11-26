import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { runStockHealth } from "@/lib/server/stock-health";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** v3.58: nightly read-only stock route check (Vercel Cron, once a day). Hides listings after 2 failed nights. */
export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = await runStockHealth();
  return NextResponse.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
}
