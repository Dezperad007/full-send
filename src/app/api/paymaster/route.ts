import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { buildUpstream, paymasterRpc as rpc } from "@/lib/server/paymaster";
import { clientIp, rateLimited } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

const err = (id: unknown, code: number, message: string, status = 200) => NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });

/** ERC-7677 paymaster proxy — see lib/server/paymaster.ts for the policy. */
export async function POST(req: Request) {
  if (!privateConfig.paymasterUrl) return err(null, -32000, "Paymaster not configured", 503);
  if (await rateLimited(`paymaster:${clientIp(req)}`, 30)) return err(null, -32005, "Rate limited", 429);
  const raw = await req.text();
  if (raw.length > 32_000) return err(null, -32600, "Request too large", 413);
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return err(null, -32700, "Parse error", 400); }
  const p = rpc.safeParse(parsed);
  if (!p.success) return err((parsed as { id?: unknown })?.id, -32600, "Invalid request", 400);
  const chains = privateConfig.paymasterChainIds;
  const up = buildUpstream(p.data, privateConfig.paymasterProvider, chains);
  if (!up.ok) return err(p.data.id, up.code, up.message);
  try {
    const r = await fetch(privateConfig.paymasterUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(up.body), signal: AbortSignal.timeout(15_000) });
    const text = await r.text();
    return new NextResponse(text, { status: r.ok ? 200 : 502, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return err(p.data.id, -32603, "Paymaster upstream unavailable", 502);
  }
}
