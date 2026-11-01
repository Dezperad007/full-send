import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { chainById } from "@/features/app/lib/chains";
import { lifiTokens } from "@/lib/server/tokens";

export const dynamic = "force-dynamic";

const POPULAR = ["ETH", "USDC", "USDT", "DAI", "WETH", "WBTC", "cbBTC", "POL", "BNB", "AVAX", "XDAI", "MNT", "CELO", "ARB", "OP", "DEGEN", "AERO", "USDB", "ZK", "UNI", "LINK"];

/** Swap / receive targets for a chain: popular tokens first, from LI.FI's list. */
export async function GET(req: Request) {
  const blocked = await guard(req, "tokens", 60);
  if (blocked) return blocked;
  const id = Number(new URL(req.url).searchParams.get("chainId"));
  const chain = chainById(id);
  if (!chain) return NextResponse.json({ error: "Unsupported chain" }, { status: 400 });
  const list = (await lifiTokens([id]))[id] ?? [];
  const seen = new Set<string>();
  const popular = POPULAR.flatMap((sym) => {
    const t = list
      .filter((x) => x.symbol.toUpperCase() === sym.toUpperCase() && Number(x.priceUSD ?? 0) > 0)
      .sort((a, b) => Number(b.priceUSD ?? 0) - Number(a.priceUSD ?? 0))[0];
    if (!t || seen.has(t.symbol.toUpperCase())) return [];
    seen.add(t.symbol.toUpperCase());
    return [{ address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, logoURI: t.logoURI ?? null, priceUSD: Number(t.priceUSD ?? 0) }];
  });
  // Same list for everyone → let Vercel's CDN serve it (1h fresh, 1 day stale-while-revalidate).
  return NextResponse.json(
    { chainId: id, tokens: popular },
    { headers: { "cache-control": "public, max-age=300", "vercel-cdn-cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" } },
  );
}
