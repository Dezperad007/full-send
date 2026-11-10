import { describe, expect, it } from "vitest";
import { approvalCalls, needsZeroFirst, pickSearchTarget, type SearchHit } from "@/features/app/lib/plan";

const A = (x: string) => x as `0x${string}`;
const USDT = A("0xdAC17F958D2ee523a2206206994597C13D831ec7");
const USDC = A("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48");
const DIAMOND = A("0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE");

describe("symbol → token for cross-chain targets", () => {
  const hit = (o: Partial<SearchHit>): SearchHit => ({ address: A("0x0000000000000000000000000000000000000001"), symbol: "DEGEN", decimals: 18, logoURI: null, ...o } as SearchHit);
  it("never picks by unit price (live case: DEGEN on Arbitrum resolved to 'DEGEN Index' at $803)", () => {
    const index = hit({ address: A("0xAE6e3540E97b0b9EA8797B157B510e133afb6282"), name: "DEGEN Index", priceUSD: 803.1, verified: true, rank: 654 });
    const degen = hit({ address: A("0x9F07F8A82cB1af1466252e505b7b7ddee103bC91"), name: "Degen", priceUSD: 0.169, verified: true, rank: 654 });
    expect(pickSearchTarget([index, degen], "DEGEN")?.address).toBe(degen.address);
  });
  it("prefers verified, then liquidity; refuses thin unverified copycats", () => {
    const fake = hit({ symbol: "PEPE", name: "Pepe Army", priceUSD: 0.0003, liquidityUsd: 100_000 });
    expect(pickSearchTarget([fake], "PEPE")).toBeNull();
    const deep = hit({ symbol: "AERO", name: "Aerodrome Finance", priceUSD: 0.55, verified: true, liquidityUsd: 5_000_000, address: A("0x940181a94A35A4569E4529A3CDfB74e38FD98631") });
    const shallow = hit({ symbol: "AERO", name: "Aero", priceUSD: 0.56, verified: true });
    expect(pickSearchTarget([shallow, deep], "AERO")?.address).toBe(deep.address);
  });
});

describe("exact approvals", () => {
  it("skips the approve when the allowance already covers the only spend", () => {
    expect(approvalCalls({ chainId: 8453, token: USDC, spender: DIAMOND, amount: 5n, have: 10n, canSkip: true })).toEqual([]);
    // another leg spends the same token → always approve (a later approve would overwrite the allowance)
    expect(approvalCalls({ chainId: 8453, token: USDC, spender: DIAMOND, amount: 5n, have: 10n, canSkip: false })).toEqual([{ amount: 5n }]);
  });
  it("USDT on Ethereum resets a leftover allowance to 0 first (its approve reverts otherwise)", () => {
    expect(needsZeroFirst(1, USDT)).toBe(true);
    expect(approvalCalls({ chainId: 1, token: USDT, spender: DIAMOND, amount: 50n, have: 7n, canSkip: true })).toEqual([{ amount: 0n }, { amount: 50n }]);
    expect(approvalCalls({ chainId: 1, token: USDT, spender: DIAMOND, amount: 50n, have: 0n, canSkip: true })).toEqual([{ amount: 50n }]);
    expect(approvalCalls({ chainId: 1, token: USDC, spender: DIAMOND, amount: 50n, have: 7n, canSkip: true })).toEqual([{ amount: 50n }]);
    // unreadable allowance → old behaviour (one exact approve)
    expect(approvalCalls({ chainId: 1, token: USDT, spender: DIAMOND, amount: 50n, have: null, canSkip: true })).toEqual([{ amount: 50n }]);
  });
});

import { lifiFromToken } from "@/features/app/lib/plan";
describe("native coins LI.FI only knows by contract", () => {
  it("Celo native routes as GoldToken (LI.FI rejects 0x000… on Celo)", () => {
    expect(lifiFromToken({ chainId: 42220, contractAddress: null, isNative: true })).toBe("0x471EcE3750Da237f93B8E339c536989b8978a438");
    expect(lifiFromToken({ chainId: 8453, contractAddress: null, isNative: true })).toBe("0x0000000000000000000000000000000000000000");
    expect(lifiFromToken({ chainId: 8453, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", isNative: false })).toBe("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  });
});

import { afterEach, vi } from "vitest";
import { _resetRateLimits } from "@/lib/server/guard";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
describe("quote route: bridges that can't prove the receiver", async () => {
  afterEach(() => { vi.unstubAllGlobals(); _resetRateLimits(); });
  const { POST } = await import("@/app/api/swap/quote/route");
  const ME = "0x1111111111111111111111111111111111111111";
  const body = { fromChainId: 56, toChainId: 8453, fromToken: "0x0000000000000000000000000000000000000000", toToken: "0x0000000000000000000000000000000000000000", fromAmount: "1000000000000000", fromAddress: ME };
  const req = () => new Request("https://app.test/api/swap/quote", { method: "POST", headers: { host: "app.test", "content-type": "application/json", "x-real-ip": Math.random().toString() }, body: JSON.stringify(body) });
  const quote = (tool: string, withReceiver: boolean) => ({
    tool, action: { toToken: { symbol: "ETH", decimals: 18 } }, estimate: { toAmount: "1", toAmountMin: "1", gasCosts: [], feeCosts: [] },
    transactionRequest: { to: LIFI_DIAMOND[56], data: "0xdeadbeef" + (withReceiver ? ME.slice(2).padStart(64, "0") : "ab".repeat(32)), value: body.fromAmount, chainId: 56 },
  });
  it("re-quotes once without the bridge (live case: Relay depository on BSC/Polygon/Avalanche → Solana)", async () => {
    const f = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("denyBridges=relaydepository") ? quote("mayan", true) : quote("relaydepository", false))));
    vi.stubGlobal("fetch", f);
    const r = await POST(req());
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
    expect((await r.json()).tool).toBe("mayan");
  });
  it("still blocks if the second route can't prove the receiver either", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(quote("relaydepository", false)))));
    expect((await POST(req())).status).toBe(422);
  });
});

import { checkPermit, refreshPermitDeadline } from "@/features/app/lib/permit2";
describe("Permit2 legs signed later in a multi-step run", () => {
  it("re-bases the deadline at signing time so leg 3 doesn't fail with 'Permit expired'", () => {
    const t0 = 1_800_000_000_000;
    const leg = { chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const, amount: 5n, deadline: BigInt(Math.floor((t0 + 60_000) / 1000)), diamondCalldata: "0xdeadbeef" as const };
    const later = t0 + 4 * 60_000;
    expect(checkPermit(leg, { token: leg.token, amount: 5n }, later)).toMatch(/expired/);
    const fresh = refreshPermitDeadline(leg, later);
    expect(checkPermit(fresh, { token: leg.token, amount: 5n }, later)).toBeNull();
    expect(fresh.amount).toBe(5n);
    expect(fresh.deadline).toBe(BigInt(Math.floor((later + 5 * 60_000) / 1000)));
  });
});
