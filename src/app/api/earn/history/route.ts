import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { DEFAULT_VAULT_PIN, PIN_START_BLOCK, earnLogsUrl, parseEarnLogs, scanEarnFlows, scanVaultEvents, type Flow, type VaultPin } from "@/features/app/lib/earn";
import { isAllowedEarnVault, startBlockFor } from "@/features/app/lib/earn-options";
import { guard } from "@/lib/server/guard";
import { durableEarnHistory, getEarnStore } from "@/lib/server/earn-store";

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
  const t0 = Date.now();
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
  const out = (flows: Flow[], source: string, head?: number) => NextResponse.json({ flows: flows.map((f) => ({ ...f, assets: f.assets.toString(), shares: f.shares.toString() })), source, head }, { headers: { "cache-control": "private, max-age=20" } });
  // v3.63: the pinned vault (few events) is kept in Supabase: one cursor per vault, so a request only scans new blocks.
  if (vault.toLowerCase() === p.address.toLowerCase()) {
    const store = await getEarnStore().catch(() => null);
    if (store) {
      const d = await durableEarnHistory({ store, vault, owner, startBlock: from, now: Date.now(), scan: (fromBlock) => scanVaultEvents({ vault, fromBlock, parallel: 12, budgetMs: 9_000 }) }).catch(() => null);
      if (d?.ok) return out(d.flows, d.stale ? "store-stale" : "store", d.head);
      // first backfill still catching up: progress was saved; the browser scans for itself meanwhile
      if (d && d.reason === "backfilling") return NextResponse.json({ error: "backfilling", head: d.head }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  const ck = `${vault.toLowerCase()}:${owner.toLowerCase()}`;
  const hit = cache.get(ck);
  const scan = await scanEarnFlows({ vault, owner, fromBlock: hit ? hit.head + 1 : from, parallel: 16, budgetMs: Math.max(2_000, Math.min(12_000, 20_000 - (Date.now() - t0))) }).catch(() => null);
  if (scan) {
    const flows = [...(hit?.flows ?? []), ...scan.flows];
    cache.set(ck, { flows, head: scan.head, at: Date.now() });
    if (cache.size > 5000) cache.clear();
    return out(flows, "rpc", scan.head);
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
