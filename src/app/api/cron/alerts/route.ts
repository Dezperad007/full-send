import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { cronAuthorized } from "@/lib/server/session";
import { getAlertStore } from "@/lib/server/alerts";
import { PUSH_COPY } from "@/features/app/lib/push-messages";
import { parseBigThreshold, partitionIncoming, type MajorPrices } from "@/features/app/lib/tx-track";
import { formatReceivedBody, inQuietHours, localHourInTz } from "@/features/app/lib/alerts";
import { parseRoutescan, scanBaseTransfers, type ActivityItem } from "@/features/app/lib/activity";
import { notifyOwner } from "@/lib/server/notify";
import { getAuthStore } from "@/lib/server/auth-store";

async function majorPrices(): Promise<MajorPrices> {
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=ethereum,bitcoin&vs_currencies=usd", { signal: AbortSignal.timeout(6_000), headers: { accept: "application/json" }, cache: "no-store" });
    const j = (await r.json()) as { ethereum?: { usd?: number }; bitcoin?: { usd?: number } };
    return { eth: Number(j.ethereum?.usd) || 0, btc: Number(j.bitcoin?.usd) || 0 };
  } catch { return { eth: 0, btc: 0 }; }
}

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
  const now = Date.now();
  let expiredNonces = 0;
  try { expiredNonces = await (await getAuthStore()).deleteExpired(now); } catch { /* keep the alerts tick healthy */ }
  const store = await getAlertStore();
  if (!store) return NextResponse.json({ ok: true, skipped: "no database", expiredNonces });
  const prefs = await store.listReceived(40);
  const prices = await majorPrices();
  let notified = 0, quiet = 0, scanned = 0, big = 0;
  for (const p of prefs) {
    scanned++;
    if (inQuietHours(localHourInTz(now, p.tz), p.quietStart, p.quietEnd)) { quiet++; continue; }
    const parts = partitionIncoming(await activity(p.owner), p.cursorMs, Number(p.minAmount) || 1, parseBigThreshold(p.bigIncoming), prices);
    const items = [...parts.regular, ...parts.big];
    if (!items.length) continue;
    const newest = Math.max(...items.map((i) => i.ts ?? 0), p.cursorMs);
    if (parts.big.length) {
      await notifyOwner(p.owner, PUSH_COPY.big(parts.big.length), "received", { now, prefs: p, skipQuiet: true });
      big++;
    }
    if (parts.regular.length) {
      await notifyOwner(p.owner, { ...PUSH_COPY.received(parts.regular.length), body: formatReceivedBody(parts.regular) }, "received", { now, prefs: p, skipQuiet: true });
    }
    await store.bumpCursor(p.owner, newest);
    notified++;
  }
  return NextResponse.json({ ok: true, scanned, notified, quiet, big, expiredNonces });
}

export async function GET(req: Request) {
  if (!cronAuthorized(req, privateConfig.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return tick();
}
