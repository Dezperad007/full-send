/**
 * Base Builder Code (ERC-8021) for Privy smart-wallet sends (ERC-4337 UserOperations).
 *
 * For a smart account the code must sit at the END of the UserOperation callData, not inside a call's data. Privy's smart-wallet
 * client builds the UserOperation itself and only takes the suffix from the PrivyProvider `dataSuffix` plugin (a suffix passed by the
 * caller is ignored), and viem's prepareUserOperation then concatenates it onto callData. See https://docs.base.org/specifications/builder-codes/for-app-developers
 *
 * Privy's stock dataSuffix(...) plugin would ALSO append to every embedded-EOA transaction on every chain (doubling up with
 * attributeData, which already handles those, and putting data on plain transfers). So this is a scoped version of the same plugin:
 *  - appendDataSuffix is a no-op, so embedded-EOA / wagmi sends are untouched (attributeData stays their single source of truth);
 *  - `suffix` (what the smart-wallet client reads) is only the Base Builder Code while a Base smart-wallet send is in flight.
 */
import { dataSuffix } from "@privy-io/react-auth";
import type { Hex } from "viem";
import { BASE_CHAIN_ID, DATA_SUFFIX } from "@/lib/base-attribution";

const stock = dataSuffix(DATA_SUFFIX);
let activeOnBase = false;

export const smartAccountSuffixPlugin: typeof stock = {
  id: stock.id,
  get suffix(): Hex {
    // "" is falsy: the smart-wallet client then adds no dataSuffix at all (any chain other than Base, or no send in flight).
    return (activeOnBase ? DATA_SUFFIX : "") as Hex;
  },
  appendDataSuffix: ({ data }) => data,
};

/** Runs one smart-wallet send; on Base its UserOperation callData gets the Builder Code, on every other chain nothing changes. */
export async function withSmartAccountSuffix<T>(chainId: number, send: () => Promise<T>): Promise<T> {
  if (chainId !== BASE_CHAIN_ID) return send();
  activeOnBase = true;
  try {
    return await send();
  } finally {
    activeOnBase = false;
  }
}
