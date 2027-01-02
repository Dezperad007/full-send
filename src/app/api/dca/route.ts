import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { privateConfig, features } from "@/config/private-config";
import { chainById } from "@/features/app/lib/chains";
import { dcaCreateSchema } from "@/features/app/lib/dca-schema";
import { firstDcaRunAt, MAX_DCA_PLANS_PER_OWNER, MAX_DCA_SECONDS, minOutFromSlippage } from "@/features/app/lib/dca";
import { quoteDcaSwap } from "@/lib/server/dca-quote";
import { guard } from "@/lib/server/guard";
import { getDcaStore, publicDcaPlan } from "@/lib/server/dca-store";
import { sessionAddress } from "@/lib/server/session";
import { livePrivyWallet, privyFastConfigured, resolveFastDcaSpend } from "@/lib/server/privy-wallet";
import { verifyFastDcaPlan } from "@/lib/server/plan-auth";

export const dynamic = "force-dynamic";

async function auth(req: Request) {
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return { ok: false, error: NextResponse.json({ error: "Sign in with your wallet to manage DCA plans" }, { status: 401 }) } as const;
  const store = await getDcaStore();
  if (!store) return { ok: false, error: NextResponse.json({ error: "DCA isn't configured on this deployment" }, { status: 503 }) } as const;
  return { ok: true, owner, store } as const;
}

export async function GET(req: Request) {
  const blocked = await guard(req, "dca", 60);
  if (blocked) return blocked;
  const a = await auth(req);
  if (!a.ok) return a.error;
  const rows = await a.store.list(a.owner);
  const plans = await Promise.all(rows.filter((r) => r.status !== "revoked").map(async (r) => ({
    ...publicDcaPlan(r),
    history: await a.store.listRuns(r.id, 20),
  })));
  return NextResponse.json({ plans, fast: features.dcaFast && privyFastConfigured() }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const blocked = await guard(req, "dca-create", 10);
  if (blocked) return blocked;
  const a = await auth(req);
  if (!a.ok) return a.error;
  const p = dcaCreateSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid DCA plan" }, { status: 400 });
  const s = p.data;
  if (!chainById(s.chainId)) return NextResponse.json({ error: "Unsupported chain" }, { status: 400 });
  const now = Date.now();
  if (s.expiresAt <= now || s.expiresAt > now + MAX_DCA_SECONDS * 1000) return NextResponse.json({ error: "Expiry must be within a year" }, { status: 400 });
  if (s.engine === "privy" && !privyFastConfigured()) {
    return NextResponse.json({ error: "Fast DCA is not configured on this deployment. CoW TWAP still works." }, { status: 503 });
  }
  if (s.engine === "privy") {
    if (!s.planAuth) return NextResponse.json({ error: "Approve this Fast DCA plan in your wallet first" }, { status: 400 });
    const spend = await resolveFastDcaSpend(livePrivyWallet(), a.owner);
    if (!spend) return NextResponse.json({ error: "Fast DCA needs a Full Send wallet. Sign in again so Full Send can create it." }, { status: 400 });
    const signed = await verifyFastDcaPlan({
      owner: a.owner, chainId: s.chainId, sellToken: s.sellToken, buyToken: s.buyToken,
      amount: s.amount, capAmount: s.capAmount, maxRuns: s.maxRuns, expiresAt: s.expiresAt,
      slippageBps: s.slippageBps, freq: s.freq, proof: s.planAuth,
    });
    if (!signed.ok) return NextResponse.json({ error: signed.error }, { status: 401 });
  }
  if (s.engine === "cow" && !s.cow) return NextResponse.json({ error: "CoW TWAP setup details are required" }, { status: 400 });

  if (s.engine === "cow" && s.freq === "1m") return NextResponse.json({ error: "1-minute plans use Fast DCA, not CoW TWAP" }, { status: 400 });
  if (s.engine === "cow" && s.maxRuns < 2) return NextResponse.json({ error: "CoW TWAP needs at least 2 buys" }, { status: 400 });

  const existing = await a.store.list(a.owner);
  if (existing.filter((r) => r.status === "active" || r.status === "paused").length >= MAX_DCA_PLANS_PER_OWNER) {
    return NextResponse.json({ error: `Limit ${MAX_DCA_PLANS_PER_OWNER} DCA plans` }, { status: 400 });
  }

  const cap = BigInt(s.capAmount);
  const slice = BigInt(s.amount);
  if (cap < slice * BigInt(s.maxRuns) && s.engine === "privy") {
    // Cap may equal total planned spend; allow cap >= one slice.
    if (cap < slice) return NextResponse.json({ error: "Spend cap must cover at least one buy" }, { status: 400 });
  }

  let minBuyAmount = s.minBuyAmount;
  if (s.engine === "privy") {
    const spend = await resolveFastDcaSpend(livePrivyWallet(), a.owner);
    if (!spend) return NextResponse.json({ error: "Fast DCA needs a Full Send wallet. Sign in again so Full Send can create it." }, { status: 400 });
    try {
      const q = await quoteDcaSwap({
        chainId: s.chainId, sellToken: s.sellToken, buyToken: s.buyToken,
        amount: s.amount, owner: spend.address, slippageBps: s.slippageBps,
      });
      const floor = minOutFromSlippage(q.toAmount, s.slippageBps);
      if (floor <= 0n) return NextResponse.json({ error: "Couldn't set a minimum output for this plan" }, { status: 400 });
      minBuyAmount = floor.toString();
    } catch {
      return NextResponse.json({ error: "Couldn't quote this Fast DCA plan — try again" }, { status: 400 });
    }
  }

  const id = randomUUID();
  await a.store.insert({
    id,
    owner: a.owner,
    engine: s.engine,
    label: s.label,
    chainId: s.chainId,
    sellToken: s.sellToken.toLowerCase(),
    sellSymbol: s.sellSymbol,
    sellDecimals: s.sellDecimals,
    buyToken: s.buyToken.toLowerCase(),
    buySymbol: s.buySymbol,
    buyDecimals: s.buyDecimals,
    amount: s.amount,
    freq: s.freq,
    maxRuns: s.maxRuns,
    runs: 0,
    spent: "0",
    capAmount: s.capAmount,
    slippageBps: s.slippageBps,
    minBuyAmount,
    status: "active",
    expiresAt: s.expiresAt,
    nextRunAt: s.engine === "privy" ? firstDcaRunAt(s.freq, now) : now,
    lastTx: s.cow?.setupTx ?? null,
    lastError: null,
    delegated: s.engine === "privy",
    cowSalt: s.cow?.salt ?? null,
    cowShed: s.cow?.shed.toLowerCase() ?? null,
    cowOrderHash: s.cow?.orderHash ?? null,
    cowSetupTx: s.cow?.setupTx ?? null,
  });
  const row = await a.store.get(id);
  return NextResponse.json({ plan: row }, { status: 201, headers: { "cache-control": "no-store" } });
}
