import "server-only";
import { z } from "@/lib/zod";
import { LEGAL_CONTACT } from "@/config/legal";

/**
 * Server-only configuration. Every key is optional so the app builds and
 * runs without secrets; features that need a key degrade gracefully.
 */
const privateConfigSchema = z.object({
  neynarApiKey: z.string(),
  /** Farcaster accountAssociation JSON signed for full-send.tech (public data, optional). */
  farcasterAssociationFullSendTech: z.string(),
  coingeckoApiKey: z.string(),
  xaiApiKey: z.string(),
  alchemyApiKey: z.string(),
  privyAppSecret: z.string(),
  /** P-256 authorization private key for Privy delegated Fast DCA. Server-only. Empty = Fast DCA degrades; CoW TWAP still works. */
  privyAuthorizationKey: z.string(),
  baseBuilderAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/).or(z.literal("")),
  /** Fee switch: OFF unless FEE_ENABLED=1. Fraction of the swap (0.0025 = 0.25%), capped at 1%. */
  lifiFee: z.number().min(0).max(0.01).catch(0),
  xaiModel: z.string().min(1),
  xaiBaseUrl: z.string().url(),
  lifiApiKey: z.string(),
  lifiIntegrator: z.string().min(1),
  /** HMAC key for wallet sessions (schedules). ≥32 chars. */
  sessionSecret: z.string(),
  /** Vercel Cron bearer secret. */
  cronSecret: z.string(),
  /** HMAC key for signed /r/ request & split links. ≥32 chars. */
  linkSecret: z.string(),
  /** Smart-wallet spend-permission executor (server spender). Disabled unless BOTH are set and enabled. */
  scheduleSpenderKey: z.string().regex(/^0x[0-9a-fA-F]{64}$/).or(z.literal("")),
  scheduleExecutorEnabled: z.boolean(),
  /** Chains the executor may touch. Default Base mainnet only; 84532 (Base Sepolia) is for test deployments. */
  scheduleExecutorChainIds: z.array(z.number().int().positive()),
  /** ERC-4337 ERC-20 paymaster RPC (CDP or Pimlico). Kept server-side; the client goes through /api/paymaster. */
  paymasterUrl: z.string().url().or(z.literal("")),
  paymasterProvider: z.enum(["cdp", "pimlico", ""]).catch(""),
  paymasterChainIds: z.array(z.number().int().positive()),
  /** Solana JSON-RPC (Helius/Triton/QuickNode recommended; public endpoint is rate-limited). */
  solanaRpcUrl: z.string().url(),
  /** Upstash Redis REST (shared rate limits across serverless instances). Optional: falls back to in-memory. */
  upstashUrl: z.string().url().or(z.literal("")),
  upstashToken: z.string(),
  /** Web Push (VAPID) private key for due-schedule notifications. */
  vapidPrivateKey: z.string(),
  vapidSubject: z.string(),
  /** QStash signing keys (verify scheduler callbacks). Rotate by moving NEXT → CURRENT. */
  qstashCurrentSigningKey: z.string(),
  qstashNextSigningKey: z.string(),
  /** Privy Earn vault id (Dashboard → Wallet infrastructure → Earn). Empty = Earn hidden. */
  privyEarnVaultId: z.string(),
  /** Optional override of the pinned Earn vault "address,chainId,assetAddress" (see lib/earn DEFAULT_VAULT_PIN). */
  earnVaultPin: z.string(),
});

export const privateConfig = privateConfigSchema.parse({
  neynarApiKey: process.env.NEYNAR_API_KEY || "",
  farcasterAssociationFullSendTech: process.env.FARCASTER_ASSOCIATION_FULL_SEND_TECH || "",
  coingeckoApiKey: process.env.COINGECKO_API_KEY || "",
  xaiApiKey: process.env.XAI_API_KEY || "",
  alchemyApiKey: process.env.ALCHEMY_API_KEY || "",
  privyAppSecret: process.env.PRIVY_APP_SECRET || "",
  privyAuthorizationKey: process.env.PRIVY_AUTHORIZATION_KEY || "",
  privyEarnVaultId: process.env.PRIVY_EARN_VAULT_ID || "",
  earnVaultPin: process.env.EARN_VAULT_PIN || "",
  baseBuilderAddress: process.env.BASE_BUILDER_ADDRESS || "",
  lifiFee: process.env.FEE_ENABLED === "1" ? Number(process.env.LIFI_FEE ?? 0) : 0,
  xaiModel: process.env.XAI_MODEL || "grok-4.7",
  xaiBaseUrl: process.env.XAI_BASE_URL || "https://api.x.ai/v1",
  lifiApiKey: process.env.LIFI_API_KEY || "",
  lifiIntegrator: process.env.LIFI_INTEGRATOR || "full-send",
  sessionSecret: process.env.SESSION_SECRET || "",
  cronSecret: process.env.CRON_SECRET || "",
  linkSecret: process.env.LINK_SECRET || "",
  solanaRpcUrl: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
  upstashUrl: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "",
  upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "",
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || "",
  vapidSubject: process.env.VAPID_SUBJECT || `mailto:${LEGAL_CONTACT}`,
  qstashCurrentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY || "",
  qstashNextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY || "",
  scheduleSpenderKey: process.env.SCHEDULE_SPENDER_KEY || "",
  scheduleExecutorEnabled: process.env.SCHEDULE_EXECUTOR_ENABLED === "true",
  scheduleExecutorChainIds: (process.env.SCHEDULE_EXECUTOR_CHAIN_IDS || "8453").split(",").map((x) => Number(x.trim())).filter((n) => n === 8453 || n === 84532),
  paymasterUrl: process.env.PAYMASTER_URL || "",
  paymasterProvider: (process.env.PAYMASTER_PROVIDER || "") as "cdp" | "pimlico" | "",
  paymasterChainIds: (process.env.PAYMASTER_CHAIN_IDS || process.env.NEXT_PUBLIC_PAYMASTER_CHAIN_IDS || "8453").split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0),
});

export const features = {
  ai: Boolean(privateConfig.xaiApiKey),
  neynar: Boolean(privateConfig.neynarApiKey),
  schedules: Boolean(process.env.DATABASE_URL) && privateConfig.sessionSecret.length >= 32,
  links: privateConfig.linkSecret.length >= 32,
  paymaster: Boolean(privateConfig.paymasterUrl),
  dca: Boolean(process.env.DATABASE_URL) && privateConfig.sessionSecret.length >= 32,
  dcaFast: Boolean(process.env.DATABASE_URL) && privateConfig.sessionSecret.length >= 32 && Boolean(privateConfig.privyAppSecret) && Boolean(privateConfig.privyAuthorizationKey),
};

/** Server-only RPC override (RPC_<CHAIN>) — keeps paid RPC URLs out of the browser bundle. */
export function serverRpcOverride(chainKey: string): string | undefined {
  return process.env[`RPC_${chainKey.toUpperCase()}`] || undefined;
}
