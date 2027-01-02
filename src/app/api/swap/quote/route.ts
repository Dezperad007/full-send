import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { friendlyRouteError } from "@/lib/server/route-errors";
import { z } from "@/lib/zod";
import { isAddress } from "viem";
import { privateConfig } from "@/config/private-config";
import { chainById } from "@/features/app/lib/chains";
import { checkQuote, LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { getAddressEncoder } from "@solana/kit";
import { isSolAddress, LIFI_SOLANA_CHAIN_ID } from "@/features/app/lib/solana";
import { lifiHeaders, upstreamRateLimit } from "@/lib/server/lifi";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  fromChainId: z.number().refine((n) => Boolean(chainById(n))),
  toChainId: z.number().refine((n) => Boolean(chainById(n)) || n === LIFI_SOLANA_CHAIN_ID),
  fromToken: z.string().refine(isAddress),
  /** EVM token address, or a Solana mint when toChainId is Solana. */
  toToken: z.string().refine((s) => isAddress(s) || isSolAddress(s)),
  fromAmount: z.string().regex(/^[1-9]\d{0,77}$/),
  fromAddress: z.string().refine(isAddress),
  /** Recipient on destination chain (cross-chain send). Defaults to sender. */
  toAddress: z.string().refine((s) => isAddress(s) || isSolAddress(s)).optional(),
  slippage: z.number().min(0.001).max(0.05).default(0.005),
}).refine((b) => {
  // Solana destination ⇔ Solana recipient + mint; EVM destination ⇔ EVM recipient + token
  const sol = b.toChainId === LIFI_SOLANA_CHAIN_ID;
  return sol ? !!b.toAddress && isSolAddress(b.toAddress) && isSolAddress(b.toToken) : isAddress(b.toToken) && (!b.toAddress || isAddress(b.toAddress));
});

type LifiQuote = {
  tool?: string;
  toolDetails?: { name?: string; logoURI?: string };
  action?: { toToken?: { symbol?: string; decimals?: number } };
  estimate?: {
    approvalAddress?: string;
    toAmount?: string;
    toAmountMin?: string;
    fromAmountUSD?: string;
    toAmountUSD?: string;
    executionDuration?: number;
    gasCosts?: { amountUSD?: string }[];
    feeCosts?: { amountUSD?: string; included?: boolean }[];
  };
  transactionRequest?: { to?: string; data?: string; value?: string; chainId?: number };
  message?: string;
};

export type SwapQuote = {
  tool: string;
  approvalAddress: `0x${string}` | null;
  tx: { to: `0x${string}`; data: `0x${string}`; value: string };
  toAmount: string;
  toAmountMin: string;
  toDecimals: number;
  toSymbol: string;
  fromAmountUsd: number;
  toAmountUsd: number;
  gasUsd: number;
  durationSec: number;
  crossChain: boolean;
  bridge: string | null;
  feeUsd: number;
  /** App fee (fee switch) as a percent, 0 when off. Already inside feeUsd. */
  appFeePct?: number;
  /** Extra native value beyond the input (bridge messaging fee), base units. */
  extraNativeValue: string;
  /** ms epoch after which the client must re-quote. */
  expiresAt: number;
};

export const QUOTE_TTL_MS = 60_000;

/** Re-quote without a bridge whose calldata can't prove the receiver (only for that reason, and only with a known tool key). */
function retryWithoutBridge(reason: string, tool: string | undefined): boolean {
  return !!tool && /^[a-z0-9]+$/i.test(tool) && /expected receiver/i.test(reason);
}

export async function POST(req: Request) {
  const blocked = await guard(req, "quote", 60);
  if (blocked) return blocked;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid quote request" }, { status: 400 });
  const b = parsed.data;
  // Chains LI.FI doesn't serve (Blast, Zora): answer plainly instead of relaying a raw schema error.
  for (const id of [b.fromChainId, b.toChainId]) {
    if (id !== LIFI_SOLANA_CHAIN_ID && !LIFI_DIAMOND[id]) {
      return NextResponse.json({ error: `Swaps and bridges aren't available on ${chainById(id)?.name ?? "this chain"} yet` }, { status: 422 });
    }
  }

  const params = new URLSearchParams({
    fromChain: String(b.fromChainId),
    toChain: String(b.toChainId),
    fromToken: b.fromToken,
    toToken: b.toToken,
    fromAmount: b.fromAmount,
    fromAddress: b.fromAddress,
    toAddress: b.toAddress ?? b.fromAddress,
    slippage: String(b.slippage),
    integrator: privateConfig.lifiIntegrator,
    order: "CHEAPEST",
  });
  const fee = privateConfig.lifiFee;
  if (fee > 0 && fee <= 0.01) params.set("fee", String(fee));

  try {
    const receiver = b.toAddress ?? b.fromAddress;
    const solanaReceiverHex = b.toChainId === LIFI_SOLANA_CHAIN_ID && b.toAddress
      ? Buffer.from(getAddressEncoder().encode(b.toAddress as never)).toString("hex")
      : undefined;
    let q: LifiQuote = {};
    let e: NonNullable<LifiQuote["estimate"]> = {};
    let check: ReturnType<typeof checkQuote> = { ok: false, reason: "No route found" };
    // Some bridges (e.g. Relay's depository) bind the receiver off-chain, so the calldata can't prove who gets paid.
    // The guard blocks those; instead of failing the user, re-quote once without that bridge.
    const denied: string[] = [];
    let rl: Record<string, string> = {};
    for (let attempt = 0; attempt < 2; attempt++) {
      if (denied.length) params.set("denyBridges", denied.join(","));
      const res = await fetch(`https://li.quest/v1/quote?${params}`, {
        headers: lifiHeaders(),
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
      rl = upstreamRateLimit(res.headers);
      q = (await res.json()) as LifiQuote;
      if (!res.ok || !q.transactionRequest?.to || !q.transactionRequest.data) {
        return NextResponse.json(
          { error: friendlyRouteError(q.message, res.status) },
          { status: 422, headers: rl },
        );
      }
      e = q.estimate ?? {};
      check = checkQuote({
        fromChainId: b.fromChainId,
        fromToken: b.fromToken,
        fromAmount: BigInt(b.fromAmount),
        receiver,
        tx: { to: q.transactionRequest.to, data: q.transactionRequest.data, value: q.transactionRequest.value ?? "0", chainId: q.transactionRequest.chainId },
        approvalAddress: e.approvalAddress ?? null,
        solanaReceiverHex,
      });
      if (check.ok || !retryWithoutBridge(check.reason, q.tool) || denied.includes(q.tool!)) break;
      denied.push(q.tool!);
    }
    if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 422, headers: rl });
    const out: SwapQuote = {
      tool: q.toolDetails?.name ?? q.tool ?? "LI.FI",
      approvalAddress:
        e.approvalAddress && isAddress(e.approvalAddress) ? (e.approvalAddress as `0x${string}`) : null,
      tx: {
        to: q.transactionRequest!.to as `0x${string}`,
        data: q.transactionRequest!.data as `0x${string}`,
        value: BigInt(q.transactionRequest!.value ?? "0").toString(),
      },
      toAmount: e.toAmount ?? "0",
      toAmountMin: e.toAmountMin ?? "0",
      toDecimals: q.action?.toToken?.decimals ?? 18,
      toSymbol: q.action?.toToken?.symbol ?? "",
      fromAmountUsd: Number(e.fromAmountUSD ?? 0),
      toAmountUsd: Number(e.toAmountUSD ?? 0),
      gasUsd: (e.gasCosts ?? []).reduce((s, g) => s + Number(g.amountUSD ?? 0), 0),
      durationSec: e.executionDuration ?? 0,
      crossChain: b.fromChainId !== b.toChainId,
      bridge: b.fromChainId !== b.toChainId ? (q.tool ?? null) : null,
      feeUsd: (e.feeCosts ?? []).reduce((s, f) => s + Number(f.amountUSD ?? 0), 0),
      extraNativeValue: check.extraNativeValue.toString(),
      appFeePct: fee > 0 && fee <= 0.01 ? fee * 100 : 0,
      expiresAt: Date.now() + QUOTE_TTL_MS,
    };
    return NextResponse.json(out, { headers: rl });
  } catch {
    return NextResponse.json({ error: "Quote service unreachable" }, { status: 502 });
  }
}

