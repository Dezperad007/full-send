import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { isAddress } from "viem";
import { guard } from "@/lib/server/guard";
import { isCowChain } from "@/features/app/lib/dca";

export const dynamic = "force-dynamic";

const body = z.object({
  chainId: z.number().int().positive(),
  owner: z.string().refine((s) => isAddress(s)),
});

const COW_INDEX = "https://programmatic-orders.cow.fi/graphql";

/** Read-only CoW programmatic-order index for fill progress. No secrets. */
export async function POST(req: Request) {
  const blocked = await guard(req, "dca-cow", 30);
  if (blocked) return blocked;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (!isCowChain(p.data.chainId)) return NextResponse.json({ orders: [] });
  // Current CoW programmatic-order index: programmaticOrders on programmatic-orders.cow.fi.
  const query = `query($owner: String!, $chain: Int!) {
    programmaticOrders(where: { resolvedOwner: $owner, chainId: $chain, orderType: TWAP }, limit: 25) {
      items {
        eventId owner resolvedOwner chainId status orderType partOrdersCount hash decodedParams
      }
    }
  }`;
  try {
    const r = await fetch(COW_INDEX, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ query, variables: { owner: p.data.owner.toLowerCase(), chain: p.data.chainId } }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => ({}))) as {
      data?: { programmaticOrders?: { items?: unknown[] } };
      errors?: { message?: string }[];
    };
    if (!r.ok || j.errors) {
      console.error("[dca/cow] index lookup failed", { status: r.status, errors: j.errors?.map((e) => e.message).slice(0, 3) });
      return NextResponse.json({ orders: [], indexed: false });
    }
    const items = j.data?.programmaticOrders?.items ?? [];
    const orders = items.map((raw) => {
      const o = raw as { eventId?: string; owner?: string; resolvedOwner?: string; status?: string; partOrdersCount?: number; decodedParams?: { n?: string | number } | null };
      const total = Number(o.decodedParams?.n ?? 0);
      return {
        id: o.eventId ?? "",
        owner: o.owner ?? "",
        resolvedOwner: o.resolvedOwner ?? "",
        status: o.status ?? "",
        executedParts: o.partOrdersCount ?? 0,
        totalParts: Number.isFinite(total) ? total : 0,
      };
    });
    return NextResponse.json({ orders, indexed: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[dca/cow] index lookup error", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ orders: [], indexed: false });
  }
}
