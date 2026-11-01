import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import type { Address, TokenAsset } from "@/features/app/lib/types";
import { parseUnits } from "viem";

/** Read-only sample wallet (vitalik.eth's public address) — demo never signs. */
export const DEMO_ADDRESS = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" as Address;

const LOGO: Record<string, string> = {
  USDC: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
  DEGEN: "https://assets.coingecko.com/coins/images/34515/small/android-chrome-512x512.png",
  OP: "https://assets.coingecko.com/coins/images/25244/small/Optimism.png",
  ARB: "https://assets.coingecko.com/coins/images/16547/small/arb.jpg",
  AERO: "https://assets.coingecko.com/coins/images/31745/small/token.png",
  DAI: "https://assets.coingecko.com/coins/images/9956/small/Badge_Dai.png",
};

const ADDR: Record<string, `0x${string}`> = {
  "base:USDC": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  "base:DEGEN": "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed",
  "base:AERO": "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
  "ethereum:USDC": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  "ethereum:DAI": "0x6B175474E89094C44Da98b954EedeAC495271d0F",
  "optimism:OP": "0x4200000000000000000000000000000000000042",
  "arbitrum:ARB": "0x912CE59144191C1204E64559FE8253a0e49E6548",
  "arbitrum:USDC": "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  "polygon:USDC": "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
};

function mk(chain: ChainKey, symbol: string, name: string, amount: string, price: number, decimals = 18): TokenAsset {
  const c = CHAINS[chain];
  const isNative = symbol === c.native.symbol && !ADDR[`${chain}:${symbol}`];
  const contract = isNative ? null : (ADDR[`${chain}:${symbol}`] ?? null);
  const num = Number(amount);
  return {
    id: `${chain}:${contract ? contract.toLowerCase() : "native"}`,
    chain,
    chainId: c.id,
    name,
    symbol,
    decimals,
    rawBalance: parseUnits(amount, decimals).toString(),
    balance: amount,
    balanceNum: num,
    priceUsd: price,
    valueUsd: num * price,
    contractAddress: contract,
    logoUrl: isNative ? c.native.logo : (LOGO[symbol] ?? null),
    isNative,
    trust: "verified",
    trustNote: isNative ? `${c.name}'s native coin.` : "On a trusted token list for this chain.",
  };
}

/** Demo extras so every badge shows: a Zora creator coin, an unpriced coin, and an airdropped scam (hidden by default). */
function extra(chain: ChainKey, address: `0x${string}`, symbol: string, name: string, amount: string, price: number, more: Partial<TokenAsset>): TokenAsset {
  const c = CHAINS[chain];
  const num = Number(amount);
  return { id: `${chain}:${address.toLowerCase()}`, chain, chainId: c.id, name, symbol, decimals: 18, rawBalance: parseUnits(amount, 18).toString(), balance: amount, balanceNum: num, priceUsd: price, valueUsd: num * price, contractAddress: address, logoUrl: null, isNative: false, unpriced: !price, trust: "unverified", trustNote: "Not on a trusted token list. Real balance, but check the contract before trading.", ...more };
}

export const DEMO_ASSETS: TokenAsset[] = [
  mk("base", "ETH", "Ether", "0.8421", 3480),
  mk("base", "USDC", "USD Coin", "1250.5", 1, 6),
  mk("base", "DEGEN", "Degen", "184200", 0.0062),
  mk("base", "AERO", "Aerodrome", "412.8", 1.18),
  mk("ethereum", "ETH", "Ether", "0.315", 3480),
  mk("ethereum", "USDC", "USD Coin", "480", 1, 6),
  mk("ethereum", "DAI", "Dai", "220.12", 1),
  mk("arbitrum", "ETH", "Ether", "0.152", 3480),
  mk("arbitrum", "ARB", "Arbitrum", "905", 0.62),
  mk("arbitrum", "USDC", "USD Coin", "3.42", 1, 6),
  mk("optimism", "ETH", "Ether", "0.091", 3480),
  mk("optimism", "OP", "Optimism", "640", 1.74),
  mk("polygon", "POL", "Polygon", "312", 0.41),
  mk("polygon", "USDC", "USD Coin", "1.87", 1, 6),
  mk("zora", "ETH", "Ether", "0.0013", 3480),
  extra("base", "0xfa6f950ab5fd1f4ec5d0a6b53fa8d476e352e203", "ernie", "ernie", "175431.6", 0.0000241, { zora: "creator" }),
  extra("base", "0x00000000000000000000000000000000000c0de1", "GM", "gm content coin", "25000", 0.00008, { zora: "content" }),
  extra("optimism", "0x00000000000000000000000000000000000c0de2", "MYSTERY", "Mystery Token", "1000", 0, {}),
  extra("base", "0x00000000000000000000000000000000000c0de3", "USDC", "USD Coin", "5000", 0, { trust: "warning", trustNote: "USDC here is NOT the real USDC contract — likely a scam token." }),
  extra("optimism", "0x00000000000000000000000000000000000c0de4", "www.claim-op.xyz", "www.claim-op.xyz - reward ✅", "777", 0, { spam: true, trust: "warning", trustNote: "Flagged as spam / scam airdrop. Don't visit links in its name." }),
];
