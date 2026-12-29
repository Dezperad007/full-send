import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { issuePlanNonce, storePlanNonce } from "@/lib/server/plan-auth";
import { sessionAddress } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** Fresh single-use nonce for an Auto-send or Fast DCA approval signature. */
export async function POST(req: Request) {
  const blocked = await guard(req, "auth-plan-nonce", 20);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const issued = issuePlanNonce();
  await storePlanNonce(owner, issued.nonce, issued.expiresAt);
  return NextResponse.json(issued, { headers: { "cache-control": "no-store" } });
}
