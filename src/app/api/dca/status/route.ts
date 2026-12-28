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
      ? "DCA plans need a database and wallet sessions on this deployment."
      : missing.length
        ? "Fast DCA is waiting on the Privy server authorization key. CoW TWAP still works."
        : "Fast DCA is ready.",
  }, { headers: { "cache-control": "no-store" } });
}
