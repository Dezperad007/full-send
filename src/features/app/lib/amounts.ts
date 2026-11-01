/**
 * Pure amount math (BigInt, no float drift) shared by Max buttons and the
 * Grok intent runner. Native "max" keeps a per-chain gas reserve so the
 * transaction can actually pay for itself.
 */
import { parseUnits } from "viem";
import { clampDecimals, fromBaseUnits, toBaseUnits } from "@/features/app/lib/format";
import type { TokenAsset } from "@/features/app/lib/types";

/** Native gas kept back on "max" (in native units). Generous on L1, tiny on L2s. */
const GAS_RESERVE: Record<string, string> = {
  ethereum: "0.003",
  polygon: "0.5",
  bsc: "0.002",
  avalanche: "0.05",
  gnosis: "0.05",
  mantle: "0.5",
  celo: "0.05",
};
const L2_RESERVE = "0.0002";

export function gasReserve(asset: Pick<TokenAsset, "chain" | "isNative" | "decimals">): bigint {
  if (!asset.isNative) return 0n;
  return parseUnits(GAS_RESERVE[asset.chain] ?? L2_RESERVE, asset.decimals);
}

/** Largest amount (base units) that can be sent while leaving gas. */
export function maxSendableRaw(asset: Pick<TokenAsset, "chain" | "isNative" | "decimals" | "rawBalance">): bigint {
  const bal = BigInt(asset.rawBalance || "0");
  const left = bal - gasReserve(asset);
  return left > 0n ? left : 0n;
}

export function maxSendable(asset: Pick<TokenAsset, "chain" | "isNative" | "decimals" | "rawBalance">): string {
  return fromBaseUnits(maxSendableRaw(asset), asset.decimals);
}

export type AmountSpec = { type: "exact" | "usd" | "percent" | "all"; value?: number };

/** Intent amount → human decimal string, capped at max sendable. "" when impossible. */
export function resolveAmount(a: TokenAsset, amt: AmountSpec): string {
  const max = maxSendableRaw(a);
  let raw: bigint | null;
  switch (amt.type) {
    case "all":
      raw = max;
      break;
    case "percent": {
      const bps = BigInt(Math.round(Math.min(100, Math.max(0, amt.value ?? 0)) * 100));
      raw = (BigInt(a.rawBalance || "0") * bps) / 10_000n;
      break;
    }
    case "usd":
      raw = a.priceUsd > 0 ? toBaseUnits(((amt.value ?? 0) / a.priceUsd).toFixed(Math.min(a.decimals, 18)), a.decimals) : null;
      break;
    default:
      raw = toBaseUnits(String(amt.value ?? 0).includes("e") ? (amt.value ?? 0).toFixed(Math.min(a.decimals, 18)) : String(amt.value ?? 0), a.decimals);
  }
  if (!raw || raw <= 0n) return "";
  if (raw > max) raw = max;
  if (raw <= 0n) return "";
  return clampDecimals(fromBaseUnits(raw, a.decimals), a.decimals);
}

/** Share of total portfolio value, 0..1. */
export function portfolioShare(usd: number, totalUsd: number): number {
  if (!(totalUsd > 0) || !(usd > 0)) return 0;
  return Math.min(1, usd / totalUsd);
}
/** Above this share the review asks for an extra, explicit confirmation. */
export const LARGE_SHARE = 0.5;
