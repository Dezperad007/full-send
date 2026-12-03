import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { isClientMetric } from "@/features/app/lib/usage";
import { recordClientMetric } from "@/lib/server/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, rate-limited. Only install / standalone-open — never trust the client for sends or sign-ins. */
export async function POST(req: Request) {
  const blocked = await guard(req, "usage-event", 20);
  if (blocked) return blocked;
  let metric = "";
  try {
    const body = (await req.json()) as { metric?: unknown };
    metric = typeof body.metric === "string" ? body.metric : "";
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  if (!isClientMetric(metric)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  await recordClientMetric(metric);
  return NextResponse.json({ ok: true });
}
