import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { guard } from "@/lib/server/guard";
import { CHAIN_KEYS } from "@/features/app/lib/chains";
import type { TradeChain } from "@/features/app/lib/market";
import { searchTokens } from "@/lib/server/market";

export const dynamic = "force-dynamic";

const ZORA_HANDLE = /^@?[a-z0-9][a-z0-9_.-]{1,31}$/i;

/** Creator-coin address for a Zora profile handle via Zora's public (keyless) SDK API, or null. */
async function zoraCreatorCoin(handle: string): Promise<string | null> {
  try {
    const r = await fetch(`https://api-sdk.zora.engineering/profile?identifier=${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(3000), next: { revalidate: 3600 } });
    if (!r.ok) return null;
    const j = (await r.json()) as { profile?: { creatorCoin?: { address?: string } | null } | null };
    const a = j.profile?.creatorCoin?.address;
    return a && isAddress(a) ? a : null;
  } catch {
    return null;
  }
}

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
  // v3.58: a Zora handle (e.g. "bushid0toadz7" or "@name") also finds that creator's coin on Base, which routes like any Base token.
  if ((!chain || chain === "base") && ZORA_HANDLE.test(q.trim())) {
    const z = await zoraCreatorCoin(q.trim().replace(/^@/, ""));
    if (z && !tokens.some((t) => t.chain === "base" && t.address.toLowerCase() === z.toLowerCase())) {
      const hit = (await searchTokens(z, "base"))[0];
      if (hit) tokens.unshift({ ...hit, name: `${hit.name} · Zora creator coin` });
    }
  }
  return NextResponse.json({ tokens }, { headers: { "cache-control": "public, max-age=300", "vercel-cdn-cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
