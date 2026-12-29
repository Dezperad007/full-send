import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { getRunStore, publicRun } from "@/lib/server/autopay-runs";
import { guard } from "@/lib/server/guard";
import { sessionAddress } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** Auto-pay execution history for the signed-in wallet only (newest first). */
export async function GET(req: Request) {
  const blocked = await guard(req, "autopay-runs", 60);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet" }, { status: 401 });
  const store = await getRunStore();
  if (!store) return NextResponse.json({ runs: [] }, { headers: { "cache-control": "no-store" } });
  const limit = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get("limit")) || 30));
  return NextResponse.json({ runs: (await store.list(owner, limit)).map(publicRun) }, { headers: { "cache-control": "no-store" } });
}
