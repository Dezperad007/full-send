/**
 * Canonical USDC per Full Send chain. Decimals are part of the exact ERC-20
 * transfer amount (most chains use 6; BNB Chain USDC uses 18).
 */
export type UsdcInfo = { address: `0x${string}`; decimals: number };

export const USDC_BY_CHAIN_ID: Record<number, UsdcInfo> = {
  1: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
  8453: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
  42161: { address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6 },
  10: { address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", decimals: 6 },
  137: { address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", decimals: 6 },
  56: { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18 },
  43114: { address: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", decimals: 6 },
  324: { address: "0x1d17CBcF0D6D143135aE902365D2E5e2A16538D4", decimals: 6 },
  59144: { address: "0x176211869cA2b568f2A7D4EE941E073a821EE1ff", decimals: 6 },
  534352: { address: "0x06eFdBFf2a14a7c8E15944D1F4A48F9F95F663A4", decimals: 6 },
  130: { address: "0x078D782b760474a361dDA0AF3839290b0EF57AD6", decimals: 6 },
  100: { address: "0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83", decimals: 6 },
  5000: { address: "0x09Bc4E0D864854c6aFB6eB9A9cdF58aC190D0dF9", decimals: 6 },
  42220: { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", decimals: 6 },
};

export function usdcOn(chainId: number): UsdcInfo | null {
  return USDC_BY_CHAIN_ID[chainId] ?? null;
}
