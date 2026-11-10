/**
 * Permit2 (Uniswap SignatureTransfer) via LI.FI's Permit2Proxy.
 *
 * Flow for EOAs (smart wallets already batch approve+swap in one signature):
 *  1. once per token: approve(PERMIT2, cap) — the user picks exact or "once" (unlimited);
 *     Permit2 can only move tokens with a fresh signature from the user.
 *  2. each swap: sign an EIP-712 PermitTransferFrom for the EXACT swap amount,
 *     spender = LI.FI Permit2Proxy, short deadline (≤ quote expiry, max 30 min),
 *     single-use nonce → then one tx to the proxy, which can only be sent by the signer.
 *
 * Addresses verified against https://li.quest/v1/chains (2026-10-28).
 */
import { encodeFunctionData, getAddress, isAddress, parseAbi } from "viem";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import type { Address, Hex } from "@/features/app/lib/types";

const CANON = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as const;
export const PERMIT2: Record<number, Address> = {
  1: CANON, 10: CANON, 56: CANON, 100: CANON, 137: CANON, 5000: CANON, 8453: CANON, 42161: CANON, 42220: CANON, 43114: CANON, 534352: CANON, 130: CANON, 59144: CANON,
  324: "0x0000000000225e31D15943971F47aD3022F714Fa",
};
const P = "0x8eEd5E28216C0Bc6F817df40Ae6CA11C2294CC1c" as const;
export const PERMIT2_PROXY: Record<number, Address> = {
  1: P, 10: P, 56: P, 100: P, 137: P, 8453: P, 42161: P, 42220: P, 43114: P, 534352: P,
  5000: "0x18f202A33fd7774042E2F9Bda19b0677FF6E0bb7",
  130: "0xAF39813d05CB1667c91A830E634bD7C7274199Cf",
  324: "0x3eA15e09fa5E39C810d3eeb84248Bb59126aaE9A",
  59144: "0x9bC676E8ef3DF0873422137EF96155C5B869e68C",
};

export const MAX_PERMIT_TTL_SEC = 30 * 60;

export const permit2ProxyAbi = parseAbi([
  "function nextNonce(address owner) view returns (uint256)",
  "function callDiamondWithPermit2(bytes _diamondCalldata, ((address token, uint256 amount) permitted, uint256 nonce, uint256 deadline) _permit, bytes _signature) payable returns (bytes)",
]);

export type Permit2Leg = {
  chainId: number;
  token: Address;
  amount: bigint;
  /** unix seconds */
  deadline: bigint;
  /** LI.FI diamond calldata from the guarded quote. */
  diamondCalldata: Hex;
};

export function permit2Supported(chainId: number): boolean {
  return !!PERMIT2[chainId] && !!PERMIT2_PROXY[chainId] && !!LIFI_DIAMOND[chainId];
}

/** Deadline: the earlier of quote expiry and now + 30 min (seconds). */
export function permitDeadline(nowMs: number, quoteExpiresMs: number | null): bigint {
  const cap = nowMs + MAX_PERMIT_TTL_SEC * 1000;
  const t = Math.min(cap, quoteExpiresMs && quoteExpiresMs > nowMs ? quoteExpiresMs : cap);
  return BigInt(Math.floor(t / 1000));
}

/** How long a Permit2 signature stays valid, counted from the moment the wallet is asked to sign. */
export const PERMIT_SIGN_TTL_MS = 5 * 60_000;

/**
 * The plan-time deadline is the quote expiry (~60 s), but in a multi-step run later legs are signed minutes later
 * (each waits for the previous receipt) and would fail with "Permit expired". Re-base the deadline at signing time:
 * the permit still pins the exact token + amount + spender, and the route's own min-out protects the price.
 */
export function refreshPermitDeadline(leg: Permit2Leg, nowMs = Date.now()): Permit2Leg {
  return { ...leg, deadline: permitDeadline(nowMs, nowMs + PERMIT_SIGN_TTL_MS) };
}

export function permitTypedData(leg: Permit2Leg, nonce: bigint) {
  return {
    domain: { name: "Permit2", chainId: leg.chainId, verifyingContract: PERMIT2[leg.chainId] },
    types: {
      PermitTransferFrom: [
        { name: "permitted", type: "TokenPermissions" },
        { name: "spender", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
      TokenPermissions: [
        { name: "token", type: "address" },
        { name: "amount", type: "uint256" },
      ],
    },
    primaryType: "PermitTransferFrom" as const,
    message: { permitted: { token: leg.token, amount: leg.amount }, spender: PERMIT2_PROXY[leg.chainId], nonce, deadline: leg.deadline },
  };
}

/**
 * Last check right before the wallet is asked to sign. Anything off → refuse
 * (the caller falls back to the classic exact-approve route on re-quote).
 */
export function checkPermit(leg: Permit2Leg, expected: { token: Address; amount: bigint }, nowMs = Date.now()): string | null {
  if (!permit2Supported(leg.chainId)) return "Permit2 isn't available on this chain";
  if (!isAddress(leg.token) || getAddress(leg.token) !== getAddress(expected.token)) return "Permit token mismatch";
  if (leg.amount !== expected.amount || leg.amount <= 0n) return "Permit amount must equal the swap amount exactly";
  const now = BigInt(Math.floor(nowMs / 1000));
  if (leg.deadline <= now) return "Permit expired — re-quote";
  if (leg.deadline > now + BigInt(MAX_PERMIT_TTL_SEC)) return "Permit deadline too far in the future";
  if (!/^0x[0-9a-fA-F]{8,}$/.test(leg.diamondCalldata)) return "Malformed route calldata";
  return null;
}

export function encodePermit2Call(leg: Permit2Leg, nonce: bigint, signature: Hex): Hex {
  return encodeFunctionData({
    abi: permit2ProxyAbi,
    functionName: "callDiamondWithPermit2",
    args: [leg.diamondCalldata, { permitted: { token: leg.token, amount: leg.amount }, nonce, deadline: leg.deadline }, signature],
  });
}

/** Random 248-bit unordered nonce — used only if the proxy's nextNonce() can't be read. */
export function randomNonce(): bigint {
  const b = new Uint8Array(31);
  crypto.getRandomValues(b);
  return BigInt(`0x${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`);
}
