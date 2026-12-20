import { encodeFunctionData, erc20Abi } from "viem";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { toBaseUnits } from "@/features/app/lib/format";
import type { Address, Hex, TransferLine } from "@/features/app/lib/types";

export type PreparedCall = {
  id: string;
  to: Address;
  data?: Hex;
  value?: bigint;
  label: string;
  valueUsd: number;
  kind: "transfer" | "approve" | "swap" | "bridge" | "fee" | "deposit" | "withdraw";
  /** Who ultimately receives value (transfers / cross-chain sends). */
  recipient?: Address;
  /** Extra native value beyond the input (bridge messaging fee), base units. */
  extraNative?: bigint;
  bridge?: import("@/features/app/lib/types").BridgeTrack;
  /** EOA Permit2 route: `to` is the LI.FI Permit2Proxy and `data` is built after the user signs the exact-amount permit. */
  permit2?: import("@/features/app/lib/permit2").Permit2Leg;
  /** v3.58: what moved, for the activity CSV (display/export only — never used to build calldata). */
  trade?: import("@/features/app/lib/types").TradeInfo;
  /** Shared id linking an approve call to its dependent swap/bridge call so unrelated legs can continue if one fails. */
  legGroup?: string;
  /** Planned ERC-20 input pulled by a swap/bridge call (used by pre-sign simulation when existing allowance skips approve()). */
  expectedSpend?: { token: Address; amount: bigint };
  /** Metadata to fetch a fresh verified quote before executing a later sequential swap/bridge leg. */
  requote?: SwapRequote;
};

export type SwapRequote = {
  fromChainId: number;
  toChainId: number;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  fromAddress: Address;
  toAddress?: Address;
  slippage?: number;
  /** User-reviewed minimum output (base units); fresh quote must guarantee at least this much. */
  minToAmount: string;
  /** Initial quote expiry (ms epoch). */
  expiresAt: number;
  /** Approval spender used by the initial quote (null for native or Permit2). */
  approvalAddress: Address | null;
};

const ZERO = "0x0000000000000000000000000000000000000000";

export type ChainBatch = { chain: ChainKey; chainId: number; calls: PreparedCall[] };

export type BuildResult =
  | { ok: true; batches: ChainBatch[] }
  | { ok: false; errors: Record<string, string> };

/**
 * Direct transfers only — every call is `transfer` from the user's own wallet
 * (or a native value send). No approvals, no third-party contracts.
 */
export function buildTransferBatches(lines: TransferLine[]): BuildResult {
  const errors: Record<string, string> = {};
  const totals = new Map<string, bigint>();
  const grouped = new Map<ChainKey, PreparedCall[]>();

  for (const l of lines) {
    const amt = toBaseUnits(l.amount, l.asset.decimals);
    if (!amt) {
      errors[l.id] = "Enter an amount";
      continue;
    }
    const to = l.recipient.address.toLowerCase();
    if (to === ZERO) {
      errors[l.id] = "Can't send to the zero address";
      continue;
    }
    if (l.asset.contractAddress && to === l.asset.contractAddress.toLowerCase()) {
      errors[l.id] = `That's the ${l.asset.symbol} token contract — funds sent there are lost`;
      continue;
    }
    const used = (totals.get(l.asset.id) ?? 0n) + amt;
    if (used > BigInt(l.asset.rawBalance)) {
      errors[l.id] = `Exceeds ${l.asset.symbol} balance`;
      continue;
    }
    totals.set(l.asset.id, used);
    const valueUsd = Number(l.amount) * l.asset.priceUsd;
    const label = `${l.amount} ${l.asset.symbol} → ${l.recipient.label}`;
    const trade = { inSymbol: l.asset.symbol, inAmount: String(l.amount) };
    const call: PreparedCall = l.asset.isNative
      ? { id: l.id, to: l.recipient.address, value: amt, label, valueUsd, kind: "transfer", recipient: l.recipient.address, trade }
      : {
          id: l.id,
          to: l.asset.contractAddress as Address,
          data: encodeFunctionData({
            abi: erc20Abi,
            functionName: "transfer",
            args: [l.recipient.address, amt],
          }),
          label,
          valueUsd,
          kind: "transfer",
          recipient: l.recipient.address,
          trade,
        };
    const arr = grouped.get(l.asset.chain) ?? [];
    arr.push(call);
    grouped.set(l.asset.chain, arr);
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    batches: [...grouped.entries()].map(([chain, calls]) => ({
      chain,
      chainId: CHAINS[chain].id,
      calls,
    })),
  };
}

export function encodeApprove(spender: Address, amount: bigint): Hex {
  return encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] });
}

export function encodeTransfer(to: Address, amount: bigint): Hex {
  return encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] });
}
