import { clientEnv } from "@/config/client-env";
import { NextResponse } from "next/server";
import { features, privateConfig } from "@/config/private-config";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    ai: features.ai,
    model: features.ai ? privateConfig.xaiModel : null,
    farcasterLookup: features.neynar,
    walletConnect: Boolean(clientEnv.walletConnectProjectId),
    privy: Boolean(clientEnv.privyAppId),
    privyServer: Boolean(privateConfig.privyAppSecret),
  }, { headers: { "cache-control": "public, max-age=60", "vercel-cdn-cache-control": "public, s-maxage=300, stale-while-revalidate=3600" } });
}
