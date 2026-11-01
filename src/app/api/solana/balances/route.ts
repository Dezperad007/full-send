import { NextResponse } from "next/server";
import { isSolAddress } from "@/features/app/lib/solana";
import { guard } from "@/lib/server/guard";
import { enrichSolana, solanaBalances } from "@/lib/server/solana-rpc";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = await guard(req, "sol-balances", 30);
  if (blocked) return blocked;
  const a = new URL(req.url).searchParams.get("address") ?? "";
  if (!isSolAddress(a)) return NextResponse.json({ error: "Invalid Solana address" }, { status: 400 });
  try {
    return NextResponse.json({ assets: await enrichSolana(await solanaBalances(a)) }, { headers: { "cache-control": "private, max-age=20" } });
  } catch {
    return NextResponse.json({ error: "Solana RPC unavailable — try again" }, { status: 502 });
  }
}
