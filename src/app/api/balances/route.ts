import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { isChainKey } from "@/features/app/lib/chains";
import { guard } from "@/lib/server/guard";
import { walletBalances } from "@/lib/server/wallet-balances";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Every coin on every supported chain for one address, in one request (cached 30s server-side). */
export async function GET(req: Request) {
  const blocked = await guard(req, "balances", 40);
  if (blocked) return blocked;
  const sp = new URL(req.url).searchParams;
  const address = sp.get("address") ?? "";
  if (!isAddress(address)) return NextResponse.json({ error: "That isn't a valid wallet address" }, { status: 400 });
  const only = sp.get("chains")?.split(",").filter(isChainKey);
  try {
    const scan = await walletBalances(address, { fresh: sp.get("fresh") === "1" });
    const results = only?.length ? scan.results.filter((r) => only.includes(r.chain)) : scan.results;
    return NextResponse.json({ ...scan, results }, { headers: { "cache-control": "private, max-age=20" } });
  } catch {
    return NextResponse.json({ error: "Couldn't load balances right now — try again in a moment" }, { status: 502 });
  }
}
