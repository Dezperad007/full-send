import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { CHAINS } from "@/features/app/lib/chains";
import { STOCKS, usMarketSession } from "@/features/app/lib/stocks";
import { hiddenStockKeys } from "@/lib/server/stock-health";
import { lifiTokens } from "@/lib/server/tokens";

export const dynamic = "force-dynamic";

let solCache: { at: number; prices: Record<string, number> } | null = null;

async function solanaPrices(mints: string[]): Promise<Record<string, number>> {
  if (solCache && Date.now() - solCache.at < 60_000) return solCache.prices;
  try {
    const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${mints.join(",")}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!r.ok) return solCache?.prices ?? {};
    const j = (await r.json()) as Record<string, { usdPrice?: number }>;
    const prices: Record<string, number> = {};
    for (const m of mints) if (j[m]?.usdPrice) prices[m] = Number(j[m].usdPrice);
    solCache = { at: Date.now(), prices };
    return prices;
  } catch {
    return solCache?.prices ?? {};
  }
}

/**
 * Tokenized-stock prices (`chain:address` → USD), the viewer's country (edge geo header, used ONLY to
 * warn / disable — never to bypass) and the current US market session.
 */
export async function GET(req: Request) {
  const blocked = await guard(req, "stocks", 60);
  if (blocked) return blocked;
  // Vercel sets this at the edge; absent locally.
  const country = req.headers.get("x-vercel-ip-country")?.toUpperCase() ?? null;
  const evm = await lifiTokens([CHAINS.ethereum.id, CHAINS.bsc.id]);
  const mints = STOCKS.flatMap((s) => s.deployments.filter((d) => d.chain === "solana").map((d) => d.address));
  const sol = await solanaPrices(mints);
  const prices: Record<string, number> = {};
  for (const s of STOCKS)
    for (const d of s.deployments) {
      if (d.chain === "solana") {
        if (sol[d.address]) prices[`solana:${d.address}`] = sol[d.address];
        continue;
      }
      const t = (evm[CHAINS[d.chain].id] ?? []).find((x) => x.address.toLowerCase() === d.address.toLowerCase());
      if (t && Number(t.priceUSD) > 0) prices[`${d.chain}:${d.address.toLowerCase()}`] = Number(t.priceUSD);
    }
  const hidden = await hiddenStockKeys();
  return NextResponse.json({ country, session: usMarketSession(Date.now()), prices, hidden }, { headers: { "cache-control": "private, max-age=60" } });
}
