import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { getAlertStore } from "@/lib/server/alerts";
import { getPushStore, webPushSender } from "@/lib/server/push";
import { PUSH_COPY, toPayload } from "@/features/app/lib/push-messages";
import { notifyFid } from "@/lib/server/fc-notify";
import { formatReceivedBody, inQuietHours, localHourInTz, receivableItems } from "@/features/app/lib/alerts";
import { parseRoutescan, scanBaseTransfers, type ActivityItem } from "@/features/app/lib/activity";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function activity(owner: string): Promise<ActivityItem[]> {
  const [base, rs] = await Promise.all([
    scanBaseTransfers({ owner, days: 14 }),
    fetch(`https://api.routescan.io/v2/network/mainnet/evm/all/address/${owner}/erc20-transfers?limit=40`, { signal: AbortSignal.timeout(8_000), headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const KNOWN = new Set(["USDC", "USDT", "DAI", "WETH", "WBTC", "EURC", "USDS", "ETH"]);
  const other = parseRoutescan(rs, owner, [8453]).filter((x) => x.dir === "in" && KNOWN.has(x.symbol.toUpperCase()));
  return [...(base ?? []), ...other];
}

async function tick() {
  const store = await getAlertStore();
  if (!store) return NextResponse.json({ ok: true, skipped: "no database" });
  const prefs = await store.listReceived(40);
  const [ps, sender] = await Promise.all([getPushStore(), webPushSender()]);
  const now = Date.now();
  let notified = 0, quiet = 0, scanned = 0;
  for (const p of prefs) {
    scanned++;
    if (inQuietHours(localHourInTz(now, p.tz), p.quietStart, p.quietEnd)) { quiet++; continue; }
    const items = receivableItems(await activity(p.owner), p.cursorMs, Number(p.minAmount) || 1);
    if (!items.length) continue;
    const newest = Math.max(...items.map((i) => i.ts ?? 0), p.cursorMs);
    const body = formatReceivedBody(items.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0)));
    const payload = toPayload(PUSH_COPY.received(body));
    if (ps && sender) {
      const subs = await ps.forOwners([p.owner]);
      for (const s of subs) {
        const r = await sender(s, payload);
        if (r.gone) await ps.remove(s.endpoint, s.owner);
      }
    }
    if (p.fid) await notifyFid(p.fid, "Funds received", body, "/?tab=history");
    await store.bumpCursor(p.owner, newest);
    notified++;
  }
  return NextResponse.json({ ok: true, scanned, notified, quiet });
}

export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}
