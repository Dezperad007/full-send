/**
 * Base Builder Code for Full Send (ERC-8021 transaction attribution).
 * Code: Base Dashboard > Project Settings > Builder Code. Docs: https://docs.base.org/specifications/builder-codes/for-app-developers
 *
 * Rules (so attribution can never change what a transaction does):
 *  - Base mainnet (8453) only. Every other chain is returned untouched.
 *  - Contract calls only (non-empty calldata). A plain native transfer (empty data) stays empty:
 *    data on a transfer to a contract / EIP-7702 account can make it revert.
 *  - Appended at the end of the calldata, once. Contracts ignore the trailing bytes.
 * wagmi's createConfig({ dataSuffix }) does not reach wallet-sent transactions, so the suffix is applied per call here.
 */
import { Attribution } from "ox/erc8021";
import type { Hex } from "viem";

export const BASE_CHAIN_ID = 8453;
export const BUILDER_CODE = "bc_bllid3hk";

/** The full ERC-8021 suffix: code + length byte + schema 0 + the 16-byte 0x8021... marker. */
export const DATA_SUFFIX = Attribution.toDataSuffix({ codes: [BUILDER_CODE] }) as Hex;

const MARKER = "80218021802180218021802180218021";

const isEmpty = (d: string | undefined): boolean => !d || d === "0x" || d.length <= 2;

export function hasBuilderSuffix(data: string): boolean {
  return data.toLowerCase().endsWith(MARKER);
}

/** Calldata for a transaction on `chainId`: Base contract calls get the suffix, everything else comes back unchanged. */
export function attributeData<T extends Hex | undefined>(chainId: number, data: T): T {
  if (chainId !== BASE_CHAIN_ID || isEmpty(data)) return data;
  const d = data as Hex;
  if (hasBuilderSuffix(d)) return d as T;
  return (d + DATA_SUFFIX.slice(2)) as T;
}

/**
 * EIP-5792 wallet_sendCalls capabilities for a batch: the caller's own capabilities (e.g. paymasterService) plus
 * dataSuffix { optional: true } on Base when at least one call is a contract call. undefined when there is nothing to send.
 */
export function sendCallsCapabilities(
  chainId: number,
  calls: readonly { data?: Hex | string }[],
  base?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const withSuffix = chainId === BASE_CHAIN_ID && calls.some((c) => !isEmpty(c.data));
  if (!withSuffix) return base;
  return { ...(base ?? {}), dataSuffix: { value: DATA_SUFFIX, optional: true } };
}
