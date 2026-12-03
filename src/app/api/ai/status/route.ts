import { clientEnv } from "@/config/client-env";
import { NextResponse } from "next/server";
import { features, privateConfig } from "@/config/private-config";
import { clientIp, rateLimited } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

/** v3.67: light per-IP limit (120/min). Responses are CDN-cached, so normal traffic never reaches this. */
export async function GET(req: Request) {
  if (await rateLimited(`ai-status:${clientIp(req)}`, 120)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "retry-after": "60", "cache-control": "no-store" } });
  }
  return NextResponse.json({
    ai: features.ai,
    model: features.ai ? privateConfig.xaiModel : null,
    farcasterLookup: features.neynar,
    walletConnect: Boolean(clientEnv.walletConnectProjectId),
    privy: Boolean(clientEnv.privyAppId),
    privyServer: Boolean(privateConfig.privyAppSecret),
  }, { headers: { "cache-control": "public, max-age=60", "vercel-cdn-cache-control": "public, s-maxage=300, stale-while-revalidate=3600" } });
}
