/**
 * SINGLE chain registry for Full Send. Everything chain-related (wagmi config,
 * balances, explorers, aggregator ids, UI badges) derives from here.
 * RPC: env override NEXT_PUBLIC_RPC_<KEY> (e.g. NEXT_PUBLIC_RPC_ARBITRUM), else viem's public default.
 */
import {
  arbitrum,
  avalanche,
  base,
  blast,
  bsc,
  celo,
  gnosis,
  linea,
  mainnet,
  mantle,
  optimism,
  polygon,
  scroll,
  unichain,
  zksync,
  zora,
  type Chain,
} from "viem/chains";

/** Flat Zora colour: the blue of the Zora logo orb (public/chains/zora.png). Where a dot/orb fits, use .si-zora-orb instead. */
export const ZORA_BLUE = "#4178F1";

export const CHAIN_KEYS = [
  "ethereum",
  "base",
  "arbitrum",
  "optimism",
  "polygon",
  "bsc",
  "avalanche",
  "zksync",
  "linea",
  "scroll",
  "unichain",
  "blast",
  "zora",
  "gnosis",
  "mantle",
  "celo",
] as const;

export type ChainKey = (typeof CHAIN_KEYS)[number];

export type ChainInfo = {
  key: ChainKey;
  id: number;
  name: string;
  short: string;
  color: string;
  icon: string;
  native: { symbol: string; name: string; decimals: number; logo: string };
  explorerUrl: string;
  /** Blockscout v2 API base for long-tail token discovery (optional) */
  blockscoutUrl: string | null;
  /** Alchemy network slug for optional full discovery */
  alchemy: string | null;
  viem: Chain;
};

const ETH = { symbol: "ETH", name: "Ether", decimals: 18, logo: "https://assets.coingecko.com/coins/images/279/small/ethereum.png" };

function c(
  key: ChainKey,
  viemChain: Chain,
  o: Omit<ChainInfo, "key" | "id" | "viem" | "native" | "explorerUrl"> & { native?: ChainInfo["native"]; explorerUrl?: string },
): ChainInfo {
  return {
    key,
    id: viemChain.id,
    viem: viemChain,
    native: o.native ?? ETH,
    explorerUrl: o.explorerUrl ?? viemChain.blockExplorers?.default.url ?? "",
    ...o,
  } as ChainInfo;
}

export const CHAINS: Record<ChainKey, ChainInfo> = {
  ethereum: c("ethereum", mainnet, { name: "Ethereum", short: "ETH", color: "#627EEA", icon: "/chains/icons/ethereum.png", blockscoutUrl: "https://eth.blockscout.com", alchemy: "eth-mainnet", explorerUrl: "https://etherscan.io" }),
  base: c("base", base, { name: "Base", short: "BASE", color: "#0052FF", icon: "/chains/icons/base.png", blockscoutUrl: "https://base.blockscout.com", alchemy: "base-mainnet", explorerUrl: "https://basescan.org" }),
  arbitrum: c("arbitrum", arbitrum, { name: "Arbitrum", short: "ARB", color: "#28A0F0", icon: "/chains/icons/arbitrum.png", blockscoutUrl: "https://arbitrum.blockscout.com", alchemy: "arb-mainnet", explorerUrl: "https://arbiscan.io" }),
  optimism: c("optimism", optimism, { name: "Optimism", short: "OP", color: "#FF0420", icon: "/chains/icons/optimism.png", blockscoutUrl: "https://optimism.blockscout.com", alchemy: "opt-mainnet", explorerUrl: "https://optimistic.etherscan.io" }),
  polygon: c("polygon", polygon, { name: "Polygon", short: "POL", color: "#8247E5", icon: "/chains/icons/polygon.png", blockscoutUrl: "https://polygon.blockscout.com", alchemy: "polygon-mainnet", native: { symbol: "POL", name: "Polygon", decimals: 18, logo: "https://assets.coingecko.com/coins/images/32440/small/polygon.png" } }),
  bsc: c("bsc", bsc, { name: "BNB Chain", short: "BNB", color: "#F0B90B", icon: "/chains/icons/bsc.png", blockscoutUrl: null, alchemy: "bnb-mainnet", native: { symbol: "BNB", name: "BNB", decimals: 18, logo: "https://assets.coingecko.com/coins/images/825/small/bnb-icon2_2x.png" } }),
  avalanche: c("avalanche", avalanche, { name: "Avalanche", short: "AVAX", color: "#E84142", icon: "/chains/icons/avalanche.png", blockscoutUrl: null, alchemy: "avax-mainnet", native: { symbol: "AVAX", name: "Avalanche", decimals: 18, logo: "https://assets.coingecko.com/coins/images/12559/small/Avalanche_Circle_RedWhite_Trans.png" } }),
  zksync: c("zksync", zksync, { name: "zkSync Era", short: "ZK", color: "#8C8DFC", icon: "/chains/icons/zksync.png", blockscoutUrl: "https://zksync.blockscout.com", alchemy: "zksync-mainnet" }),
  linea: c("linea", linea, { name: "Linea", short: "LINEA", color: "#61DFFF", icon: "/chains/icons/linea.png", blockscoutUrl: null, alchemy: "linea-mainnet" }),
  scroll: c("scroll", scroll, { name: "Scroll", short: "SCR", color: "#FFEEDA", icon: "/chains/icons/scroll.png", blockscoutUrl: "https://scroll.blockscout.com", alchemy: "scroll-mainnet" }),
  unichain: c("unichain", unichain, { name: "Unichain", short: "UNI", color: "#F50DB4", icon: "/chains/icons/unichain.png", blockscoutUrl: "https://unichain.blockscout.com", alchemy: "unichain-mainnet" }),
  blast: c("blast", blast, { name: "Blast", short: "BLAST", color: "#FCFC03", icon: "/chains/icons/blast.png", blockscoutUrl: null, alchemy: "blast-mainnet" }),
  zora: c("zora", zora, { name: "Zora", short: "ZORA", color: ZORA_BLUE, icon: "/chains/icons/zora.png", blockscoutUrl: "https://explorer.zora.energy", alchemy: "zora-mainnet", explorerUrl: "https://explorer.zora.energy" }),
  gnosis: c("gnosis", gnosis, { name: "Gnosis", short: "GNO", color: "#3E6957", icon: "/chains/icons/gnosis.png", blockscoutUrl: "https://gnosis.blockscout.com", alchemy: "gnosis-mainnet", native: { symbol: "XDAI", name: "xDAI", decimals: 18, logo: "https://assets.coingecko.com/coins/images/11062/small/Identity-Primary-DarkBG.png" } }),
  mantle: c("mantle", mantle, { name: "Mantle", short: "MNT", color: "#65B3AE", icon: "/chains/icons/mantle.png", blockscoutUrl: "https://explorer.mantle.xyz", alchemy: "mantle-mainnet", native: { symbol: "MNT", name: "Mantle", decimals: 18, logo: "https://assets.coingecko.com/coins/images/30980/small/token-logo.png" } }),
  celo: c("celo", celo, { name: "Celo", short: "CELO", color: "#FCFF52", icon: "/chains/icons/celo.png", blockscoutUrl: "https://celo.blockscout.com", alchemy: "celo-mainnet", native: { symbol: "CELO", name: "Celo", decimals: 18, logo: "https://assets.coingecko.com/coins/images/11090/small/InjXBNx9_400x400.jpg" } }),
};

export const ALL_CHAINS = CHAIN_KEYS.map((k) => CHAINS[k]);
export const VIEM_CHAINS = ALL_CHAINS.map((c) => c.viem) as [Chain, ...Chain[]];

export function chainById(id: number): ChainInfo | undefined {
  return ALL_CHAINS.find((c) => c.id === id);
}

export function isChainKey(v: unknown): v is ChainKey {
  return typeof v === "string" && (CHAIN_KEYS as readonly string[]).includes(v);
}

/** Loose matcher for user / AI chain words. */
export function chainFromWord(w: string): ChainKey | null {
  const s = w.toLowerCase().replace(/[^a-z0-9]/g, "");
  const alias: Record<string, ChainKey> = {
    eth: "ethereum", mainnet: "ethereum", ethereum: "ethereum", base: "base", arb: "arbitrum", arbitrum: "arbitrum",
    op: "optimism", optimism: "optimism", polygon: "polygon", matic: "polygon", pol: "polygon", bsc: "bsc", bnb: "bsc",
    bnbchain: "bsc", binance: "bsc", avax: "avalanche", avalanche: "avalanche", zksync: "zksync", zksyncera: "zksync",
    zk: "zksync", linea: "linea", scroll: "scroll", unichain: "unichain", blast: "blast", zora: "zora", gnosis: "gnosis",
    xdai: "gnosis", mantle: "mantle", celo: "celo",
  };
  return alias[s] ?? null;
}

export function txUrl(chain: ChainKey, hash: string): string {
  return `${CHAINS[chain].explorerUrl}/tx/${hash}`;
}

/** Native token sentinel used by LI.FI */
export const NATIVE_TOKEN = "0x0000000000000000000000000000000000000000" as const;

export function rpcEnvKey(k: ChainKey): string {
  return `NEXT_PUBLIC_RPC_${k.toUpperCase()}`;
}
