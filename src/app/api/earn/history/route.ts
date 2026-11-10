import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { DEFAULT_VAULT_PIN, PIN_START_BLOCK, earnLogsUrl, parseEarnLogs, type VaultPin } from "@/features/app/lib/earn";
import { guard } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

const ADDR = /^0x[0-9a-fA-F]{40}$/;
function pin(): VaultPin {
  const [address, chainId, asset] = privateConfig.earnVaultPin.split(",").map((x) => x.trim());
  return address && chainId && asset ? { address, chainId: Number(chainId), asset } : DEFAULT_VAULT_PIN;
}

/** Read-only: one wallet's Deposit/Withdraw events on the pinned Earn vault (Base), from Blockscout's free API.
 *  Amounts are returned as decimal strings; the client computes Earned. Returns 503 when the explorer is unavailable. */
export async function GET(req: Request) {
  const blocked = await guard(req, "earn-history", 30);
  if (blocked) return blocked;
  const owner = new URL(req.url).searchParams.get("address") ?? "";
  if (!ADDR.test(owner)) return NextResponse.json({ error: "bad address" }, { status: 400 });
  const p = pin();
  if (p.chainId !== 8453) return NextResponse.json({ error: "unsupported" }, { status: 503, headers: { "cache-control": "no-store" } });
  const from = p.address.toLowerCase() === DEFAULT_VAULT_PIN.address ? PIN_START_BLOCK : 0;
  try {
    const get = async (kind: "deposit" | "withdraw") => {
      const r = await fetch(earnLogsUrl(p.address, owner, kind, from), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000), cache: "no-store" });
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return null; // e.g. a Cloudflare challenge page
      return parseEarnLogs(await r.json(), kind, owner);
    };
    const [d, w] = await Promise.all([get("deposit"), get("withdraw")]);
    if (!d || !w) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
    const flows = [...d, ...w].map((f) => ({ ...f, assets: f.assets.toString(), shares: f.shares.toString() }));
    return NextResponse.json({ flows }, { headers: { "cache-control": "private, max-age=20" } });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
