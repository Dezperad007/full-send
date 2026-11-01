/** Shared (client + server) Trade-page types and category catalog. No secrets, no env. */
import type { ChainKey } from "@/features/app/lib/chains";

export type TradeChain = ChainKey | "solana";
export const SOLANA_LIFI_ID = 1151111081099710;

export type MarketCoin = {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
  price: number | null;
  change24h: number | null;
  rank: number | null;
  /** Where this coin can be bought here: chain → token address (EVM) or mint (Solana). */
  chains: Partial<Record<TradeChain, { address: string; decimals: number; logoURI?: string | null }>>;
};

export type CategoryId = "all" | "majors" | "stocks" | "stablecoins" | "defi" | "memes" | "ai" | "gaming" | "l2" | "rwa";

export const CATEGORIES: { id: CategoryId; label: string; cg: string | null; fallback: string[] }[] = [
  { id: "all", label: "All", cg: null, fallback: ["BTC", "ETH", "USDT", "BNB", "SOL", "USDC", "DOGE", "LINK", "AVAX", "UNI", "AAVE", "ARB", "OP", "PEPE", "POL", "SHIB"] },
  { id: "majors", label: "Majors", cg: "layer-1", fallback: ["BTC", "ETH", "BNB", "SOL", "AVAX", "POL", "MNT", "CELO", "XDAI", "WBTC", "CBBTC", "WETH"] },
  { id: "stocks", label: "Stocks", cg: null, fallback: [] },
  { id: "stablecoins", label: "Stablecoins", cg: "stablecoins", fallback: ["USDT", "USDC", "DAI", "USDE", "USDS", "FDUSD", "PYUSD", "FRAX", "LUSD", "GHO", "CRVUSD", "EURC"] },
  { id: "defi", label: "DeFi", cg: "decentralized-finance-defi", fallback: ["UNI", "AAVE", "LINK", "MKR", "LDO", "CRV", "COMP", "SNX", "PENDLE", "AERO", "CAKE", "SUSHI", "1INCH", "GMX", "JUP", "RAY"] },
  { id: "memes", label: "Memes", cg: "meme-token", fallback: ["DOGE", "SHIB", "PEPE", "BONK", "WIF", "FLOKI", "DEGEN", "BRETT", "TOSHI", "MOG", "POPCAT", "TRUMP"] },
  { id: "ai", label: "AI", cg: "artificial-intelligence", fallback: ["FET", "RENDER", "TAO", "VIRTUAL", "AIXBT", "GRT", "AGIX", "OCEAN", "WLD", "AKT"] },
  { id: "gaming", label: "Gaming/NFT", cg: "gaming", fallback: ["IMX", "SAND", "MANA", "AXS", "GALA", "APE", "BLUR", "ENJ", "ILV", "PRIME", "BEAM", "MAGIC"] },
  { id: "l2", label: "L2 / infra", cg: "layer-2", fallback: ["ARB", "OP", "POL", "MNT", "IMX", "STRK", "ZK", "METIS", "BLAST", "SCR", "LINEA", "ZRO"] },
  { id: "rwa", label: "Real-world", cg: "real-world-assets-rwa", fallback: ["ONDO", "PAXG", "XAUT", "OM", "CFG", "USDY", "BUIDL", "PLUME"] },
];

/** CoinGecko asset-platform id for logo lookups. */
export const CG_PLATFORM: Record<TradeChain, string> = {
  ethereum: "ethereum", base: "base", arbitrum: "arbitrum-one", optimism: "optimistic-ethereum", polygon: "polygon-pos",
  bsc: "binance-smart-chain", avalanche: "avalanche", zksync: "zksync", linea: "linea", scroll: "scroll", unichain: "unichain",
  blast: "blast", zora: "zora-network", gnosis: "xdai", mantle: "mantle", celo: "celo", solana: "solana",
};

/** TrustWallet assets repo folder per chain (null = not covered). */
export const TW_CHAIN: Record<TradeChain, string | null> = {
  ethereum: "ethereum", base: "base", arbitrum: "arbitrum", optimism: "optimism", polygon: "polygon", bsc: "smartchain",
  avalanche: "avalanchec", zksync: "zksync", linea: "linea", scroll: "scroll", unichain: null, blast: "blast", zora: null,
  gnosis: "xdai", mantle: "mantle", celo: "celo", solana: "solana",
};

export const isEvmAddress = (s: string) => /^0x[a-fA-F0-9]{40}$/.test(s.trim());
export const isSolanaMint = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());

/** Same-origin logo fallback: CoinGecko by contract → TrustWallet → 404 (caller then draws a monogram). */
export function logoFallbackUrl(chain: TradeChain | undefined, address: string | null | undefined): string | null {
  if (!chain || !address || /^0x0{40}$/i.test(address) || /^0xe{40}$/i.test(address)) return null;
  return `/api/logo?c=${chain}&a=${encodeURIComponent(address)}`;
}
