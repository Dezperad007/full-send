import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { issueNonce } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = await guard(req, "auth-nonce", 20);
  if (blocked) return blocked;
  if (privateConfig.sessionSecret.length < 32) return NextResponse.json({ error: "Sessions not configured" }, { status: 503 });
  return NextResponse.json({ nonce: issueNonce(privateConfig.sessionSecret) }, { headers: { "cache-control": "no-store" } });
}
