/** v3.65: pure rules for tracking submitted sends/swaps/bridges and classifying incoming "big" payments. No secrets, no RPC. */
import { chainById } from "@/features/app/lib/chains";
import type { ActivityItem } from "@/features/app/lib/activity";
import type { StatusReply } from "@/features/app/lib/bridge-status";
import { interpretBridgeStatus } from "@/features/app/lib/bridge-status";
import { PUSH_COPY, safeTokenSymbol, withTxTag, type PushMessage } from "@/features/app/lib/push-messages";
import { receivableItems } from "@/features/app/lib/alerts";

export const EVM_STUCK_MS = 10 * 60 * 1000;
export const BRIDGE_DEFAULT_ETA_MS = 15 * 60 * 1000;
export const TRACK_EXPIRE_MS = 36 * 60 * 60 * 1000;

export type TrackKind = "send" | "swap" | "bridge" | "earn_deposit" | "earn_withdraw";
export type TrackStatus = "pending" | "done" | "landed" | "failed" | "refunded" | "expired";

export type TxTrack = {
  owner: string;
  hash: string;
  kind: TrackKind;
  chainId: number;
  toChainId: number | null;
  symbol: string | null;
  toSymbol: string | null;
  bridge: string | null;
  etaMs: number | null;
  submittedAt: number;
  status: TrackStatus;
  stuckAt: number | null;
  notifiedAt: number | null;
  updatedAt: number;
};

export type EvmTxState = "success" | "reverted" | "pending";

export type TrackEval =
  | { action: "none" }
  | { action: "close" }
  | { action: "expire" }
  | { action: "notify"; outcome: "landed" | "failed" | "refunded" | "stuck" | "confirmed"; message: PushMessage; status: TrackStatus; markStuck: boolean };

export function isBridgeTrack(t: Pick<TxTrack, "kind" | "toChainId">) {
  return t.kind === "bridge" || (t.toChainId != null && t.toChainId !== 0);
}

export function stuckAfterMs(t: Pick<TxTrack, "kind" | "toChainId" | "etaMs">) {
  if (!isBridgeTrack(t)) return EVM_STUCK_MS;
  const eta = t.etaMs && t.etaMs > 0 ? t.etaMs : BRIDGE_DEFAULT_ETA_MS;
  return Math.max(EVM_STUCK_MS, eta * 2);
}

export function chainLabel(id: number): string {
  return chainById(id)?.name ?? "the destination chain";
}

export function evaluateTrack(t: TxTrack, now: number, evm: EvmTxState | null, lifi: StatusReply): TrackEval {
  if (t.status !== "pending") return { action: "none" };
  if (now - t.submittedAt >= TRACK_EXPIRE_MS) return { action: "expire" };

  const msg = (outcome: "landed" | "failed" | "refunded" | "stuck" | "confirmed", message: PushMessage, status: TrackStatus, markStuck = false): TrackEval =>
    ({ action: "notify", outcome, message: withTxTag(message, t.hash), status, markStuck });

  const kind = t.kind;
  if (isBridgeTrack(t)) {
    if (evm === "reverted") return msg("failed", PUSH_COPY.failed(kind === "swap" ? "swap" : "bridge", "failed"), "failed");
    const dest = t.toChainId ?? 0;
    const fin = dest ? interpretBridgeStatus(lifi, dest) : (lifi?.status === "FAILED" ? { status: "FAILED" as const } : null);
    if (fin?.status === "DONE") {
      const sym = safeTokenSymbol(t.toSymbol) ?? safeTokenSymbol(t.symbol);
      return msg("landed", PUSH_COPY.landed(chainLabel(dest || t.chainId), sym), "landed");
    }
    if (fin?.status === "REFUNDED" || fin?.status === "PARTIAL") return msg("refunded", PUSH_COPY.failed("bridge", "refunded"), "refunded");
    if (fin?.status === "FAILED") return msg("failed", PUSH_COPY.failed("bridge", "failed"), "failed");
    if (!t.stuckAt && now - t.submittedAt >= stuckAfterMs(t)) return msg("stuck", PUSH_COPY.stuck(kind === "swap" ? "swap" : "bridge"), "pending", true);
    return { action: "none" };
  }

  if (kind === "earn_deposit" || kind === "earn_withdraw") {
    if (evm === "reverted") return msg("failed", PUSH_COPY.failed("send", "failed"), "failed");
    if (evm === "success") return msg("confirmed", PUSH_COPY.earn(kind === "earn_withdraw" ? "withdraw" : "deposit"), "done");
    if (!t.stuckAt && now - t.submittedAt >= stuckAfterMs(t)) return msg("stuck", PUSH_COPY.stuck("send"), "pending", true);
    return { action: "none" };
  }

  if (evm === "reverted") return msg("failed", PUSH_COPY.failed(kind === "swap" ? "swap" : "send", "failed"), "failed");
  if (evm === "success") return msg("confirmed", PUSH_COPY.confirmed(kind === "swap" ? "swap" : "send"), "done");
  if (!t.stuckAt && now - t.submittedAt >= stuckAfterMs(t)) return msg("stuck", PUSH_COPY.stuck(kind === "swap" ? "swap" : "send"), "pending", true);
  return { action: "none" };
}

const STABLE_USD = new Set(["USDC", "USDT", "DAI", "EURC", "USDS", "USDBC", "USDBC", "PYUSD", "USDE"]);
const ETH_USD = new Set(["ETH", "WETH", "CBETH"]);
const BTC_USD = new Set(["WBTC", "CBBTC"]);

export type MajorPrices = { eth: number; btc: number };

/** USD value of a known incoming transfer, or null if we can't price it honestly. */
export function incomingUsd(item: Pick<ActivityItem, "symbol" | "decimals" | "amount">, prices: MajorPrices): number | null {
  let units: number;
  try { units = Number(BigInt(item.amount)) / 10 ** Math.min(Math.max(item.decimals, 0), 36); } catch { return null; }
  if (!Number.isFinite(units)) return null;
  const s = item.symbol.toUpperCase();
  if (STABLE_USD.has(s)) return units;
  if (ETH_USD.has(s) && prices.eth > 0) return units * prices.eth;
  if (BTC_USD.has(s) && prices.btc > 0) return units * prices.btc;
  return null;
}

/** Split incoming items the regular alert would notify about vs. ones at/above the optional big-payment threshold. */
export function partitionIncoming(
  items: ActivityItem[],
  cursorMs: number,
  minAmount: number,
  bigThreshold: number | null,
  prices: MajorPrices,
): { regular: ActivityItem[]; big: ActivityItem[] } {
  const eligible = receivableItems(items, cursorMs, minAmount);
  if (bigThreshold == null || !(bigThreshold > 0)) return { regular: eligible, big: [] };
  const regular: ActivityItem[] = [], big: ActivityItem[] = [];
  for (const it of eligible) {
    const usd = incomingUsd(it, prices);
    if (usd != null && usd >= bigThreshold) big.push(it);
    else regular.push(it);
  }
  return { regular, big };
}

export function parseBigThreshold(v: string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}
