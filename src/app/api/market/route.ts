import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { CATEGORIES, type CategoryId } from "@/features/app/lib/market";
import { marketCategory } from "@/lib/server/market";

export const dynamic = "force-dynamic";

/** Trade page: coins in a category with price, 24h change and the chains they can be bought on. Same for everyone → CDN-cached. */
export async function GET(req: Request) {
  const blocked = await guard(req, "market", 60);
  if (blocked) return blocked;
  const cat = new URL(req.url).searchParams.get("cat") ?? "all";
  if (!CATEGORIES.some((c) => c.id === cat)) return NextResponse.json({ error: "Unknown category" }, { status: 400 });
  const data = await marketCategory(cat as CategoryId);
  return NextResponse.json(data, {
    headers: { "cache-control": "public, max-age=120", "vercel-cdn-cache-control": `public, s-maxage=${data.source === "coingecko" ? 600 : 60}, stale-while-revalidate=3600` },
  });
}
