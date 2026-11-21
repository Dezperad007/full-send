/** Curated Earn options (Morpho ERC-4626 vaults + Aave v3 USDC) plus helpers. Addresses are verified, never invented. */
import { encodeFunctionData, erc20Abi, erc4626Abi, parseAbi, type Address, type Hex } from "viem";
import { encodeApprove, type PreparedCall } from "@/features/app/lib/calls";
import { DEFAULT_VAULT_PIN, PIN_START_BLOCK } from "@/features/app/lib/earn";

export const BASE_CHAIN_ID = 8453;
/** Official Circle USDC on Base — confirmed as `asset()` on every vault below and as Aave's USDC underlying. */
export const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
/** Canonical wrapped ETH on Base — confirmed as `asset()` on the Moonwell Flagship ETH vault. */
export const WETH_BASE = "0x4200000000000000000000000000000000000006" as const;

/** Aave v3 Pool on Base — from aave-address-book `AaveV3Base.POOL` and `aBasUSDC.POOL()`. */
export const AAVE_V3_POOL_BASE = "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5" as const;
/** Aave v3 aBasUSDC — from aave-address-book `AaveV3Base.ASSETS.USDC.A_TOKEN`, `UNDERLYING_ASSET_ADDRESS()`, and Pool.getReserveData. */
export const AAVE_V3_USDC_ATOKEN = "0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB" as const;
/** Aave v3 Protocol Data Provider on Base — aave-address-book `AAVE_PROTOCOL_DATA_PROVIDER`. */
export const AAVE_V3_DATA_PROVIDER = "0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A" as const;

export const MORPHO_GRAPHQL = "https://blue-api.morpho.org/graphql";
export const MORPHO_GRAPHQL_FALLBACK = "https://api.morpho.org/graphql";

export const AAVE_POOL_ABI = parseAbi([
  "function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)",
  "function withdraw(address asset, uint256 amount, address to) returns (uint256)",
]);
export const AAVE_DATA_PROVIDER_ABI = parseAbi([
  "function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)",
]);

export const MAX_UINT256 = (1n << 256n) - 1n;
export const RAY = 10n ** 27n;
/** Aave's seconds-per-year (365 days). */
export const AAVE_SECONDS_PER_YEAR = 365 * 24 * 60 * 60;

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export type YieldKind = "erc4626" | "aave-v3-supply";
export type YieldSource = "privy" | "morpho" | "aave";

export type YieldOptionDef = {
  id: string;
  kind: YieldKind;
  source: YieldSource;
  protocol: "Privy Earn" | "Morpho" | "Aave";
  name: string;
  curator?: string;
  chainId: typeof BASE_CHAIN_ID;
  /** ERC-4626 vault, or the Aave aToken for the user's position. */
  address: `0x${string}`;
  /** Aave Pool (supply/withdraw target). */
  pool?: `0x${string}`;
  asset: { address: `0x${string}`; symbol: string; decimals: number };
  /** First block to scan for ERC-4626 Deposit/Withdraw events (contract creation, from Morpho API). */
  startBlock: number;
  risk: string;
};

export type YieldOptionView = YieldOptionDef & {
  apyPct: number | null;
  tvlUsd: number | null;
};

/** Verified 2026-11-19: Morpho GraphQL (listed=true, asset + creationBlockNumber) and on-chain name()/asset(); Aave from aave-address-book + on-chain. */
export const YIELD_OPTIONS: readonly YieldOptionDef[] = [
  {
    id: "privy-steakhouse-usdc",
    kind: "erc4626",
    source: "privy",
    protocol: "Privy Earn",
    name: "Steakhouse Prime USDC",
    curator: "Steakhouse",
    chainId: BASE_CHAIN_ID,
    address: DEFAULT_VAULT_PIN.address as `0x${string}`,
    asset: { address: USDC_BASE, symbol: "USDC", decimals: 6 },
    startBlock: PIN_START_BLOCK,
    risk: "Offered through Privy Earn; yield comes from a Morpho USDC vault curated by Steakhouse. Rates change and are not guaranteed. Smart-contract bugs, curator decisions or low liquidity can delay withdrawals or lose funds. A share of the yield may go to the app as a fee. Not a bank account and not insured.",
  },
  {
    id: "morpho-gauntlet-usdc-prime",
    kind: "erc4626",
    source: "morpho",
    protocol: "Morpho",
    name: "Gauntlet USDC Prime",
    curator: "Gauntlet",
    chainId: BASE_CHAIN_ID,
    address: "0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61",
    asset: { address: USDC_BASE, symbol: "USDC", decimals: 6 },
    startBlock: 15_327_791, // Morpho API creationBlockNumber
    risk: "Morpho vault curated by Gauntlet. Allocates USDC across Morpho Blue markets. Rates change and are not guaranteed. Smart-contract bugs, curator decisions or low liquidity can delay withdrawals or lose funds. Not a bank account and not insured.",
  },
  {
    id: "morpho-steakhouse-usdc",
    kind: "erc4626",
    source: "morpho",
    protocol: "Morpho",
    name: "Steakhouse USDC",
    curator: "Steakhouse",
    chainId: BASE_CHAIN_ID,
    address: "0xbeeF010f9cb27031ad51e3333f9aF9C6B1228183",
    asset: { address: USDC_BASE, symbol: "USDC", decimals: 6 },
    startBlock: 15_183_452,
    risk: "Morpho vault curated by Steakhouse. Allocates USDC across Morpho Blue markets. Rates change and are not guaranteed. Smart-contract bugs, curator decisions or low liquidity can delay withdrawals or lose funds. Not a bank account and not insured.",
  },
  {
    id: "morpho-moonwell-flagship-usdc",
    kind: "erc4626",
    source: "morpho",
    protocol: "Morpho",
    name: "Moonwell Flagship USDC",
    curator: "Moonwell",
    chainId: BASE_CHAIN_ID,
    address: "0xc1256Ae5FF1cf2719D4937adb3bbCCab2E00A2Ca",
    asset: { address: USDC_BASE, symbol: "USDC", decimals: 6 },
    startBlock: 15_620_450,
    risk: "Morpho vault curated for Moonwell Flagship (Anthias Labs). Allocates USDC across Morpho Blue markets. Rates change and are not guaranteed. Smart-contract bugs, curator decisions or low liquidity can delay withdrawals or lose funds. Not a bank account and not insured.",
  },
  {
    id: "morpho-moonwell-flagship-eth",
    kind: "erc4626",
    source: "morpho",
    protocol: "Morpho",
    name: "Moonwell Flagship ETH",
    curator: "Moonwell",
    chainId: BASE_CHAIN_ID,
    address: "0xa0E430870c4604CcfC7B38Ca7845B1FF653D0ff1",
    asset: { address: WETH_BASE, symbol: "WETH", decimals: 18 },
    startBlock: 15_620_508,
    risk: "Morpho vault curated for Moonwell Flagship. You deposit and withdraw WETH (wrapped ETH), not regular ETH. Rates change and are not guaranteed. Smart-contract bugs, curator decisions or low liquidity can delay withdrawals or lose funds. Not a bank account and not insured.",
  },
  {
    id: "aave-v3-usdc",
    kind: "aave-v3-supply",
    source: "aave",
    protocol: "Aave",
    name: "Aave v3 USDC",
    curator: "Aave",
    chainId: BASE_CHAIN_ID,
    address: AAVE_V3_USDC_ATOKEN,
    pool: AAVE_V3_POOL_BASE,
    asset: { address: USDC_BASE, symbol: "USDC", decimals: 6 },
    startBlock: 2_375_000, // Aave v3 on Base went live mid-2023; conservative floor for any future event scans
    risk: "Supplies USDC to Aave v3 on Base. Your balance is held as aUSDC, which grows in place as interest accrues. If you use the same wallet to borrow on Aave, this deposit can be liquidated. Rates change and are not guaranteed. Smart-contract bugs or low liquidity can delay withdrawals or lose funds. Not a bank account and not insured.",
  },
];

export const optionById = (id: string) => YIELD_OPTIONS.find((o) => o.id === id);
export const optionByAddress = (addr: string) => YIELD_OPTIONS.find((o) => o.address.toLowerCase() === addr.toLowerCase());
export const isAllowedEarnVault = (addr: string) => {
  const o = optionByAddress(addr);
  return !!o && o.kind === "erc4626";
};
export function startBlockFor(addr: string, pinAddress = DEFAULT_VAULT_PIN.address, pinStart = PIN_START_BLOCK): number {
  if (addr.toLowerCase() === pinAddress.toLowerCase()) return pinStart;
  return optionByAddress(addr)?.startBlock ?? 0;
}

/** Morpho `netApy` is a fraction (0.09 = 9%). Values outside 0–200% are treated as bad data (dash). */
export function morphoApyPct(netApy: unknown): number | null {
  const n = num(netApy);
  if (n === null || n < 0 || n > 2) return null;
  return n * 100;
}

/** Map a Morpho GraphQL vaults payload to per-address APY/TVL. Missing or malformed entries are omitted. */
export function parseMorphoVaults(raw: unknown): Record<string, { apyPct: number | null; tvlUsd: number | null }> {
  const items = (raw as { data?: { vaults?: { items?: unknown } } } | null)?.data?.vaults?.items;
  if (!Array.isArray(items)) return {};
  const out: Record<string, { apyPct: number | null; tvlUsd: number | null }> = {};
  for (const it of items) {
    const r = (it ?? {}) as Record<string, unknown>;
    const addr = String(r.address ?? "").toLowerCase();
    if (!ADDR.test(addr)) continue;
    const st = (r.state ?? {}) as Record<string, unknown>;
    out[addr] = { apyPct: morphoApyPct(st.netApy), tvlUsd: num(st.totalAssetsUsd) };
  }
  return out;
}

/** APY % from Aave `liquidityRate` (ray, 1e27), compounded over 365 days. */
export function aaveApyPctFromLiquidityRate(rateRay: bigint): number | null {
  if (rateRay < 0n) return null;
  if (rateRay === 0n) return 0;
  // apr = rateRay / 1e27, computed with 12 decimal places so it fits in Number safely
  const scale = 10n ** 12n;
  const apr = Number((rateRay * scale) / RAY) / 1e12;
  if (!Number.isFinite(apr) || apr < 0 || apr > 2) return null;
  const apy = (1 + apr / AAVE_SECONDS_PER_YEAR) ** AAVE_SECONDS_PER_YEAR - 1;
  return Number.isFinite(apy) ? apy * 100 : null;
}

/** Decode Protocol Data Provider getReserveData (ABI words) into the fields we use. */
export function parseAaveReserveWords(words: readonly bigint[]): { totalAToken: bigint; liquidityRate: bigint } | null {
  if (words.length < 6) return null;
  return { totalAToken: words[2]!, liquidityRate: words[5]! };
}

export function tvlUsdFromAmount(amount: bigint, decimals: number, priceUsd = 1): number | null {
  if (decimals < 0 || decimals > 36) return null;
  const n = Number(amount) / 10 ** decimals * priceUsd;
  return Number.isFinite(n) ? n : null;
}

export type EarnSpend = {
  option: YieldOptionDef;
  mode: "deposit" | "withdraw";
  amount: bigint;
  owner: Address;
  allowance: bigint;
  shares?: bigint;
  inVault: bigint;
  /** Full exit: ERC-4626 redeem(all shares), Aave Pool.withdraw(type(uint256).max). */
  all?: boolean;
};

/** Builds wallet calls for a deposit or withdrawal. The caller must still get a user confirmation before sending. */
export function buildEarnCalls(s: EarnSpend): { ok: true; calls: PreparedCall[] } | { ok: false; error: string } {
  if (!ADDR.test(s.owner)) return { ok: false, error: "Wallet not connected." };
  const full = s.mode === "withdraw" && (s.all === true || (s.amount === s.inVault && (s.option.kind === "aave-v3-supply" || (s.shares !== undefined && s.shares > 0n))));
  if (!full && s.amount <= 0n) return { ok: false, error: "Enter an amount above 0." };
  if (full && s.inVault <= 0n && !(s.shares !== undefined && s.shares > 0n)) return { ok: false, error: "Nothing to withdraw." };
  const max = s.mode === "deposit" ? null : s.inVault;
  if (!full && max !== null && s.amount > max) return { ok: false, error: "Amount is more than you have in this position." };
  const spender: Address = (s.option.kind === "aave-v3-supply" ? s.option.pool : s.option.address) as Address;
  if (!spender || !ADDR.test(spender)) return { ok: false, error: "This option isn't available." };
  const calls: PreparedCall[] = [];
  if (s.mode === "deposit" && s.allowance < s.amount) {
    calls.push({
      id: "earn-approve",
      to: s.option.asset.address as Address,
      data: encodeApprove(spender, s.amount),
      label: `Allow ${s.option.asset.symbol}`,
      valueUsd: 0,
      kind: "approve",
    });
  }
  let data: Hex;
  if (s.option.kind === "aave-v3-supply") {
    if (s.mode === "deposit") {
      data = encodeFunctionData({ abi: AAVE_POOL_ABI, functionName: "supply", args: [s.option.asset.address as Address, s.amount, s.owner, 0] });
    } else {
      data = encodeFunctionData({ abi: AAVE_POOL_ABI, functionName: "withdraw", args: [s.option.asset.address as Address, full ? MAX_UINT256 : s.amount, s.owner] });
    }
  } else if (s.mode === "deposit") {
    data = encodeFunctionData({ abi: erc4626Abi, functionName: "deposit", args: [s.amount, s.owner] });
  } else {
    if (full && !(s.shares !== undefined && s.shares > 0n)) return { ok: false, error: "Can't exit the full position until the share balance is known." };
    data = full
      ? encodeFunctionData({ abi: erc4626Abi, functionName: "redeem", args: [s.shares!, s.owner, s.owner] })
      : encodeFunctionData({ abi: erc4626Abi, functionName: "withdraw", args: [s.amount, s.owner, s.owner] });
  }
  calls.push({
    id: s.mode === "deposit" ? "earn-deposit" : "earn-withdraw",
    to: spender,
    data,
    label: s.mode === "deposit" ? `Deposit ${s.option.asset.symbol}` : `Withdraw ${s.option.asset.symbol}`,
    valueUsd: 0,
    kind: s.mode === "deposit" ? "deposit" : "withdraw",
  });
  return { ok: true, calls };
}

/** Honest copy for the review dialog: approve+deposit only batches when the wallet is smart or advertises atomic batching. */
export function earnSignatureCopy(signatures: number, mode: "deposit" | "withdraw", needsApprove: boolean): string {
  if (signatures <= 1) {
    return needsApprove && mode === "deposit"
      ? "Your wallet will ask you to sign once (allow and deposit together)."
      : "Your wallet will ask you to sign 1 transaction.";
  }
  return mode === "deposit" && needsApprove
    ? `Your wallet will ask you to sign ${signatures} times (allow, then deposit).`
    : `Your wallet will ask you to sign ${signatures} transaction${signatures > 1 ? "s" : ""}.`;
}

/** Short display for an Earn amount (max 4 fraction digits, no grouping). Exact values stay in bigint state. */
export function fmtEarnAmount(x: bigint, decimals: number): string {
  if (decimals < 0 || decimals > 36) return "0";
  const keep = Math.min(4, decimals);
  const extra = decimals - keep;
  let n = x;
  if (extra > 0) {
    const div = 10n ** BigInt(extra);
    n = (x + div / 2n) / div;
  }
  const neg = n < 0n;
  if (neg) n = -n;
  const s = n.toString().padStart(keep + 1, "0");
  const i = s.slice(0, s.length - keep) || "0";
  const f = (keep ? s.slice(s.length - keep) : "").replace(/0+$/, "");
  return `${neg ? "-" : ""}${i}${f ? `.${f}` : ""}`;
}

/** Compact TVL for the picker (dash when unknown). */
export function fmtTvlUsd(n: number | null): string {
  if (n === null || !Number.isFinite(n) || n < 0) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n).toLocaleString()}`;
}
