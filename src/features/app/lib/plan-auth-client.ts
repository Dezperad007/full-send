"use client";

import {
  autoSendPlanMessage,
  autoSendPlanTypes,
  fastDcaPlanMessage,
  fastDcaPlanTypes,
  planAuthDomain,
} from "@/features/app/lib/plan-auth";
import { api } from "@/features/app/lib/schedule-api";

export async function fetchPlanNonce(address: string): Promise<{ nonce: `0x${string}`; expiresAt: number }> {
  return api(address, "/api/auth/plan-nonce", { method: "POST", body: "{}" });
}

export async function signAutoSendPlan(p: {
  address: string;
  chainId: number;
  recipients: string[];
  token: string;
  amounts: string[];
  totalCap: string;
  maxRuns: number;
  expiresAt: number;
  signTypedData: (args: {
    domain: ReturnType<typeof planAuthDomain>;
    types: typeof autoSendPlanTypes;
    primaryType: "AutoSendPlan";
    message: ReturnType<typeof autoSendPlanMessage>;
  }) => Promise<`0x${string}`>;
}): Promise<{ nonce: string; signature: string; recipients: string[]; amounts: string[] }> {
  const { nonce } = await fetchPlanNonce(p.address);
  const message = autoSendPlanMessage({
    owner: p.address,
    recipients: p.recipients,
    token: p.token,
    chainId: p.chainId,
    amounts: p.amounts,
    totalCap: p.totalCap,
    maxRuns: p.maxRuns,
    expiresAt: p.expiresAt,
    nonce,
  });
  const signature = await p.signTypedData({
    domain: planAuthDomain(p.chainId),
    types: autoSendPlanTypes,
    primaryType: "AutoSendPlan",
    message,
  });
  return { nonce, signature, recipients: p.recipients, amounts: p.amounts };
}

export async function signFastDcaPlan(p: {
  address: string;
  chainId: number;
  sellToken: string;
  buyToken: string;
  amount: string;
  capAmount: string;
  maxRuns: number;
  expiresAt: number;
  slippageBps: number;
  freq: string;
  signTypedData: (args: {
    domain: ReturnType<typeof planAuthDomain>;
    types: typeof fastDcaPlanTypes;
    primaryType: "FastDcaPlan";
    message: ReturnType<typeof fastDcaPlanMessage>;
  }) => Promise<`0x${string}`>;
}): Promise<{ nonce: string; signature: string }> {
  const { nonce } = await fetchPlanNonce(p.address);
  const message = fastDcaPlanMessage({
    owner: p.address,
    sellToken: p.sellToken,
    buyToken: p.buyToken,
    chainId: p.chainId,
    amountPerRun: p.amount,
    totalCap: p.capAmount,
    maxRuns: p.maxRuns,
    expiresAt: p.expiresAt,
    slippageBps: p.slippageBps,
    freq: p.freq,
    nonce,
  });
  const signature = await p.signTypedData({
    domain: planAuthDomain(p.chainId),
    types: fastDcaPlanTypes,
    primaryType: "FastDcaPlan",
    message,
  });
  return { nonce, signature };
}
