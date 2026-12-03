/** Alert preference helpers + quiet-hours / received-funds filters. Pure — unit tested. */
import type { ActivityItem } from "@/features/app/lib/activity";
import { isDustTransfer } from "@/features/app/lib/recipient-safety";

export type AlertPrefs = {
  owner: string;
  received: boolean;
  due: boolean;
  /** IANA timezone, e.g. America/New_York. */
  tz: string;
  /** Local quiet hours [startHour, endHour) — null = none. Hours are 0–23 in the user's tz. */
  quietStart: number | null;
  quietEnd: number | null;
  /** Ignore incoming transfers below this USD-ish floor (stables ≈ $1 unit; others use a tiny absolute). */
  minAmount: string;
  /** Last activity timestamp (ms) we already notified about. */
  cursorMs: number;
  /** Optional Farcaster FID to also push via mini-app notifications. */
  fid: number | null;
  /** v3.65: notify when a submitted bridge lands. Default on. */
  bridgeLanded: boolean;
  /** v3.65: notify if a send/swap/bridge fails or sits pending too long. Default on. */
  failedStuck: boolean;
  /** Optional USD floor for a distinct "big payment" notice; null = off. */
  bigIncoming: string | null;
  updatedAt: number;
};

export const DEFAULT_ALERTS = (owner: string, now = Date.now()): AlertPrefs => ({
  owner: owner.toLowerCase(), received: false, due: true, tz: "America/New_York",
  quietStart: null, quietEnd: null, minAmount: "1", cursorMs: now, fid: null,
  bridgeLanded: true, failedStuck: true, bigIncoming: null, updatedAt: now,
});

const STABLE = new Set(["USDC", "USDT", "DAI", "EURC", "USDS", "USDBC", "PYUSD", "USDE", "WETH", "ETH"]);

/** Is `localHour` (0–23) inside [start, end) in the user's timezone, wrapping midnight? */
export function inQuietHours(localHour: number, start: number | null, end: number | null): boolean {
  if (start == null || end == null) return false;
  if (start === end) return true; // 24h quiet
  if (start < end) return localHour >= start && localHour < end;
  return localHour >= start || localHour < end;
}

export function localHourInTz(ms: number, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).formatToParts(new Date(ms));
    return Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  } catch { return new Date(ms).getUTCHours(); }
}

/** Incoming transfers worth notifying about: not dust, known stable/ETH-family, above min, after cursor. */
export function receivableItems(items: ActivityItem[], cursorMs: number, minAmount = 1): ActivityItem[] {
  return items.filter((x) => {
    if (x.dir !== "in") return false;
    if ((x.ts ?? 0) <= cursorMs) return false;
    if (!STABLE.has(x.symbol.toUpperCase())) return false;
    if (isDustTransfer(x)) return false;
    let units: number;
    try { units = Number(BigInt(x.amount)) / 10 ** Math.min(Math.max(x.decimals, 0), 36); } catch { return false; }
    return units >= minAmount;
  });
}

export function formatReceivedBody(items: ActivityItem[]): string {
  const n = items.length;
  const first = items[0];
  let units = 0;
  try { units = Number(BigInt(first.amount)) / 10 ** first.decimals; } catch { /* */ }
  const amt = units >= 1000 ? units.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(Number(units.toPrecision(6)));
  if (n === 1) return `You received ${amt} ${first.symbol}. Open Full Send to review.`;
  return `You received ${n} payments (latest ${amt} ${first.symbol}). Open Full Send to review.`;
}
