import { formatUnits } from "viem";

export type GasMode = "native" | "erc20" | "sponsored";

/** USDC per chain for ERC-20 paymaster gas (Pimlico ERC-20 mode). */
export const GAS_TOKENS: Record<number, `0x${string}`> = {
  8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  10: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
  42161: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  137: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
  1: "0xA0b86991c6218b36c1d19D4a2E9Eb0cE3606eB48",
};

/** Human fee line for the review screen. Never claims a fee is exact. */
export function gasLabel(feeWei: bigint | undefined, nativeSymbol: string, nativeUsd: number | undefined, mode: GasMode): string {
  if (mode === "sponsored") return "Network fee: sponsored (free)";
  if (feeWei === undefined) return mode === "erc20" ? "Network fee: paid in USDC (estimate unavailable)" : "Network fee: estimate unavailable";
  const native = Number(formatUnits(feeWei, 18));
  const usd = nativeUsd && nativeUsd > 0 ? native * nativeUsd : null;
  const fmtUsd = (n: number) => (n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
  if (mode === "erc20") return usd !== null ? `Network fee: ≈ ${fmtUsd(usd * 1.1)} in USDC (incl. ~10% paymaster margin)` : "Network fee: paid in USDC";
  const n = native < 0.000001 ? "<0.000001" : native.toPrecision(3);
  return `Network fee: ≈ ${n} ${nativeSymbol}${usd !== null ? ` (${fmtUsd(usd)})` : ""}`;
}

/** Which paymaster URL the wallet gets: our server proxy (keeps the provider key secret), or a legacy public URL. */
export function resolvePaymasterUrl(mode: string, legacyUrl: string, origin: string | undefined): string {
  if ((mode === "erc20" || mode === "sponsored") && origin) return `${origin}/api/paymaster`;
  return legacyUrl;
}
