import { decodeFunctionData, erc20Abi, maxUint256, parseAbi, type PublicClient } from "viem";
import type { ChainBatch, PreparedCall } from "@/features/app/lib/calls";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { PERMIT2, PERMIT2_PROXY } from "@/features/app/lib/permit2";
import type { Address, Hex } from "@/features/app/lib/types";

/** Pre-sign simulation + static risk analysis. Nothing here signs or sends. */

export const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const;
export type RiskLevel = "block" | "warn" | "info";
export type RiskFlag = { level: RiskLevel; code: string; message: string; callId?: string };
export type AssetDelta = { token: Address; symbol: string; decimals: number; diff: bigint };
export type SimResult = {
  chainId: number;
  method: "simulateV1" | "eth_call" | "unavailable";
  deltas: AssetDelta[];
  flags: RiskFlag[];
  /** Any block-level flag (revert, unknown approval…) — confirm must be disabled. */
  blocked: boolean;
  /** Sum of simulated gas (simulateV1 only). */
  gasUsed?: bigint;
  /** gasUsed × current gas price, in native wei (filled by the hook). */
  feeWei?: bigint;
};

const riskyAbi = parseAbi([
  "function approve(address spender, uint256 amount)",
  "function increaseAllowance(address spender, uint256 addedValue)",
  "function setApprovalForAll(address operator, bool approved)",
  "function transferFrom(address from, address to, uint256 amount)",
  "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function transfer(address to, uint256 amount)",
]);

const eq = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const isRouter = (chainId: number, a: string) => eq(LIFI_DIAMOND[chainId], a);

/** Static analysis of calldata: approvals, operators, permits, unknown contracts, delegated recipients. */
export function analyzeCalls(chainId: number, calls: PreparedCall[], account: Address, codes: Record<string, Hex | undefined> = {}): RiskFlag[] {
  const flags: RiskFlag[] = [];
  for (const c of calls) {
    type Decoded = { functionName: string; args: readonly unknown[] };
    let fn: Decoded | null = null;
    if (c.data && c.data !== "0x") {
      try { fn = decodeFunctionData({ abi: riskyAbi, data: c.data }) as unknown as Decoded; } catch { fn = null; }
    }
    if (fn && (fn.functionName === "approve" || fn.functionName === "increaseAllowance")) {
      const [spender, amt] = fn.args as [Address, bigint];
      if (eq(PERMIT2[chainId], spender)) flags.push(amt === maxUint256
        ? { level: "warn", code: "permit2-once", message: "One-time Permit2 approval (unlimited to Uniswap Permit2). Tokens can only move with your per-swap, exact-amount signature.", callId: c.id }
        : { level: "info", code: "permit2-exact", message: "Exact-amount approval to Uniswap Permit2", callId: c.id });
      else if (!isRouter(chainId, spender)) flags.push({ level: "block", code: "approval-unknown", message: `Approval to an unknown spender ${spender.slice(0, 10)}…`, callId: c.id });
      else if (amt === maxUint256) flags.push({ level: "warn", code: "approval-unlimited", message: "Unlimited token approval", callId: c.id });
      else flags.push({ level: "info", code: "approval-exact", message: "Exact-amount approval to the LI.FI router", callId: c.id });
    } else if (fn?.functionName === "setApprovalForAll" && fn.args[1] === true) {
      flags.push({ level: "block", code: "operator", message: "Grants an operator control over ALL your tokens of a collection", callId: c.id });
    } else if (fn?.functionName === "permit") {
      flags.push({ level: "block", code: "permit", message: "Signs a token permit — not something Full Send ever needs", callId: c.id });
    } else if (fn?.functionName === "transferFrom" && eq(fn.args[0] as string, account)) {
      flags.push({ level: "block", code: "pull", message: "Pulls tokens out of your wallet via transferFrom", callId: c.id });
    }
    if (c.permit2) {
      if (!eq(PERMIT2_PROXY[chainId], c.to)) flags.push({ level: "block", code: "router-unknown", message: "Permit2 route goes to an unrecognised contract", callId: c.id });
      else flags.push({ level: "info", code: "permit2-sig", message: "You'll sign a Permit2 transfer for this exact amount, expiring in ≤30 min. Pinned by signature; not pre-simulated.", callId: c.id });
    } else if ((c.kind === "swap" || c.kind === "bridge") && !isRouter(chainId, c.to)) {
      flags.push({ level: "block", code: "router-unknown", message: `Route goes to an unrecognised contract ${c.to.slice(0, 10)}…`, callId: c.id });
    }
    if (c.kind === "transfer" && c.recipient) {
      const code = codes[c.recipient.toLowerCase()];
      if (code && code.toLowerCase().startsWith("0xef0100")) {
        flags.push({ level: "warn", code: "recipient-7702", message: `Recipient ${c.recipient.slice(0, 8)}… has an EIP-7702 delegation (its code can move funds on arrival). Double-check it's who you think.`, callId: c.id });
      } else if (code && code !== "0x") {
        flags.push({ level: "info", code: "recipient-contract", message: `Recipient ${c.recipient.slice(0, 8)}… is a contract (smart wallet or app). Make sure it can receive this token.`, callId: c.id });
      }
    }
  }
  return flags;
}

/** What the plan says should leave the wallet, per token (native under NATIVE). */
export function expectedOutflows(calls: PreparedCall[]): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const add = (t: string, v: bigint) => out.set(t.toLowerCase(), (out.get(t.toLowerCase()) ?? 0n) + v);
  const approved = new Set<string>();
  for (const c of calls) {
    if (c.value) add(NATIVE, c.value);
    if (!c.data || c.data === "0x") continue;
    try {
      const fn = decodeFunctionData({ abi: erc20Abi, data: c.data });
      if (fn.functionName === "transfer") add(c.to, fn.args[1]);
      if (fn.functionName === "approve") {
        add(c.to, fn.args[1]); // the router will pull exactly this
        approved.add(c.to.toLowerCase());
      }
    } catch { /* router calldata — covered by approve or expectedSpend */ }
  }
  for (const c of calls) {
    if (c.expectedSpend && !approved.has(c.expectedSpend.token.toLowerCase())) {
      add(c.expectedSpend.token, c.expectedSpend.amount);
    }
  }
  return out;
}

/** Simulated outflows larger than planned (beyond a small gas tolerance for native) are blocked. */
export function compareOutflows(deltas: AssetDelta[], expected: Map<string, bigint>): RiskFlag[] {
  const flags: RiskFlag[] = [];
  for (const d of deltas) {
    if (d.diff >= 0n) continue;
    const spent = -d.diff;
    const key = d.token.toLowerCase();
    const allowed = expected.get(key) ?? 0n;
    const tol = key === NATIVE ? allowed / 100n + 10n ** 15n : 0n; // gas + rounding for native only
    if (spent > allowed + tol) flags.push({ level: "block", code: "unexpected-outflow", message: `Simulation shows more ${d.symbol} leaving your wallet than you approved` });
  }
  return flags;
}

type SimClient = Pick<PublicClient, "simulateCalls" | "call" | "getCode">;

export async function simulateBatch(client: SimClient, account: Address, batch: ChainBatch): Promise<SimResult> {
  const codes: Record<string, Hex | undefined> = {};
  await Promise.all(
    [...new Set(batch.calls.filter((c) => c.kind === "transfer" && c.recipient).map((c) => c.recipient!.toLowerCase()))].map(async (a) => {
      try { codes[a] = await client.getCode({ address: a as Address }); } catch { /* best effort */ }
    }),
  );
  const flags = analyzeCalls(batch.chainId, batch.calls, account, codes);
  // Permit2 legs need the user's signature first, so they can't be simulated; their amount is pinned by that signature.
  batch = { ...batch, calls: batch.calls.filter((c) => !c.permit2) };
  if (!batch.calls.length) return { chainId: batch.chainId, method: "simulateV1", deltas: [], flags, blocked: flags.some((f) => f.level === "block") };
  let deltas: AssetDelta[] = [];
  let method: SimResult["method"] = "simulateV1";
  let gasUsed: bigint | undefined;
  try {
    const r = await client.simulateCalls({
      account,
      calls: batch.calls.map((c) => ({ to: c.to, data: c.data, value: c.value })),
      traceAssetChanges: true,
    });
    gasUsed = r.results.reduce((g, res) => g + (res.gasUsed ?? 0n), 0n);
    r.results.forEach((res, i) => {
      if (res.status !== "success") flags.push({ level: "block", code: "revert", message: `Would fail: ${batch.calls[i].label}${res.error?.message ? ` — ${shortReason(res.error.message)}` : ""}`, callId: batch.calls[i].id });
    });
    deltas = r.assetChanges.map((a) => ({
      token: (eq(a.token.address, NATIVE) ? NATIVE : a.token.address) as Address,
      symbol: a.token.symbol ?? "token",
      decimals: a.token.decimals ?? 18,
      diff: a.value.diff,
    })).filter((d) => d.diff !== 0n);
    flags.push(...compareOutflows(deltas, expectedOutflows(batch.calls)));
  } catch {
    // RPC without eth_simulateV1: per-call eth_call. Calls after an approve depend on it, so a failure there is "unverified", not a revert.
    method = "eth_call";
    let afterApprove = false;
    let reachable = false;
    for (const c of batch.calls) {
      try {
        await client.call({ account, to: c.to, data: c.data, value: c.value });
        reachable = true;
      } catch (e) {
        const msg = (e as Error).message ?? "";
        if (/fetch|network|timeout|429|rate/i.test(msg)) continue;
        reachable = true;
        flags.push(afterApprove
          ? { level: "warn", code: "unverified", message: `Couldn't pre-check "${c.label}" (needs the approval first)`, callId: c.id }
          : { level: "block", code: "revert", message: `Would fail: ${c.label} — ${shortReason(msg)}`, callId: c.id });
      }
      if (c.kind === "approve") afterApprove = true;
    }
    if (!reachable) method = "unavailable";
  }
  if (method === "unavailable") flags.push({ level: "warn", code: "no-sim", message: "Simulation unavailable on this network right now — review carefully" });
  return { chainId: batch.chainId, method, deltas, flags, blocked: flags.some((f) => f.level === "block"), gasUsed };
}

export function shortReason(msg: string): string {
  const m = msg.match(/reverted with reason string ['"]([^'"]+)/i) ?? msg.match(/reason:\s*([^\n]+)/i) ?? msg.match(/execution reverted:?\s*([^\n]*)/i);
  const r = (m?.[1] ?? msg.split("\n")[0]).trim();
  if (/insufficient funds|exceeds balance|transfer amount exceeds/i.test(msg)) return "insufficient balance";
  return r.slice(0, 80) || "reverted";
}
