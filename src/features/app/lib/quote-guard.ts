/**
 * Contract allowlist + calldata sanity checks for aggregator (LI.FI) quotes.
 * Runs on the SERVER (quote route) and again on the CLIENT before a call is
 * ever added to a bundle (defense in depth). Anything unexpected is rejected.
 *
 * Diamond addresses verified against https://li.quest/v1/chains (2026-10-28).
 */
import { getAddress, isAddress, parseUnits } from "viem";

export const LIFI_DIAMOND: Record<number, `0x${string}`> = {
  1: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  10: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  56: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  100: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  137: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  5000: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  8453: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  42161: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  42220: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  43114: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  534352: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE",
  130: "0x864b314D4C5a0399368609581d3E8933a63b9232",
  324: "0x341e94069f53234fE6DabeF707aD424830525715",
  59144: "0xDE1E598b81620773454588B85D6b5D4eEC32573e",
  // blast (81457) and zora (7777777): not served by LI.FI → no routes allowed
};

/** Max extra native value (bridge messaging fee) tolerated on top of the input, per chain. */
const NATIVE_FEE_CAP: Record<number, string> = { 56: "0.02", 137: "25", 43114: "0.5", 100: "10", 5000: "25", 42220: "25" };
export function nativeFeeCap(chainId: number): bigint {
  return parseUnits(NATIVE_FEE_CAP[chainId] ?? "0.005", 18);
}

export type QuoteTx = { to: string; data: string; value: string; chainId?: number };

export type GuardInput = {
  fromChainId: number;
  fromToken: string;
  fromAmount: bigint;
  /** Who must receive the output (recipient for sends, sender for swaps). */
  receiver: string;
  tx: QuoteTx;
  approvalAddress: string | null;
  /** Hex of a Solana destination pubkey (EVM→SOL bridges). */
  solanaReceiverHex?: string;
};

export type GuardResult = { ok: true; extraNativeValue: bigint } | { ok: false; reason: string };

const NATIVE = "0x0000000000000000000000000000000000000000";
const isNative = (t: string) => t.toLowerCase() === NATIVE || t.toLowerCase() === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

export function checkQuote(q: GuardInput): GuardResult {
  const diamond = LIFI_DIAMOND[q.fromChainId];
  if (!diamond) return { ok: false, reason: "Swaps/bridges are not supported from this chain" };
  if (!isAddress(q.tx.to) || getAddress(q.tx.to) !== getAddress(diamond)) {
    return { ok: false, reason: "Route targets an unknown contract — blocked" };
  }
  if (q.tx.chainId !== undefined && q.tx.chainId !== q.fromChainId) return { ok: false, reason: "Route is for the wrong chain" };
  if (!/^0x[0-9a-fA-F]{8,}$/.test(q.tx.data) || q.tx.data.length % 2 !== 0) return { ok: false, reason: "Malformed route calldata" };
  // Receiver must appear as an ABI word in the calldata (bridgeData.receiver / _receiver)
  let word: string;
  if (q.solanaReceiverHex) {
    // EVM→Solana: the 32-byte Solana pubkey must be embedded in the bridge calldata
    if (!/^[0-9a-f]{64}$/.test(q.solanaReceiverHex)) return { ok: false, reason: "Bad receiver" };
    word = q.solanaReceiverHex;
  } else {
    if (!isAddress(q.receiver)) return { ok: false, reason: "Bad receiver" };
    word = q.receiver.slice(2).toLowerCase().padStart(64, "0");
  }
  if (!q.tx.data.toLowerCase().includes(word)) return { ok: false, reason: "Route does not pay the expected receiver — blocked" };
  let value: bigint;
  try {
    value = BigInt(q.tx.value || "0");
  } catch {
    return { ok: false, reason: "Malformed value" };
  }
  if (value < 0n) return { ok: false, reason: "Malformed value" };
  const cap = nativeFeeCap(q.fromChainId);
  let extra: bigint;
  if (isNative(q.fromToken)) {
    if (value < q.fromAmount) return { ok: false, reason: "Route value below input" };
    extra = value - q.fromAmount;
  } else {
    extra = value;
  }
  if (extra > cap) return { ok: false, reason: "Route asks for an unexpected native amount — blocked" };
  if (!isNative(q.fromToken)) {
    if (!q.approvalAddress || !isAddress(q.approvalAddress) || getAddress(q.approvalAddress) !== getAddress(diamond)) {
      return { ok: false, reason: "Approval spender is not the verified router — blocked" };
    }
  }
  return { ok: true, extraNativeValue: extra };
}

/** Function selectors we can name in the review screen. */
export const KNOWN_SELECTORS: Record<string, string> = {
  "0xa9059cbb": "transfer(address,uint256)",
  "0x095ea7b3": "approve(address,uint256)",
};
