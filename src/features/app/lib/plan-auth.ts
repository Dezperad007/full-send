/**
 * EIP-712 typed data for Auto-send and Fast DCA plan approval.
 * Shared by the browser (wallet prompt) and the server (signature check).
 * The wallet shows these fields so the user can read the exact limits.
 */

export const PLAN_NONCE_TTL_SEC = 5 * 60;

export const planAuthDomain = (chainId: number) =>
  ({ name: "Full Send", version: "1", chainId }) as const;

export const autoSendPlanTypes = {
  AutoSendPlan: [
    { name: "owner", type: "address" },
    { name: "recipients", type: "address[]" },
    { name: "token", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "amounts", type: "uint256[]" },
    { name: "totalCap", type: "uint256" },
    { name: "maxRuns", type: "uint256" },
    { name: "expiresAt", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const fastDcaPlanTypes = {
  FastDcaPlan: [
    { name: "owner", type: "address" },
    { name: "sellToken", type: "address" },
    { name: "buyToken", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "amountPerRun", type: "uint256" },
    { name: "totalCap", type: "uint256" },
    { name: "maxRuns", type: "uint256" },
    { name: "expiresAt", type: "uint256" },
    { name: "slippageBps", type: "uint256" },
    { name: "freq", type: "string" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export type AutoSendPlanMessage = {
  owner: `0x${string}`;
  recipients: `0x${string}`[];
  token: `0x${string}`;
  chainId: bigint;
  amounts: bigint[];
  totalCap: bigint;
  maxRuns: bigint;
  expiresAt: bigint;
  nonce: `0x${string}`;
};

export type FastDcaPlanMessage = {
  owner: `0x${string}`;
  sellToken: `0x${string}`;
  buyToken: `0x${string}`;
  chainId: bigint;
  amountPerRun: bigint;
  totalCap: bigint;
  maxRuns: bigint;
  expiresAt: bigint;
  slippageBps: bigint;
  freq: string;
  nonce: `0x${string}`;
};

export function autoSendPlanMessage(p: {
  owner: string;
  recipients: string[];
  token: string;
  chainId: number;
  amounts: string[];
  totalCap: string;
  maxRuns: number;
  expiresAt: number;
  nonce: string;
}): AutoSendPlanMessage {
  return {
    owner: p.owner as `0x${string}`,
    recipients: p.recipients.map((a) => a as `0x${string}`),
    token: p.token as `0x${string}`,
    chainId: BigInt(p.chainId),
    amounts: p.amounts.map((a) => BigInt(a)),
    totalCap: BigInt(p.totalCap),
    maxRuns: BigInt(p.maxRuns),
    expiresAt: BigInt(p.expiresAt),
    nonce: p.nonce as `0x${string}`,
  };
}

export function fastDcaPlanMessage(p: {
  owner: string;
  sellToken: string;
  buyToken: string;
  chainId: number;
  amountPerRun: string;
  totalCap: string;
  maxRuns: number;
  expiresAt: number;
  slippageBps: number;
  freq: string;
  nonce: string;
}): FastDcaPlanMessage {
  return {
    owner: p.owner as `0x${string}`,
    sellToken: p.sellToken as `0x${string}`,
    buyToken: p.buyToken as `0x${string}`,
    chainId: BigInt(p.chainId),
    amountPerRun: BigInt(p.amountPerRun),
    totalCap: BigInt(p.totalCap),
    maxRuns: BigInt(p.maxRuns),
    expiresAt: BigInt(p.expiresAt),
    slippageBps: BigInt(p.slippageBps),
    freq: p.freq,
    nonce: p.nonce as `0x${string}`,
  };
}

/** Stable hash input so a multi-recipient Auto-send can reuse one signature for each matching leg. */
export function autoSendPayloadKey(p: {
  owner: string;
  recipients: string[];
  token: string;
  chainId: number;
  amounts: string[];
  totalCap: string;
  maxRuns: number;
  expiresAt: number;
  nonce: string;
}): string {
  return [
    "autosend",
    p.owner.toLowerCase(),
    p.recipients.map((a) => a.toLowerCase()).join(","),
    p.token.toLowerCase(),
    String(p.chainId),
    p.amounts.join(","),
    p.totalCap,
    String(p.maxRuns),
    String(p.expiresAt),
    p.nonce.toLowerCase(),
  ].join("|");
}

export function fastDcaPayloadKey(p: {
  owner: string;
  sellToken: string;
  buyToken: string;
  chainId: number;
  amountPerRun: string;
  totalCap: string;
  maxRuns: number;
  expiresAt: number;
  slippageBps: number;
  freq: string;
  nonce: string;
}): string {
  return [
    "fastdca",
    p.owner.toLowerCase(),
    p.sellToken.toLowerCase(),
    p.buyToken.toLowerCase(),
    String(p.chainId),
    p.amountPerRun,
    p.totalCap,
    String(p.maxRuns),
    String(p.expiresAt),
    String(p.slippageBps),
    p.freq,
    p.nonce.toLowerCase(),
  ].join("|");
}
