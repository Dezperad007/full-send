import "server-only";
import { isAddress } from "viem";
import { privateConfig } from "@/config/private-config";
import { checkQuote, LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { lifiHeaders } from "@/lib/server/lifi";
import { attributeData } from "@/lib/base-attribution";

export type DcaQuote = {
  to: `0x${string}`;
  data: `0x${string}`;
  value: bigint;
  approvalAddress: `0x${string}` | null;
  toAmount: bigint;
  toAmountMin: bigint;
};

type LifiQuote = {
  estimate?: { approvalAddress?: string; toAmount?: string; toAmountMin?: string };
  transactionRequest?: { to?: string; data?: string; value?: string; chainId?: number };
  message?: string;
};

/** Same-chain LI.FI quote used by the Fast DCA runner. Applies Base Builder Code on swap calldata. */
export async function quoteDcaSwap(p: {
  chainId: number;
  sellToken: string;
  buyToken: string;
  amount: string;
  owner: string;
  slippageBps: number;
}): Promise<DcaQuote> {
  if (!LIFI_DIAMOND[p.chainId]) throw new Error("Swaps aren't available on this chain");
  const params = new URLSearchParams({
    fromChain: String(p.chainId),
    toChain: String(p.chainId),
    fromToken: p.sellToken,
    toToken: p.buyToken,
    fromAmount: p.amount,
    fromAddress: p.owner,
    toAddress: p.owner,
    slippage: String(p.slippageBps / 10_000),
    integrator: privateConfig.lifiIntegrator,
    order: "CHEAPEST",
  });
  const fee = privateConfig.lifiFee;
  if (fee > 0 && fee <= 0.01) params.set("fee", String(fee));
  const res = await fetch(`https://li.quest/v1/quote?${params}`, {
    headers: lifiHeaders(),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const q = (await res.json()) as LifiQuote;
  if (!res.ok || !q.transactionRequest?.to || !q.transactionRequest.data) {
    throw new Error((q.message || "No swap route").slice(0, 160));
  }
  const check = checkQuote({
    fromChainId: p.chainId,
    fromToken: p.sellToken,
    fromAmount: BigInt(p.amount),
    receiver: p.owner,
    tx: { to: q.transactionRequest.to, data: q.transactionRequest.data, value: q.transactionRequest.value ?? "0", chainId: q.transactionRequest.chainId },
    approvalAddress: q.estimate?.approvalAddress ?? null,
  });
  if (!check.ok) throw new Error(check.reason);
  const data = attributeData(p.chainId, q.transactionRequest.data as `0x${string}`);
  return {
    to: q.transactionRequest.to as `0x${string}`,
    data,
    value: BigInt(q.transactionRequest.value ?? "0"),
    approvalAddress: q.estimate?.approvalAddress && isAddress(q.estimate.approvalAddress) ? (q.estimate.approvalAddress as `0x${string}`) : null,
    toAmount: BigInt(q.estimate?.toAmount ?? "0"),
    toAmountMin: BigInt(q.estimate?.toAmountMin ?? "0"),
  };
}
