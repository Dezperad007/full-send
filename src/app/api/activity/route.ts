import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { parseRoutescan, routescanCursor, scanBaseTransfers, type ActivityItem } from "@/features/app/lib/activity";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const cache = new Map<string, { at: number; body: { items: ActivityItem[]; sources: Record<string, boolean>; next: string | null } }>();
const KNOWN = new Set(["USDC", "USDT", "DAI", "WETH", "WBTC", "EURC", "USDS", "ETH"]);
const rsUrl = (owner: string, next?: string | null) => {
  const u = new URL(`https://api.routescan.io/v2/network/mainnet/evm/all/address/${owner}/erc20-transfers`);
  u.searchParams.set("limit", "100");
  if (next) u.searchParams.set("next", next);
  return u.toString();
};
const filterOther = (rs: unknown, owner: string) => parseRoutescan(rs, owner, [8453]).filter((x) => x.dir === "out" || KNOWN.has(x.symbol.toUpperCase()));

/** Public onchain activity for an address (token transfers in/out). Read-only, keyless, cached 2 minutes per instance. */
export async function GET(req: Request) {
  const blocked = await guard(req, "activity", 20);
  if (blocked) return blocked;
  const sp = new URL(req.url).searchParams;
  const a = sp.get("address") ?? "";
  if (!ADDR.test(a)) return NextResponse.json({ error: "bad address" }, { status: 400 });
  const owner = a.toLowerCase();
  const cursor = sp.get("next");
  // Later Routescan pages: don't rescan Base (already complete for the window) and don't use the first-page cache.
  if (cursor) {
    if (cursor.length > 2048) return NextResponse.json({ error: "bad cursor" }, { status: 400 });
    const rs = await fetch(rsUrl(owner, cursor), { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return NextResponse.json({ items: filterOther(rs, owner), sources: { routescan: rs !== null }, next: routescanCursor(rs) }, { headers: { "cache-control": "no-store" } });
  }
  const hit = cache.get(owner);
  if (hit && Date.now() - hit.at < 120_000) return NextResponse.json(hit.body, { headers: { "cache-control": "no-store" } });
  const [base, rs] = await Promise.all([
    scanBaseTransfers({ owner, days: Math.min(120, Math.max(1, Number(sp.get("days")) || 60)) }),
    fetch(rsUrl(owner), { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  // Other chains: every outgoing transfer, but incoming only for well-known assets (airdropped spam tokens would flood the list)
  const other = filterOther(rs, owner);
  const items = [...(base ?? []), ...other].sort((x, y) => (y.ts ?? 0) - (x.ts ?? 0) || y.block - x.block).slice(0, 200);
  const body = { items, sources: { base: base !== null, routescan: rs !== null }, next: routescanCursor(rs) };
  if (base !== null || rs !== null) { cache.set(owner, { at: Date.now(), body }); if (cache.size > 200) cache.clear(); }
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
