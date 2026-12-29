import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { getAuthStore, nonceId } from "@/lib/server/auth-store";
import { guard } from "@/lib/server/guard";
import { issueNonce, nonceExpiresAt } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = await guard(req, "auth-nonce", 20);
  if (blocked) return blocked;
  if (privateConfig.sessionSecret.length < 32) return NextResponse.json({ error: "Sessions not configured" }, { status: 503 });
  const nonce = issueNonce(privateConfig.sessionSecret);
  await (await getAuthStore()).putNonce({ id: nonceId(nonce), kind: "siwe", expiresAt: nonceExpiresAt() });
  return NextResponse.json({ nonce }, { headers: { "cache-control": "no-store" } });
}
