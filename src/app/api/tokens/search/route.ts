import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { CHAIN_KEYS } from "@/features/app/lib/chains";
import type { TradeChain } from "@/features/app/lib/market";
import { searchTokens } from "@/lib/server/market";

export const dynamic = "force-dynamic";

/** Search every token (symbol, name, or contract / mint address) on one chain or all chains. */
export async function GET(req: Request) {
  const blocked = await guard(req, "token-search", 90);
  if (blocked) return blocked;
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").slice(0, 64);
  const c = sp.get("chain");
  const chain = c && ((CHAIN_KEYS as readonly string[]).includes(c) || c === "solana") ? (c as TradeChain) : null;
  if (!q.trim()) return NextResponse.json({ tokens: [] });
  const tokens = await searchTokens(q, chain);
  return NextResponse.json({ tokens }, { headers: { "cache-control": "public, max-age=300", "vercel-cdn-cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
