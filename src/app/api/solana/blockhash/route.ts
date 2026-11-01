import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { solRpc } from "@/lib/server/solana-rpc";

export const dynamic = "force-dynamic";

/** Latest blockhash for building (not signing) a Solana tx client-side. */
export async function GET(req: Request) {
  const blocked = await guard(req, "sol-blockhash", 30);
  if (blocked) return blocked;
  try {
    const r = await solRpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
    return NextResponse.json(r.value, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Solana RPC unavailable" }, { status: 502 });
  }
}
