import "server-only";
import { randomBytes } from "node:crypto";
import {
  autoSendPayloadKey,
  autoSendPlanMessage,
  autoSendPlanTypes,
  fastDcaPayloadKey,
  fastDcaPlanMessage,
  fastDcaPlanTypes,
  PLAN_NONCE_TTL_SEC,
  planAuthDomain,
} from "@/features/app/lib/plan-auth";
import { getAuthStore, nonceId, payloadHash } from "@/lib/server/auth-store";
import { serverClient } from "@/lib/server/chain-client";

export type PlanAuthProof = {
  nonce: string;
  signature: string;
  recipients?: string[];
  amounts?: string[];
  totalCap?: string;
  maxRuns?: number;
};

export function issuePlanNonce(): { nonce: `0x${string}`; expiresAt: number } {
  return {
    nonce: (`0x${randomBytes(32).toString("hex")}`) as `0x${string}`,
    expiresAt: Date.now() + PLAN_NONCE_TTL_SEC * 1000,
  };
}

export async function storePlanNonce(owner: string, nonce: string, expiresAt: number) {
  await (await getAuthStore()).putNonce({ id: nonceId(nonce), kind: "plan", owner: owner.toLowerCase(), expiresAt });
}

type VerifyTyped = (p: {
  address: `0x${string}`;
  domain: ReturnType<typeof planAuthDomain>;
  types: typeof autoSendPlanTypes | typeof fastDcaPlanTypes;
  primaryType: "AutoSendPlan" | "FastDcaPlan";
  message: Record<string, unknown>;
  signature: `0x${string}`;
}) => Promise<boolean>;

async function liveVerify(chainId: number): Promise<VerifyTyped | null> {
  const client = serverClient(chainId);
  if (!client) return null;
  return async (p) => client.verifyTypedData(p as never).catch(() => false);
}

let injectedVerify: VerifyTyped | null = null;
export function _setPlanVerifier(v: VerifyTyped | null) { injectedVerify = v; }

export async function verifyAutoSendPlan(p: {
  owner: string;
  chainId: number;
  token: string;
  recipient: string;
  amount: string;
  totalCap: string;
  maxRuns: number;
  expiresAt: number;
  proof: PlanAuthProof;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(p.proof.nonce)) return { ok: false, error: "Plan approval expired — try again" };
  const recipients = (p.proof.recipients?.length ? p.proof.recipients : [p.recipient]).map((a) => a.toLowerCase());
  const amounts = p.proof.amounts?.length ? p.proof.amounts : [p.amount];
  const signedCap = p.proof.totalCap ?? p.totalCap;
  const signedMax = p.proof.maxRuns ?? p.maxRuns;
  if (recipients.length !== amounts.length) return { ok: false, error: "Plan approval does not match this schedule" };
  const idx = recipients.findIndex((a, i) => a === p.recipient.toLowerCase() && amounts[i] === p.amount);
  if (idx < 0) return { ok: false, error: "Plan approval does not match this schedule" };
  if (signedMax !== p.maxRuns) return { ok: false, error: "Plan approval does not match this schedule" };
  if (BigInt(p.totalCap) > BigInt(signedCap)) return { ok: false, error: "Plan approval does not match this schedule" };

  const message = autoSendPlanMessage({
    owner: p.owner,
    recipients,
    token: p.token,
    chainId: p.chainId,
    amounts,
    totalCap: signedCap,
    maxRuns: signedMax,
    expiresAt: p.expiresAt,
    nonce: p.proof.nonce,
  });
  const verify = injectedVerify ?? await liveVerify(p.chainId);
  if (!verify) return { ok: false, error: "Unsupported chain" };
  const ok = await verify({
    address: p.owner as `0x${string}`,
    domain: planAuthDomain(p.chainId),
    types: autoSendPlanTypes,
    primaryType: "AutoSendPlan",
    message: message as unknown as Record<string, unknown>,
    signature: p.proof.signature as `0x${string}`,
  }).catch(() => false);
  if (!ok) return { ok: false, error: "Wallet approval didn't match this Auto-send plan" };

  const key = autoSendPayloadKey({
    owner: p.owner, recipients, token: p.token, chainId: p.chainId, amounts,
    totalCap: signedCap, maxRuns: signedMax, expiresAt: p.expiresAt, nonce: p.proof.nonce,
  });
  const consumed = await (await getAuthStore()).consumePlan({
    id: nonceId(p.proof.nonce),
    owner: p.owner.toLowerCase(),
    payloadHash: payloadHash(key),
    useKey: `${p.recipient.toLowerCase()}:${p.amount}`,
    now: Date.now(),
  });
  if (!consumed) return { ok: false, error: "Plan approval was already used or expired — sign again" };
  return { ok: true };
}

export async function verifyFastDcaPlan(p: {
  owner: string;
  chainId: number;
  sellToken: string;
  buyToken: string;
  amount: string;
  capAmount: string;
  maxRuns: number;
  expiresAt: number;
  slippageBps: number;
  freq: string;
  proof: PlanAuthProof;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(p.proof.nonce)) return { ok: false, error: "Plan approval expired — try again" };
  const message = fastDcaPlanMessage({
    owner: p.owner,
    sellToken: p.sellToken,
    buyToken: p.buyToken,
    chainId: p.chainId,
    amountPerRun: p.amount,
    totalCap: p.capAmount,
    maxRuns: p.maxRuns,
    expiresAt: p.expiresAt,
    slippageBps: p.slippageBps,
    freq: p.freq,
    nonce: p.proof.nonce,
  });
  const verify = injectedVerify ?? await liveVerify(p.chainId);
  if (!verify) return { ok: false, error: "Unsupported chain" };
  const ok = await verify({
    address: p.owner as `0x${string}`,
    domain: planAuthDomain(p.chainId),
    types: fastDcaPlanTypes,
    primaryType: "FastDcaPlan",
    message: message as unknown as Record<string, unknown>,
    signature: p.proof.signature as `0x${string}`,
  }).catch(() => false);
  if (!ok) return { ok: false, error: "Wallet approval didn't match this Fast DCA plan" };

  const key = fastDcaPayloadKey({
    owner: p.owner, sellToken: p.sellToken, buyToken: p.buyToken, chainId: p.chainId,
    amountPerRun: p.amount, totalCap: p.capAmount, maxRuns: p.maxRuns, expiresAt: p.expiresAt,
    slippageBps: p.slippageBps, freq: p.freq, nonce: p.proof.nonce,
  });
  const consumed = await (await getAuthStore()).consumePlan({
    id: nonceId(p.proof.nonce),
    owner: p.owner.toLowerCase(),
    payloadHash: payloadHash(key),
    useKey: "plan",
    now: Date.now(),
  });
  if (!consumed) return { ok: false, error: "Plan approval was already used or expired — sign again" };
  return { ok: true };
}
