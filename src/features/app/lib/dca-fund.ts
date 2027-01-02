/**
 * Fast DCA funding helpers. Pure — builds exact ERC-20 transfer amounts and
 * copy. Never signs or sends.
 */
import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { toBaseUnits, fromBaseUnits } from "@/features/app/lib/format";
import { usdcOn } from "@/features/app/lib/usdc";

export const FAST_DCA_SHORT = "1-minute buys use your Full Send wallet.";
export const FAST_DCA_WHY = "Add USDC to it to start. You sign the transfer in your own wallet.";
export const FAST_DCA_CREATE_SHORT = "Creating your Full Send wallet…";
export const FAST_DCA_CREATE_WHY = "1-minute buys run from this wallet. It is created when you sign in.";
export const COW_FIVE_MIN_NOTE = "CoW TWAP starts at 5-minute intervals.";
/** Kept for routing tests and blocked-plan reasons. */
export const FAST_DCA_WALLET_LEAD = "1-minute buys run from your Full Send wallet. Add USDC to it to start.";
export const FAST_DCA_CREATE_LEAD = "1-minute buys run from your Full Send wallet. Creating it now so you can add USDC.";

/** Plan total in token units: amount per buy × number of buys. */
export function planTotalUnits(amountPerBuy: string, decimals: number, maxRuns: number): bigint | null {
  const one = toBaseUnits(amountPerBuy, decimals);
  if (!one) return null;
  const runs = Math.max(1, Math.floor(maxRuns) || 1);
  return one * BigInt(runs);
}

export function planTotalHuman(amountPerBuy: string, decimals: number, maxRuns: number): string | null {
  const total = planTotalUnits(amountPerBuy, decimals, maxRuns);
  return total == null ? null : fromBaseUnits(total, decimals);
}

export type TokenTransfer = {
  token: Address;
  to: Address;
  amount: bigint;
  decimals: number;
  data: Hex;
};

/** Exact ERC-20 transfer. No approve, no unlimited allowance. */
export function buildTokenTransfer(p: { token: string; to: string; amount: string; decimals: number }): TokenTransfer | { error: string } {
  if (!/^0x[0-9a-fA-F]{40}$/.test(p.token)) return { error: "Pick a token to move" };
  if (!/^0x[0-9a-fA-F]{40}$/.test(p.to)) return { error: "Missing destination wallet" };
  const amount = toBaseUnits(p.amount, p.decimals);
  if (!amount) return { error: "Enter an amount to move" };
  return {
    token: p.token as Address,
    to: p.to as Address,
    amount,
    decimals: p.decimals,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [p.to as Address, amount] }),
  };
}

/** USDC transfer on `chainId` using that chain's USDC decimals. */
export function buildUsdcTransfer(p: { chainId: number; to: string; amount: string }): TokenTransfer | { error: string } {
  const usdc = usdcOn(p.chainId);
  if (!usdc) return { error: "USDC isn't available on this chain" };
  return buildTokenTransfer({ token: usdc.address, to: p.to, amount: p.amount, decimals: usdc.decimals });
}

export type FastDcaLeadInput = {
  freq: string;
  engine: "cow" | "privy" | null;
  privyEmbedded: boolean;
  privyFastReady: boolean;
  creatingWallet?: boolean;
  needsUsdc?: boolean;
  cowBlockers: string[];
  privyBlockers: string[];
};

export type FastDcaLead = {
  lead: string | null;
  why: string | null;
  action: "add-usdc" | "create-wallet" | null;
  secondary: string[];
};

/**
 * When 1-minute is picked and Fast DCA cannot start, lead with one short line.
 * Extra detail, including the CoW 5-minute note, stays behind Why.
 */
export function fastDcaLead(i: FastDcaLeadInput): FastDcaLead {
  if (i.freq !== "1m") return { lead: null, why: null, action: null, secondary: [] };
  if (i.engine === "privy" && !i.needsUsdc) return { lead: null, why: null, action: null, secondary: i.cowBlockers };
  if (!i.privyFastReady) {
    return {
      lead: i.privyBlockers.find((r) => /not enabled/i.test(r)) ?? "Fast DCA is not enabled on this deployment yet.",
      why: i.cowBlockers[0] ?? COW_FIVE_MIN_NOTE,
      action: null,
      secondary: i.cowBlockers,
    };
  }
  if (!i.privyEmbedded) {
    return {
      lead: i.creatingWallet ? FAST_DCA_CREATE_SHORT : FAST_DCA_SHORT,
      why: `${FAST_DCA_CREATE_WHY} ${COW_FIVE_MIN_NOTE}`,
      action: "create-wallet",
      secondary: i.cowBlockers,
    };
  }
  if (i.needsUsdc || i.engine !== "privy") {
    return { lead: FAST_DCA_SHORT, why: `${FAST_DCA_WHY} ${COW_FIVE_MIN_NOTE}`, action: "add-usdc", secondary: i.cowBlockers };
  }
  return { lead: null, why: null, action: null, secondary: i.cowBlockers };
}
