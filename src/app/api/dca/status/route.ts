import { NextResponse } from "next/server";
import { features } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { privyFastConfigured, privyFastMissing } from "@/lib/server/privy-wallet";

export const dynamic = "force-dynamic";

/** Public Fast DCA readiness. Never returns secret values — only which env names are missing. */
export async function GET(req: Request) {
  const blocked = await guard(req, "dca-status", 60);
  if (blocked) return blocked;
  const missing = privyFastMissing();
  return NextResponse.json({
    ok: true,
    cow: true,
    fast: features.dcaFast && privyFastConfigured(),
    db: features.dca,
    missing: features.dca ? missing : ["DATABASE_URL", "SESSION_SECRET", ...missing],
    message: !features.dca
      ? "Saved DCA plans need a database on this deployment. You can still place a CoW TWAP from your wallet."
      : missing.length
        ? "Fast DCA (1-min buys & small slices) isn't enabled on this deployment yet. Standard CoW TWAP buys still work from any connected wallet."
        : "Fast DCA is ready.",
  }, { headers: { "cache-control": "no-store" } });
}
