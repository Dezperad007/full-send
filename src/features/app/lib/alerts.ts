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
  /** Fast DCA + CoW TWAP events. Default on. */
  dca: boolean;
  /** Privy Auto-send events. Default on. */
  autoSend: boolean;
  /** Send / swap / bridge confirmed. Default off. */
  txConfirmed: boolean;
  /** Earn deposit / withdraw confirmed. Default off. */
  earnConfirmed: boolean;
  updatedAt: number;
};

export const DEFAULT_ALERTS = (owner: string, now = Date.now()): AlertPrefs => ({
  owner: owner.toLowerCase(), received: false, due: true, tz: "America/New_York",
  quietStart: null, quietEnd: null, minAmount: "1", cursorMs: now, fid: null,
  bridgeLanded: true, failedStuck: true, bigIncoming: null,
  dca: true, autoSend: true, txConfirmed: false, earnConfirmed: false, updatedAt: now,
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

/** Generic received-funds copy. Never includes amounts, token quantities, or addresses. */
export function formatReceivedBody(items: ActivityItem[]): string {
  return items.length <= 1
    ? "Funds arrived in your wallet. Open Full Send to review."
    : "Several payments arrived in your wallet. Open Full Send to review.";
}

export type AlertCategory = "received" | "due" | "bridgeLanded" | "failedStuck" | "dca" | "autoSend" | "txConfirmed" | "earnConfirmed";

export function prefAllows(p: AlertPrefs | null | undefined, cat: AlertCategory): boolean {
  const d = p ?? DEFAULT_ALERTS("0x0");
  if (cat === "received") return !!d.received;
  if (cat === "due") return d.due !== false;
  if (cat === "bridgeLanded") return d.bridgeLanded !== false;
  if (cat === "failedStuck") return d.failedStuck !== false;
  if (cat === "dca") return d.dca !== false;
  if (cat === "autoSend") return d.autoSend !== false;
  if (cat === "txConfirmed") return !!d.txConfirmed;
  if (cat === "earnConfirmed") return !!d.earnConfirmed;
  return false;
}
