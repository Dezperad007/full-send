import { NextResponse } from "next/server";
import { z } from "zod";
import { isAddress } from "viem";
import { getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import { guard } from "@/lib/server/guard";
import { friendlyRouteError } from "@/lib/server/route-errors";
import { privateConfig } from "@/config/private-config";
import { chainById } from "@/features/app/lib/chains";
import { checkSolQuote, isSolAddress, LIFI_SOL_TOKEN, LIFI_SOLANA_CHAIN_ID, type SolBridgeQuote } from "@/features/app/lib/solana";

export const dynamic = "force-dynamic";

const body = z.object({
  fromAddress: z.string().refine(isSolAddress),
  fromToken: z.string().refine((s) => s === LIFI_SOL_TOKEN || isSolAddress(s)),
  fromAmount: z.string().regex(/^[1-9]\d{0,30}$/),
  toChainId: z.number().refine((n) => Boolean(chainById(n)) || n === LIFI_SOLANA_CHAIN_ID),
  toToken: z.string(),
  toAddress: z.string(),
  slippage: z.number().min(0.001).max(0.05).default(0.005),
}).refine((b) =>
  // Solana → Solana (e.g. tokenized stocks): mint + Solana recipient that must be the sender. Solana → EVM: EVM token + address.
  b.toChainId === LIFI_SOLANA_CHAIN_ID ? isSolAddress(b.toToken) && b.toAddress === b.fromAddress : isAddress(b.toToken) && isAddress(b.toAddress));

/** Solana → EVM (or Solana → Solana) quote via LI.FI. Returns an UNSIGNED tx; the user's Solana wallet signs after review. */
export async function POST(req: Request) {
  const blocked = await guard(req, "sol-quote", 20);
  if (blocked) return blocked;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const b = p.data;
  const qs = new URLSearchParams({
    fromChain: String(LIFI_SOLANA_CHAIN_ID), toChain: String(b.toChainId), fromToken: b.fromToken, toToken: b.toToken,
    fromAmount: b.fromAmount, fromAddress: b.fromAddress, toAddress: b.toAddress, slippage: String(b.slippage), integrator: privateConfig.lifiIntegrator,
  });
  const headers: Record<string, string> = {};
  if (privateConfig.lifiApiKey) headers["x-lifi-api-key"] = privateConfig.lifiApiKey;
  try {
    const r = await fetch(`https://li.quest/v1/quote?${qs}`, { headers, signal: AbortSignal.timeout(15_000) });
    const q = (await r.json()) as {
      message?: string; tool?: string; toolDetails?: { name?: string };
      action?: { fromAmount?: string; fromToken?: { address?: string }; toChainId?: number; toToken?: { address?: string; symbol?: string; decimals?: number }; toAddress?: string };
      estimate?: { toAmount?: string; toAmountMin?: string; fromAmountUSD?: string; toAmountUSD?: string; executionDuration?: number; gasCosts?: { amountUSD?: string }[] };
      transactionRequest?: { data?: string };
    };
    if (!r.ok || !q.transactionRequest?.data) return NextResponse.json({ error: friendlyRouteError(q.message, r.status) }, { status: 422 });
    let signers: string[];
    try {
      const bytes = Uint8Array.from(Buffer.from(q.transactionRequest.data, "base64"));
      const tx = getTransactionDecoder().decode(bytes);
      const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
      signers = msg.staticAccounts.slice(0, msg.header.numSignerAccounts).map(String);
    } catch {
      return NextResponse.json({ error: "Route returned an unreadable transaction" }, { status: 422 });
    }
    const bad = checkSolQuote({ ...b, toChainId: b.toChainId }, q, { signers });
    if (bad) return NextResponse.json({ error: `Route rejected: ${bad}` }, { status: 422 });
    const out: SolBridgeQuote = {
      tx: q.transactionRequest.data,
      tool: q.toolDetails?.name ?? q.tool ?? "LI.FI",
      toAmount: q.estimate?.toAmount ?? "0",
      toAmountMin: q.estimate?.toAmountMin ?? "0",
      toSymbol: q.action?.toToken?.symbol ?? "",
      toDecimals: q.action?.toToken?.decimals ?? 18,
      fromAmountUsd: Number(q.estimate?.fromAmountUSD ?? 0),
      toAmountUsd: Number(q.estimate?.toAmountUSD ?? 0),
      gasUsd: (q.estimate?.gasCosts ?? []).reduce((s, g) => s + Number(g.amountUSD ?? 0), 0),
      durationSec: q.estimate?.executionDuration ?? 0,
      expiresAt: Date.now() + 45_000, // Solana blockhash lifetime ≈ 60–90 s
    };
    return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Quote service unavailable" }, { status: 502 });
  }
}
