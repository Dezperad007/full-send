import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { getAuthStore } from "@/lib/server/auth-store";
import { guard } from "@/lib/server/guard";
import { sessionAddress } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** Sign out everywhere: bump this wallet's session version so every existing token stops working. */
export async function POST(req: Request) {
  const blocked = await guard(req, "auth-revoke", 10);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const version = await (await getAuthStore()).bumpVersion(owner);
  return NextResponse.json({ ok: true, version }, { headers: { "cache-control": "no-store" } });
}
