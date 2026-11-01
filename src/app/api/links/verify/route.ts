import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { verifyLink } from "@/lib/server/links";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = await guard(req, "links-verify", 60);
  if (blocked) return blocked;
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const r = verifyLink(privateConfig.linkSecret, t);
  if (!r.ok) {
    const msg = { malformed: "This link is broken.", tampered: "This link was modified — don't pay it.", expired: "This request has expired.", disabled: "Payment links are off on this deployment." }[r.reason];
    return NextResponse.json({ error: msg, reason: r.reason }, { status: r.reason === "disabled" ? 503 : 400 });
  }
  return NextResponse.json({ payload: r.payload }, { headers: { "cache-control": "no-store" } });
}
