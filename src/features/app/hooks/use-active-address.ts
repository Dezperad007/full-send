"use client";

import { useAtomValue } from "jotai";
import { useAccount } from "wagmi";
import type { Address } from "viem";
import { smartWalletAtom } from "@/features/app/state/atoms";

/** The address that holds funds: the Privy smart account if present, else the connected wallet. */
export function useActiveAddress(): { address: Address | undefined; isConnected: boolean; isSmart: boolean } {
  const smart = useAtomValue(smartWalletAtom);
  const { address, isConnected } = useAccount();
  if (smart) return { address: smart.address, isConnected: true, isSmart: true };
  return { address, isConnected, isSmart: false };
}
