import type { Address, Hex } from "viem";
import { clientEnv } from "@/config/client-env";

/**
 * An ERC-4337 smart account (Privy smart wallets: Kernel / Coinbase Smart Wallet / Safe…).
 * Every chain's batch is one UserOperation → one signature, optionally gas-sponsored.
 */
export type SmartExec = {
  address: Address;
  /** e.g. "kernel", "coinbase_smart_wallet" */
  kind: string;
  /** Sends all calls atomically as one UserOperation and resolves to the tx hash. */
  sendCalls: (chainId: number, calls: { to: Address; data?: Hex; value?: bigint }[]) => Promise<Hex>;
};

const SPONSORED = clientEnv.privySponsoredChainIds
  .split(",")
  .map((s) => Number(s.trim()))
  .filter(Boolean);

export function smartSponsored(chainId: number): boolean {
  return SPONSORED.includes(chainId);
}
