import { NextResponse } from "next/server";
import { z } from "zod";
import { isAddress } from "viem";
import { guard } from "@/lib/server/guard";
import { isCowChain } from "@/features/app/lib/dca";

export const dynamic = "force-dynamic";

const body = z.object({
  chainId: z.number().int().positive(),
  owner: z.string().refine((s) => isAddress(s)),
});

/** Read-only CoW programmatic-order index for fill progress. No secrets. */
export async function POST(req: Request) {
  const blocked = await guard(req, "dca-cow", 30);
  if (blocked) return blocked;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (!isCowChain(p.data.chainId)) return NextResponse.json({ orders: [] });
  const query = `query($owner: String!, $chain: Int!) {
    twapOrders(where: { resolvedOwner: $owner, chainId: $chain }, limit: 25) {
      id owner resolvedOwner status executedParts totalParts
    }
  }`;
  try {
    const r = await fetch("https://programmatic-orders.cow.fi/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ query, variables: { owner: p.data.owner.toLowerCase(), chain: p.data.chainId } }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => ({}))) as { data?: { twapOrders?: unknown }; errors?: unknown };
    if (!r.ok || j.errors) return NextResponse.json({ orders: [], indexed: false });
    return NextResponse.json({ orders: j.data?.twapOrders ?? [], indexed: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ orders: [], indexed: false });
  }
}
