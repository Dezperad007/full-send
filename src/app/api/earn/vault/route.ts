import { NextResponse } from "next/server";
import { clientEnv } from "@/config/client-env";
import { privateConfig } from "@/config/private-config";
import { DEFAULT_VAULT_PIN, parseVault, pinVault, type EarnStatus, type VaultPin } from "@/features/app/lib/earn";
import { guard } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

function pin(): VaultPin {
  const [address, chainId, asset] = privateConfig.earnVaultPin.split(",").map((x) => x.trim());
  return address && chainId && asset ? { address, chainId: Number(chainId), asset } : DEFAULT_VAULT_PIN;
}

/** Read-only: public vault details (APY, TVL, addresses) for the configured Privy Earn vault. Credentials stay server-side. */
export async function GET(req: Request) {
  const blocked = await guard(req, "earn-vault", 30);
  if (blocked) return blocked;
  const id = privateConfig.privyEarnVaultId;
  const out = (b: EarnStatus) => NextResponse.json(b, { headers: { "cache-control": b.enabled ? "public, s-maxage=120, stale-while-revalidate=600" : "no-store" } });
  if (!id || !privateConfig.privyAppSecret || !clientEnv.privyAppId) return out({ enabled: false, reason: "not-configured" });
  try {
    const auth = Buffer.from(`${clientEnv.privyAppId}:${privateConfig.privyAppSecret}`).toString("base64");
    const r = await fetch(`https://api.privy.io/v1/earn/ethereum/vaults/${encodeURIComponent(id)}`, {
      headers: { authorization: `Basic ${auth}`, "privy-app-id": clientEnv.privyAppId },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      console.error("[earn] vault lookup failed", r.status);
      return out({ enabled: false, reason: "unavailable" });
    }
    const v = pinVault(parseVault(await r.json()), pin());
    if (!v.enabled) console.error("[earn] vault did not match the server-side pin — Earn hidden");
    return out(v);
  } catch {
    return out({ enabled: false, reason: "unavailable" });
  }
}
