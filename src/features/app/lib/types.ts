import type { ChainKey } from "@/features/app/lib/chains";

export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export type TokenAsset = {
  /** `${chain}:${contract|native}` */
  id: string;
  chain: ChainKey;
  chainId: number;
  name: string;
  symbol: string;
  decimals: number;
  /** raw on-chain balance (base units) as decimal string */
  rawBalance: string;
  /** human readable full-precision balance */
  balance: string;
  balanceNum: number;
  priceUsd: number;
  valueUsd: number;
  contractAddress: Address | null;
  logoUrl: string | null;
  isNative: boolean;
  /** No reliable USD price found — still shown, value counts as $0. */
  unpriced?: boolean;
  /** Looks like an airdropped scam/spam token — hidden unless "Show hidden" is on. */
  spam?: boolean;
  /** Trust badge: on a trusted list / canonical contract, not checked, or a red flag (look-alike, impostor, blocked). */
  trust?: "verified" | "unverified" | "warning";
  /** Why it got that badge (shown on hover / long-press). */
  trustNote?: string;
  /** Zora creator or content coin. */
  zora?: "creator" | "content";
  /** Wallet that holds it. Differs from the connected wallet for linked (view-only) Farcaster addresses. */
  owner?: Address;
  /** Held by a linked wallet you aren't signed in with — visible, not spendable here. */
  viewOnly?: boolean;
};

export type ResolvedRecipient = {
  /** raw input the user typed: 0x…, name.eth, @handle */
  input: string;
  address: Address;
  label: string;
  source: "address" | "ens" | "basename" | "farcaster" | "addressBook";
  pfpUrl?: string | null;
  fid?: number;
};

/** One concrete transfer: asset → recipient, human amount. */
export type TargetToken = {
  address: Address;
  symbol: string;
  decimals: number;
  logoURI?: string | null;
  priceUSD?: number;
};

export type TransferLine = {
  id: string;
  asset: TokenAsset;
  recipient: ResolvedRecipient;
  amount: string;
  /** Cross-chain: recipient receives on this chain. Undefined/same = direct transfer. */
  toChain?: ChainKey;
  /** Recipient receives this token (defaults to same asset / its bridged equivalent). */
  toToken?: TargetToken;
};

export type BridgeTrack = {
  fromChainId: number;
  toChainId: number;
  bridge: string | null;
  /** LI.FI's estimated duration, seconds (optional; used for the "taking longer than usual" nudge). */
  etaSec?: number;
};

export type LineStatus = "queued" | "signing" | "pending" | "success" | "error";

/** v3.58: tokens/amounts behind a line, for the activity CSV. Amounts are human-readable decimal strings. */
export type TradeInfo = { inSymbol: string; inAmount: string; outSymbol?: string; outAmount?: string; feeUsd?: number };

export type ExecLine = {
  id: string;
  label: string;
  chain: ChainKey;
  status: LineStatus;
  /** Final recipient (transfers + cross-chain sends) — used for new/lookalike checks. */
  to?: Address;
  hash?: Hex;
  error?: string;
  valueUsd: number;
  bridge?: BridgeTrack;
  bridgeStatus?: import("@/features/app/lib/bridge-status").BridgeStatus;
  receivingTx?: string;
  /** v3.58 */
  kind?: import("@/features/app/lib/calls").PreparedCall["kind"];
  trade?: TradeInfo;
  /** Plain-English explanation of `error` (v3.58). */
  errorHint?: string;
};

export type HistoryEntry = {
  id: string;
  timestamp: number;
  mode: "send" | "swap" | "earn";
  account: Address;
  lines: ExecLine[];
  totalUsd: number;
  summary: string;
  batched: boolean;
  /** wallet prompts this run actually asked for (honest "signed once" copy); absent on older entries */
  confirmations?: number;
  demo?: boolean;
};

export type AddressBookEntry = {
  id: string;
  label: string;
  address: Address;
  createdAt: number;
  /** ENS / Basename / @fname it was looked up from (re-checked on save only). */
  name?: string;
  source?: "address" | "ens" | "basename" | "farcaster";
  /** v3.40: short tags ("family", "rent") for filtering and group sends. */
  tags?: string[];
  /** v3.40: what "Send" pre-fills for this person. Only used when that coin is held; still reviewed and signed as usual. */
  defaultChainId?: number;
  defaultToken?: Address | null;
  defaultSymbol?: string;
  defaultAmount?: string;
  /** Farcaster id when imported from follows. */
  fid?: number;
  updatedAt?: number;
};
