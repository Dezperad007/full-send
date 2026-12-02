import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { DEFAULT_VAULT_PIN, PIN_START_BLOCK, earnLogsUrl, parseEarnLogs, scanEarnFlows, type Flow, type VaultPin } from "@/features/app/lib/earn";
import { isAllowedEarnVault, startBlockFor } from "@/features/app/lib/earn-options";
import { guard } from "@/lib/server/guard";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ADDR = /^0x[0-9a-fA-F]{40}$/;
function pin(): VaultPin {
  const [address, chainId, asset] = privateConfig.earnVaultPin.split(",").map((x) => x.trim());
  return address && chainId && asset ? { address, chainId: Number(chainId), asset } : DEFAULT_VAULT_PIN;
}

/** Per-instance cache: owner+vault → flows scanned up to `head`, so repeat views only scan new blocks. */
const cache = new Map<string, { flows: Flow[]; head: number; at: number }>();

/** Read-only: one wallet's Deposit/Withdraw events on an allowlisted Earn vault (Base).
 *  Optional `vault` query param must be a curated ERC-4626 vault; default is the pinned Privy vault.
 *  v3.33: read straight from free public RPCs (chunked eth_getLogs); Blockscout is only a fallback because its API now
 *  returns a Cloudflare challenge (403) to servers and browsers. Amounts are decimal strings; the client computes Earned.
 *  Returns 503 when no source can answer. */
export async function GET(req: Request) {
  const blocked = await guard(req, "earn-history", 30);
  if (blocked) return blocked;
  const q = new URL(req.url).searchParams;
  const owner = q.get("address") ?? "";
  if (!ADDR.test(owner)) return NextResponse.json({ error: "bad address" }, { status: 400 });
  const p = pin();
  if (p.chainId !== 8453) return NextResponse.json({ error: "unsupported" }, { status: 503, headers: { "cache-control": "no-store" } });
  const asked = (q.get("vault") ?? "").trim();
  if (asked) {
    if (!ADDR.test(asked) || !isAllowedEarnVault(asked)) return NextResponse.json({ error: "unknown vault" }, { status: 400 });
  }
  const vault = (asked || p.address);
  const from = startBlockFor(vault, p.address, p.address.toLowerCase() === DEFAULT_VAULT_PIN.address.toLowerCase() ? PIN_START_BLOCK : 0);
  const ck = `${vault.toLowerCase()}:${owner.toLowerCase()}`;
  const hit = cache.get(ck);
  const scan = await scanEarnFlows({ vault, owner, fromBlock: hit ? hit.head + 1 : from, parallel: 16, budgetMs: 12_000 }).catch(() => null);
  if (scan) {
    const flows = [...(hit?.flows ?? []), ...scan.flows];
    cache.set(ck, { flows, head: scan.head, at: Date.now() });
    if (cache.size > 5000) cache.clear();
    return NextResponse.json({ flows: flows.map((f) => ({ ...f, assets: f.assets.toString(), shares: f.shares.toString() })), source: "rpc", head: scan.head }, { headers: { "cache-control": "private, max-age=20" } });
  }
  try {
    const get = async (kind: "deposit" | "withdraw") => {
      const r = await fetch(earnLogsUrl(vault, owner, kind, from), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000), cache: "no-store" });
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
