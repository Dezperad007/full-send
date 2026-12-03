import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { usageReport } from "@/lib/server/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin / cron only. Totals + last 30 America/New_York days. Not a public page. */
export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const report = await usageReport();
  return NextResponse.json({ ok: true, ...report });
}
