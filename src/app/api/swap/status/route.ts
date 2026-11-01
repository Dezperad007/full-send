import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { privateConfig } from "@/config/private-config";

export const dynamic = "force-dynamic";

/** Proxy LI.FI /v1/status for cross-chain (bridge) tracking. */
export async function GET(req: Request) {
  const blocked = await guard(req, "swap-status", 60);
  if (blocked) return blocked;
  const sp = new URL(req.url).searchParams;
  const txHash = sp.get("txHash") ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return NextResponse.json({ error: "Invalid hash" }, { status: 400 });
  const params = new URLSearchParams({ txHash });
  for (const k of ["fromChain", "toChain", "bridge"]) {
    const v = sp.get(k);
    if (v && /^[\w-]{1,40}$/.test(v)) params.set(k, v);
  }
  try {
    const res = await fetch(`https://li.quest/v1/status?${params}`, {
      headers: privateConfig.lifiApiKey ? { "x-lifi-api-key": privateConfig.lifiApiKey } : {},
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    const b = (await res.json()) as { status?: string; substatus?: string; substatusMessage?: string; receiving?: { txHash?: string; chainId?: number }; lifiExplorerLink?: string };
    return NextResponse.json({
      status: b.status ?? "NOT_FOUND",
      substatus: b.substatus ?? null,
      message: b.substatusMessage ?? null,
      receivingTx: b.receiving?.txHash ?? null,
      receivingChainId: b.receiving?.chainId ?? null,
      explorer: b.lifiExplorerLink ?? null,
    });
  } catch {
    return NextResponse.json({ status: "UNKNOWN" }, { status: 502 });
  }
}
