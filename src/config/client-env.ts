/**
 * All browser-exposed (NEXT_PUBLIC_*) env vars, referenced statically so Next can inline them.
 * None of these are secrets.
 */
import type { ChainKey } from "@/features/app/lib/chains";

export const clientEnv = {
  isProd: process.env.NODE_ENV === "production",
  /** The creator FID (enables the mini app back button in creator context). */
  creatorFid: parseInt(process.env.NEXT_PUBLIC_USER_FID || "0", 10),
  baseUrl: process.env.NEXT_PUBLIC_BASE_URL,
  walletConnectProjectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "",
  /** Legacy: a public paymaster URL handed straight to wallets. Prefer PAYMASTER_URL (server) + NEXT_PUBLIC_PAYMASTER_MODE. */
  paymasterUrl: process.env.NEXT_PUBLIC_PAYMASTER_URL || "",
  /** "erc20" (pay gas in USDC) | "sponsored" | "" — enables the /api/paymaster proxy. */
  paymasterMode: process.env.NEXT_PUBLIC_PAYMASTER_MODE || "",
  paymasterChainIds: process.env.NEXT_PUBLIC_PAYMASTER_CHAIN_IDS || "8453",
  /** Privy (email / Google / Apple login + embedded & smart wallets). Empty = plain connect modal. */
  privyAppId: process.env.NEXT_PUBLIC_PRIVY_APP_ID || "",
  privyClientId: process.env.NEXT_PUBLIC_PRIVY_CLIENT_ID || "",
  /** Chain ids where your Privy smart-wallet paymaster sponsors gas (configured in the Privy dashboard). */
  privySponsoredChainIds: process.env.NEXT_PUBLIC_PRIVY_SPONSORED_CHAIN_IDS || "",
  /** "1" enables Solana (Privy embedded + Phantom/Solflare via wallet standard). Requires Privy. */
  solanaEnabled: process.env.NEXT_PUBLIC_SOLANA_ENABLED === "1",
  /** Web Push public VAPID key (pair with VAPID_PRIVATE_KEY). Empty = push off, in-app reminders only. */
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
};

export const RPC_OVERRIDES: Record<ChainKey, string | undefined> = {
  ethereum: process.env.NEXT_PUBLIC_RPC_ETHEREUM,
  base: process.env.NEXT_PUBLIC_RPC_BASE,
  arbitrum: process.env.NEXT_PUBLIC_RPC_ARBITRUM,
  optimism: process.env.NEXT_PUBLIC_RPC_OPTIMISM,
  polygon: process.env.NEXT_PUBLIC_RPC_POLYGON,
  bsc: process.env.NEXT_PUBLIC_RPC_BSC,
  avalanche: process.env.NEXT_PUBLIC_RPC_AVALANCHE,
  zksync: process.env.NEXT_PUBLIC_RPC_ZKSYNC,
  linea: process.env.NEXT_PUBLIC_RPC_LINEA,
  scroll: process.env.NEXT_PUBLIC_RPC_SCROLL,
  unichain: process.env.NEXT_PUBLIC_RPC_UNICHAIN,
  blast: process.env.NEXT_PUBLIC_RPC_BLAST,
  zora: process.env.NEXT_PUBLIC_RPC_ZORA,
  gnosis: process.env.NEXT_PUBLIC_RPC_GNOSIS,
  mantle: process.env.NEXT_PUBLIC_RPC_MANTLE,
  celo: process.env.NEXT_PUBLIC_RPC_CELO,
};
