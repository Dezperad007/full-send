import { NextResponse } from "next/server";
import { getAddress } from "viem";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { CG_PLATFORM, SOLANA_LIFI_ID, TW_CHAIN, isEvmAddress, isSolanaMint, type TradeChain } from "@/features/app/lib/market";
import { clientIp, rateLimited } from "@/lib/server/guard";
import { dexToken, safeLogo } from "@/lib/server/token-index";
import { lifiHeaders } from "@/lib/server/lifi";

export const dynamic = "force-dynamic";

const memo = new Map<string, string | null>();
const LONG = { "cache-control": "public, max-age=86400", "vercel-cdn-cache-control": "public, s-maxage=604800, stale-while-revalidate=2592000" };

async function ok(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5000), cache: "no-store" });
    return r.ok;
  } catch {
    return false;
  }
}

/** Token logo fallback: CoinGecko (by contract) → LI.FI token API → DexScreener → TrustWallet assets → 404 so the client draws a monogram.
 *  Redirects only to allow-listed image hosts (safeLogo). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const c = sp.get("c") as TradeChain | null;
  const a = sp.get("a") ?? "";
  if (!c || !(c in CG_PLATFORM) || !(c === "solana" ? isSolanaMint(a) : isEvmAddress(a))) return new NextResponse(null, { status: 400 });
  const addr = c === "solana" ? a : getAddress(a);
  const key = `${c}:${addr}`;
  let url = memo.get(key);
  if (url === undefined) {
    // Uncached lookups fan out to 4 upstream APIs — cap per IP (CDN-cached hits never reach here).
    if (await rateLimited(`logo:${clientIp(req)}`, 120)) return new NextResponse(null, { status: 429, headers: { "retry-after": "60" } });
    url = null;
    try {
      const r = await fetch(`https://api.coingecko.com/api/v3/coins/${CG_PLATFORM[c]}/contract/${c === "solana" ? addr : addr.toLowerCase()}`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
      if (r.ok) {
        const j = (await r.json()) as { image?: { small?: string; large?: string } };
        const img = j.image?.small ?? j.image?.large;
        if (img && /^https:\/\/(coin-images|assets)\.coingecko\.com\//.test(img)) url = img;
      }
    } catch {
      /* next source */
    }
    if (!url) {
      try {
        const id = c === "solana" ? SOLANA_LIFI_ID : CHAINS[c as ChainKey].id;
        const r = await fetch(`https://li.quest/v1/token?chain=${id}&token=${addr}`, { headers: lifiHeaders(), signal: AbortSignal.timeout(5000), cache: "no-store" });
        if (r.ok) url = safeLogo(((await r.json()) as { logoURI?: string }).logoURI);
      } catch {
        /* next source */
      }
    }
    if (!url) url = safeLogo((await dexToken(addr).catch(() => [])).find((t) => t.chain === c && t.logoURI)?.logoURI);
    if (!url && TW_CHAIN[c]) {
      const tw = `https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/${TW_CHAIN[c]}/assets/${addr}/logo.png`;
      if (await ok(tw)) url = tw;
    }
    if (memo.size > 20_000) memo.clear(); // bound memory on long-lived instances
    memo.set(key, url);
  }
  if (!url) return new NextResponse(null, { status: 404, headers: { "cache-control": "public, max-age=3600", "vercel-cdn-cache-control": "public, s-maxage=86400" } });
  return NextResponse.redirect(url, { status: 302, headers: LONG });
}
