/**
 * Builds reviewed, per-chain call bundles for sends (direct + cross-chain)
 * and swaps (same-chain + cross-chain) using LI.FI quotes.
 * Approvals are EXACT-amount and live inside the same bundle as the swap,
 * so smart wallets sign once per source chain.
 */
import { CHAINS, NATIVE_TOKEN, chainById, type ChainKey } from "@/features/app/lib/chains";
import { buildTransferBatches, encodeApprove, type ChainBatch, type PreparedCall } from "@/features/app/lib/calls";
import { fromBaseUnits, toBaseUnits, uid } from "@/features/app/lib/format";
import type { Address, TargetToken, TokenAsset, TransferLine } from "@/features/app/lib/types";
import type { SwapQuote } from "@/app/api/swap/quote/route";
import { checkQuote } from "@/features/app/lib/quote-guard";
import { maxUint256 } from "viem";
import { PERMIT2, PERMIT2_PROXY, permit2Supported, permitDeadline } from "@/features/app/lib/permit2";

/** EOA-only Permit2 routing. `allowance` reads token.allowance(owner, PERMIT2). */
export type Permit2Options = { allowance: (chainId: number, token: Address) => Promise<bigint>; approveOnce: boolean };

/** App fees are charged via the LI.FI integrator fee (server env LIFI_FEE) and appear in route fee costs. */
export const SWAP_FEE_BPS = 0;

export type RouteInfo = {
  id: string;
  label: string;
  fromChain: ChainKey;
  toChain: ChainKey;
  tool: string;
  fromUsd: number;
  toUsd: number;
  toAmount: string;
  toAmountMin: string;
  toSymbol: string;
  /** Target token logo + address (for the review screen's logo fallback chain). */
  toLogo?: string | null;
  toAddress?: string;
  gasUsd: number;
  feeUsd: number;
  appFeeUsd: number;
  /** Fee-switch percent included in feeUsd (0 = off). */
  appFeePct?: number;
  etaSec: number;
  crossChain: boolean;
};

export type Plan = {
  batches: ChainBatch[];
  routes: RouteInfo[];
  errors: Record<string, string>;
  /** Earliest quote expiry (ms epoch). Review must re-quote after this. */
  expiresAt: number | null;
};

export async function fetchQuote(body: {
  fromChainId: number;
  toChainId: number;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  fromAddress: Address;
  toAddress?: Address;
  slippage?: number;
}): Promise<SwapQuote> {
  const r = await fetch("/api/swap/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as SwapQuote & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "No route");
  return j;
}

export type TargetCache = (chainId: number, symbol: string) => Promise<TargetToken | null>;

export function createTargetResolver(pinned?: (TargetToken & { chainId: number }) | null): TargetCache {
  const cache = new Map<number, Promise<TargetToken[]>>();
  return async (chainId, symbol) => {
    const s = symbol.toUpperCase();
    if (pinned && pinned.chainId === chainId && pinned.symbol.toUpperCase() === s) return pinned;
    if (!cache.has(chainId)) {
      cache.set(
        chainId,
        fetch(`/api/tokens?chainId=${chainId}`)
          .then((r) => r.json())
          .then((j: { tokens?: TargetToken[] }) => j.tokens ?? [])
          .catch(() => []),
      );
    }
    const list = await cache.get(chainId)!;
    const hit = list.find((t) => t.symbol.toUpperCase() === s);
    if (hit) return hit;
    // Not in the popular list: look it up in the full token list for that chain (exact symbol, priced, most valuable).
    const key = chainById(chainId)?.key;
    if (!key) return null;
    const r = await fetch(`/api/tokens/search?chain=${key}&q=${encodeURIComponent(symbol)}`).then((x) => x.json()).catch(() => ({})) as { tokens?: (TargetToken & { priceUSD: number | null })[] };
    const exact = (r.tokens ?? []).filter((t) => t.symbol.toUpperCase() === s && (t.priceUSD ?? 0) > 0);
    return exact.sort((a, b) => (b.priceUSD ?? 0) - (a.priceUSD ?? 0))[0] ?? null;
  };
}

export async function listTargets(chainId: number): Promise<TargetToken[]> {
  const r = await fetch(`/api/tokens?chainId=${chainId}`);
  const j = (await r.json().catch(() => ({}))) as { tokens?: TargetToken[] };
  return j.tokens ?? [];
}

/** Quote-based leg: [approve] + swap/bridge (+ fee) calls. */
async function quoteLeg(opts: {
  asset: TokenAsset;
  amount: bigint;
  account: Address;
  toChain: ChainKey;
  toToken: TargetToken;
  toAddress?: Address;
  label: string;
  applyFee: boolean;
  slippage?: number;
  permit2?: Permit2Options;
}): Promise<{ calls: PreparedCall[]; route: RouteInfo; expiresAt: number }> {
  const { asset, account, toChain, toToken } = opts;
  const fee = 0n;
  const swapAmount = opts.amount - fee;
  const fromToken = (asset.contractAddress ?? NATIVE_TOKEN) as Address;
  const q = await fetchQuote({
    fromChainId: asset.chainId,
    toChainId: CHAINS[toChain].id,
    fromToken,
    toToken: toToken.address,
    fromAmount: swapAmount.toString(),
    fromAddress: account,
    toAddress: opts.toAddress,
    slippage: opts.slippage,
  });
  // Defense in depth: re-verify on the client what the server already checked.
  const check = checkQuote({
    fromChainId: asset.chainId,
    fromToken,
    fromAmount: swapAmount,
    receiver: opts.toAddress ?? account,
    tx: q.tx,
    approvalAddress: q.approvalAddress,
  });
  if (!check.ok) throw new Error(check.reason);
  const usdPer = asset.priceUsd;
  const humanAmt = Number(fromBaseUnits(opts.amount, asset.decimals));
  const calls: PreparedCall[] = [];
  const legId = uid();
  const expiresAt = q.expiresAt ?? Date.now() + 60_000;
  const p2 = opts.permit2;
  if (p2 && !asset.isNative && q.approvalAddress && permit2Supported(asset.chainId)) {
    const token = asset.contractAddress as Address;
    let have = 0n;
    try { have = await p2.allowance(asset.chainId, token); } catch { have = 0n; }
    if (have < swapAmount) {
      calls.push({
        id: `${legId}-approve`,
        to: token,
        data: encodeApprove(PERMIT2[asset.chainId], p2.approveOnce ? maxUint256 : swapAmount),
        label: p2.approveOnce
          ? `Approve Permit2 once for ${asset.symbol} (each swap still needs your exact-amount signature)`
          : `Approve Permit2 for exactly ${fromBaseUnits(swapAmount, asset.decimals)} ${asset.symbol}`,
        valueUsd: 0,
        kind: "approve",
      });
    }
    calls.push({
      id: `${legId}-swap`,
      to: PERMIT2_PROXY[asset.chainId],
      value: BigInt(q.tx.value),
      label: `${opts.label} · Permit2 signature for exactly ${fromBaseUnits(swapAmount, asset.decimals)} ${asset.symbol}`,
      valueUsd: humanAmt * usdPer,
      kind: q.crossChain ? "bridge" : "swap",
      recipient: opts.toAddress,
      extraNative: check.extraNativeValue > 0n ? check.extraNativeValue : undefined,
      bridge: q.crossChain ? { fromChainId: asset.chainId, toChainId: CHAINS[toChain].id, bridge: q.bridge } : undefined,
      permit2: { chainId: asset.chainId, token, amount: swapAmount, deadline: permitDeadline(Date.now(), expiresAt), diamondCalldata: q.tx.data as `0x${string}` },
    });
  } else {
  if (!asset.isNative && q.approvalAddress) {
    calls.push({
      id: `${legId}-approve`,
      to: asset.contractAddress as Address,
      data: encodeApprove(q.approvalAddress, swapAmount),
      label: `Approve exactly ${fromBaseUnits(swapAmount, asset.decimals)} ${asset.symbol}`,
      valueUsd: 0,
      kind: "approve",
    });
  }
  calls.push({
    id: `${legId}-swap`,
    to: q.tx.to,
    data: q.tx.data,
    value: BigInt(q.tx.value),
    label: opts.label,
    valueUsd: humanAmt * usdPer,
    kind: q.crossChain ? "bridge" : "swap",
    recipient: opts.toAddress,
    extraNative: check.extraNativeValue > 0n ? check.extraNativeValue : undefined,
    bridge: q.crossChain ? { fromChainId: asset.chainId, toChainId: CHAINS[toChain].id, bridge: q.bridge } : undefined,
  });
  }
  return {
    calls,
    expiresAt,
    route: {
      id: legId,
      label: opts.label,
      fromChain: asset.chain,
      toChain,
      tool: q.tool,
      fromUsd: q.fromAmountUsd || humanAmt * usdPer,
      toUsd: q.toAmountUsd,
      toAmount: fromBaseUnits(q.toAmount, q.toDecimals),
      toAmountMin: fromBaseUnits(q.toAmountMin, q.toDecimals),
      toSymbol: q.toSymbol || toToken.symbol,
      toLogo: toToken.logoURI ?? null,
      toAddress: toToken.address,
      gasUsd: q.gasUsd,
      feeUsd: q.feeUsd,
      appFeeUsd: Number(fromBaseUnits(fee, asset.decimals)) * usdPer,
      appFeePct: q.appFeePct ?? 0,
      etaSec: q.durationSec,
      crossChain: q.crossChain,
    },
  };
}

function group(calls: { chain: ChainKey; call: PreparedCall }[]): ChainBatch[] {
  const m = new Map<ChainKey, PreparedCall[]>();
  for (const { chain, call } of calls) m.set(chain, [...(m.get(chain) ?? []), call]);
  return [...m.entries()].map(([chain, cs]) => ({ chain, chainId: CHAINS[chain].id, calls: cs }));
}

/** Sends: direct transfers where possible, LI.FI bridge legs for cross-chain recipients. */
export async function planSend(lines: TransferLine[], account: Address, resolveTarget: TargetCache): Promise<Plan> {
  const direct = lines.filter((l) => !l.toChain || (l.toChain === l.asset.chain && !l.toToken));
  const cross = lines.filter((l) => !direct.includes(l));
  const errors: Record<string, string> = {};
  const all: { chain: ChainKey; call: PreparedCall }[] = [];
  const routes: RouteInfo[] = [];
  const expiries: number[] = [];

  // Combined spend per asset across direct AND cross-chain lines must fit the balance.
  const spend = new Map<string, bigint>();
  for (const l of lines) {
    const amt = toBaseUnits(l.amount, l.asset.decimals);
    if (amt) spend.set(l.asset.id, (spend.get(l.asset.id) ?? 0n) + amt);
  }
  for (const l of lines) {
    if ((spend.get(l.asset.id) ?? 0n) > BigInt(l.asset.rawBalance)) errors[l.id] = `Total ${l.asset.symbol} exceeds your balance`;
  }
  if (Object.keys(errors).length) return { batches: [], routes: [], errors, expiresAt: null };

  const d = buildTransferBatches(direct);
  if (!d.ok) Object.assign(errors, d.errors);
  else d.batches.forEach((b) => b.calls.forEach((call) => all.push({ chain: b.chain, call })));

  await Promise.all(
    cross.map(async (l) => {
      const amt = toBaseUnits(l.amount, l.asset.decimals);
      if (!amt) return void (errors[l.id] = "Enter an amount");
      if (amt > BigInt(l.asset.rawBalance)) return void (errors[l.id] = `Exceeds ${l.asset.symbol} balance`);
      const toChain = l.toChain ?? l.asset.chain;
      const target =
        l.toToken ??
        (await resolveTarget(CHAINS[toChain].id, l.asset.isNative ? CHAINS[toChain].native.symbol : l.asset.symbol)) ??
        (await resolveTarget(CHAINS[toChain].id, "USDC"));
      if (!target) return void (errors[l.id] = `${l.asset.symbol} not available on ${CHAINS[toChain].name}`);
      try {
        const leg = await quoteLeg({
          asset: l.asset,
          amount: amt,
          account,
          toChain,
          toToken: target,
          toAddress: l.recipient.address,
          applyFee: false,
          label: `${l.amount} ${l.asset.symbol} → ${l.recipient.label} on ${CHAINS[toChain].name} (${target.symbol})`,
        });
        leg.calls.forEach((call) => all.push({ chain: l.asset.chain, call }));
        routes.push(leg.route);
        expiries.push(leg.expiresAt);
      } catch (e) {
        errors[l.id] = (e as Error).message;
      }
    }),
  );
  // Sends are all-or-nothing: never let the user confirm a plan that silently dropped a recipient.
  if (Object.keys(errors).length) return { batches: [], routes, errors, expiresAt: null };
  return { batches: group(all), routes, errors, expiresAt: expiries.length ? Math.min(...expiries) : null };
}

export type SwapItem = { asset: TokenAsset; amount: string };

/** Swaps many assets (any chains) into one token on one destination chain. */
export async function planSwap(
  items: SwapItem[],
  account: Address,
  toChain: ChainKey | "same",
  toSymbol: string,
  resolveTarget: TargetCache,
  slippage = 0.005,
  permit2?: Permit2Options,
): Promise<Plan> {
  const errors: Record<string, string> = {};
  const all: { chain: ChainKey; call: PreparedCall }[] = [];
  const routes: RouteInfo[] = [];
  const expiries: number[] = [];
  await Promise.all(
    items.map(async (it) => {
      const dest = toChain === "same" ? it.asset.chain : toChain;
      const amt = toBaseUnits(it.amount, it.asset.decimals);
      if (!amt) return void (errors[it.asset.id] = "Enter an amount");
      if (amt > BigInt(it.asset.rawBalance)) return void (errors[it.asset.id] = "Exceeds balance");
      const sym = toSymbol.toUpperCase() === "NATIVE" ? CHAINS[dest].native.symbol : toSymbol;
      const target = await resolveTarget(CHAINS[dest].id, sym);
      if (!target) return void (errors[it.asset.id] = `${sym} not found on ${CHAINS[dest].name}`);
      if (dest === it.asset.chain && target.address.toLowerCase() === (it.asset.contractAddress ?? NATIVE_TOKEN).toLowerCase()) {
        return void (errors[it.asset.id] = `Already ${target.symbol}`);
      }
      try {
        const leg = await quoteLeg({
          asset: it.asset,
          amount: amt,
          account,
          toChain: dest,
          toToken: target,
          applyFee: true,
          slippage,
          permit2,
          label: `${it.amount} ${it.asset.symbol} → ${target.symbol}${dest !== it.asset.chain ? ` on ${CHAINS[dest].name}` : ""}`,
        });
        leg.calls.forEach((call) => all.push({ chain: it.asset.chain, call }));
        routes.push(leg.route);
        expiries.push(leg.expiresAt);
      } catch (e) {
        errors[it.asset.id] = (e as Error).message;
      }
    }),
  );
  return { batches: group(all), routes, errors, expiresAt: expiries.length ? Math.min(...expiries) : null };
}

export function chainName(id: number): string {
  return chainById(id)?.name ?? String(id);
}
