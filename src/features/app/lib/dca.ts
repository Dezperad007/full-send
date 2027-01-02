/**
 * Unified Auto-DCA: cadence math, CoW vs Privy Fast routing, and plan guards.
 * Pure — shared by the UI, APIs, cron runner, and tests. Never signs or sends.
 */
import { NATIVE_TOKEN, type ChainKey } from "@/features/app/lib/chains";
import { canSwapFrom } from "@/features/app/lib/chain-caps";

export const DCA_FREQS = ["1m", "5m", "15m", "1h", "daily", "weekly"] as const;
export type DcaFreq = (typeof DCA_FREQS)[number];

export const DCA_INTERVAL_MS: Record<DcaFreq, number> = {
  "1m": 60_000,
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  daily: 24 * 60 * 60_000,
  weekly: 7 * 24 * 60 * 60_000,
};

export const DCA_INTERVAL_SEC: Record<DcaFreq, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  daily: 86_400,
  weekly: 604_800,
};

export type DcaEngine = "cow" | "privy";

/** CoW Protocol TWAP is live on these Full Send chains (ComposableCoW + Poller + Shed). */
export const COW_TWAP_CHAIN_IDS = new Set([1, 8453, 42161, 10, 137, 56, 43114, 100, 59144]);

/**
 * Conservative per-part USD floors. CoW publishes ~$1 on L2s and ~$1,000 on Ethereum
 * (Nov 2026); we keep a slightly higher L2 floor so a plan that CoW would reject
 * is routed to Fast DCA instead of failing at placement.
 */
export const COW_MIN_SLICE_USD: Record<number, number> = {
  1: 1000,
  8453: 5,
  42161: 5,
  10: 5,
  137: 5,
  56: 5,
  43114: 5,
  100: 5,
  59144: 5,
};

/** Tokens CoW typically routes. Anything else is treated as long-tail and uses Fast DCA. */
const COW_SYMBOLS = new Set([
  "USDC", "USDT", "DAI", "USDS", "USDE", "PYUSD", "EURC",
  "WETH", "ETH", "WBTC", "CBBTC", "CBETH", "WSTETH", "RETH",
  "ARB", "OP", "LINK", "UNI", "AAVE", "MKR", "LDO", "CRV",
  "POL", "MATIC", "BNB", "AVAX", "XDAI", "WXDAI",
]);

export const MAX_DCA_PLANS_PER_OWNER = 20;
export const MAX_DCA_RUNS = 10_000;
export const MAX_DCA_SECONDS = 366 * 86400;
export const MIN_PRIVY_SLICE_USD = 0.5;

export type DcaRouteInput = {
  chainId: number;
  freq: DcaFreq;
  sellSymbol: string;
  buySymbol: string;
  sellToken: string;
  buyToken: string;
  sliceUsd: number;
  maxRuns: number;
  /** True when CoW's order book quoted this pair (optional live check). */
  cowQuoted?: boolean | null;
  privyEmbedded: boolean;
  privyFastReady: boolean;
};

export type DcaRoute = {
  engine: DcaEngine | null;
  eligibleCow: boolean;
  eligiblePrivy: boolean;
  reasons: string[];
  cowBlockers: string[];
  privyBlockers: string[];
};

export function isDcaFreq(v: unknown): v is DcaFreq {
  return typeof v === "string" && (DCA_FREQS as readonly string[]).includes(v);
}

export function intervalMs(freq: DcaFreq): number {
  return DCA_INTERVAL_MS[freq];
}

export function intervalSec(freq: DcaFreq): number {
  return DCA_INTERVAL_SEC[freq];
}

/** Next run after `from` (exclusive of `from` when `from` is itself a scheduled instant). */
export function nextDcaRunAt(freq: DcaFreq, from: number): number {
  return from + intervalMs(freq);
}

/** First run: start immediately for 1-minute plans, otherwise one interval from `now`. */
export function firstDcaRunAt(freq: DcaFreq, now: number): number {
  return freq === "1m" ? now : now + intervalMs(freq);
}

/**
 * Plan expiry from cadence × max buys, plus one interval of slack (at least 1 hour).
 * Daily/weekly plans keep a 1-day cushion. Always capped at the existing 1-year rule.
 */
export function dcaExpiresAt(freq: DcaFreq, maxRuns: number, now: number): number {
  const runs = Math.max(1, Math.floor(maxRuns) || 1);
  const span = runs * intervalMs(freq);
  const slack = Math.max(intervalMs(freq), 60 * 60_000);
  const cushion = intervalMs(freq) >= 86_400_000 ? 86_400_000 : slack;
  return Math.min(now + span + cushion, now + MAX_DCA_SECONDS * 1000);
}

export function cowMinSliceUsd(chainId: number): number | null {
  return COW_MIN_SLICE_USD[chainId] ?? null;
}

export function isCowChain(chainId: number): boolean {
  return COW_TWAP_CHAIN_IDS.has(chainId);
}

export function isCowToken(symbol: string, token: string): boolean {
  if (token.toLowerCase() === NATIVE_TOKEN) return true; // wrapped to WETH before the TWAP
  return COW_SYMBOLS.has(symbol.toUpperCase());
}

export function isNativeToken(token: string): boolean {
  const t = token.toLowerCase();
  return t === NATIVE_TOKEN || t === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
}

/** Canonical wrapped-native for CoW (CoW cannot sell native ETH). */
export const WRAPPED_NATIVE: Partial<Record<ChainKey, `0x${string}`>> = {
  ethereum: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  base: "0x4200000000000000000000000000000000000006",
  arbitrum: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
  optimism: "0x4200000000000000000000000000000000000006",
  polygon: "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270",
  bsc: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
  avalanche: "0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7",
  gnosis: "0xe91D153E0b41518A2Ce8Dd3D7944Fa863463a97d",
  linea: "0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f",
};

export function wrappedNative(chain: ChainKey): `0x${string}` | null {
  return WRAPPED_NATIVE[chain] ?? null;
}

/**
 * Route a plan to CoW TWAP when eligible; otherwise Privy Fast DCA.
 * 1-minute cadence, sub-minimum slices, long-tail tokens, and non-CoW chains
 * all prefer Fast DCA when the user has a Privy embedded wallet.
 */
export function routeDca(i: DcaRouteInput): DcaRoute {
  const cowBlockers: string[] = [];
  const privyBlockers: string[] = [];

  if (!isCowChain(i.chainId)) cowBlockers.push("CoW TWAP is not available on this chain.");
  if (i.freq === "1m") cowBlockers.push("CoW TWAP starts at 5-minute intervals.");
  if (i.maxRuns < 2) cowBlockers.push("CoW TWAP needs at least 2 buys.");
  const min = cowMinSliceUsd(i.chainId);
  if (min != null && i.sliceUsd + 1e-9 < min) cowBlockers.push(`Each CoW buy must be at least $${min} on this chain.`);
  if (!isCowToken(i.sellSymbol, i.sellToken) || !isCowToken(i.buySymbol, i.buyToken)) {
    cowBlockers.push("CoW TWAP does not route this token pair.");
  }
  if (i.cowQuoted === false) cowBlockers.push("CoW has no route for this pair right now.");

  if (!i.privyEmbedded) privyBlockers.push("Fast DCA needs your Full Send wallet.");
  if (!i.privyFastReady) privyBlockers.push("Fast DCA is not enabled on this deployment yet.");
  if (i.sliceUsd > 0 && i.sliceUsd + 1e-9 < MIN_PRIVY_SLICE_USD) privyBlockers.push(`Each Fast DCA buy must be at least $${MIN_PRIVY_SLICE_USD}.`);

  const eligibleCow = cowBlockers.length === 0;
  const eligiblePrivy = privyBlockers.length === 0;
  const reasons: string[] = [];
  let engine: DcaEngine | null = null;
  if (eligibleCow) {
    engine = "cow";
    reasons.push("Standard DCA uses CoW TWAP. You sign once in your wallet, and each buy spends only the amount you set.");
  } else if (eligiblePrivy) {
    engine = "privy";
    reasons.push("This plan uses Fast DCA for quicker or smaller buys. Full Send can place only the buys you approve.");
    reasons.push(...cowBlockers);
  } else if (i.freq === "1m") {
    reasons.push("1-minute buys run from your Full Send wallet. Add USDC to it to start.");
    reasons.push(...privyBlockers);
    reasons.push(...cowBlockers);
  } else {
    reasons.push(...cowBlockers, ...privyBlockers);
  }
  return { engine, eligibleCow, eligiblePrivy, reasons, cowBlockers, privyBlockers };
}

export type DcaGuardInput = {
  now: number;
  status: string;
  nextRunAt: number;
  expiresAt: number;
  runs: number;
  maxRuns: number | null;
  spent: bigint;
  cap: bigint;
  slice: bigint;
  slippageBps: number;
  quotedOut: bigint;
  minOut: bigint;
};

export type DcaGuardResult = { ok: true } | { ok: false; reason: string; terminal?: boolean };

/** Slippage / cap / expiry / status checks before a Fast DCA slice is signed. */
export function guardDcaRun(i: DcaGuardInput): DcaGuardResult {
  if (i.status !== "active") return { ok: false, reason: "Plan is not active", terminal: i.status === "cancelled" || i.status === "done" || i.status === "revoked" };
  if (i.now >= i.expiresAt) return { ok: false, reason: "Plan expired", terminal: true };
  if (i.maxRuns != null && i.runs >= i.maxRuns) return { ok: false, reason: "Max buys reached", terminal: true };
  if (i.slice <= 0n) return { ok: false, reason: "Slice amount must be positive" };
  if (i.cap > 0n && i.spent + i.slice > i.cap) return { ok: false, reason: "Plan spend cap reached", terminal: true };
  if (i.slippageBps < 1 || i.slippageBps > 500) return { ok: false, reason: "Slippage out of range" };
  if (i.minOut > 0n && i.quotedOut < i.minOut) return { ok: false, reason: "Quote is below the plan's minimum output" };
  return { ok: true };
}

export function minOutFromSlippage(quoted: bigint, slippageBps: number): bigint {
  if (quoted <= 0n) return 0n;
  const bps = BigInt(Math.max(0, Math.min(10_000, Math.floor(slippageBps))));
  return (quoted * (10_000n - bps)) / 10_000n;
}

export function chainSupportsDca(chain: ChainKey): boolean {
  return canSwapFrom(chain);
}
