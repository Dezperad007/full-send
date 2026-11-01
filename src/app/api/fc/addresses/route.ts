import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { guard } from "@/lib/server/guard";
import { farcasterAddresses } from "@/lib/server/farcaster-addresses";

export const dynamic = "force-dynamic";

/** Every wallet verified on a Farcaster account (by FID, or by one of its addresses when NEYNAR_API_KEY is set). */
export async function GET(req: Request) {
  const blocked = await guard(req, "fc-addresses", 30);
  if (blocked) return blocked;
  const sp = new URL(req.url).searchParams;
  const fid = Number(sp.get("fid"));
  const address = sp.get("address") ?? "";
  if (!(Number.isInteger(fid) && fid > 0) && !isAddress(address)) return NextResponse.json({ error: "Pass a Farcaster ID or a wallet address" }, { status: 400 });
  try {
    const v = await farcasterAddresses(fid > 0 ? { fid } : { address });
    return NextResponse.json(v, { headers: { "cache-control": "private, max-age=300" } });
  } catch {
    return NextResponse.json({ fid: fid || null, evm: [], solana: [], source: "none", error: "Farcaster is slow right now — showing only your connected wallet" });
  }
}
