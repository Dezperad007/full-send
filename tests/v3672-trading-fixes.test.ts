import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeFunctionData, erc20Abi } from "viem";

const m = vi.hoisted(() => ({
  caps: {} as Record<string, unknown>,
  chainId: 8453,
  connector: { id: "farcaster", name: "Farcaster", rdns: "xyz.farcaster.MiniAppWallet" } as Record<string, unknown> | undefined,
  sendCalls: vi.fn(),
  waitForCallsStatus: vi.fn(),
  sendTransaction: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
  switchChain: vi.fn(),
}));

vi.mock("wagmi/actions", () => ({
  getAccount: () => ({ address: "0x1111111111111111111111111111111111111111", chainId: m.chainId, connector: m.connector }),
  getCapabilities: async () => m.caps,
  getPublicClient: () => null,
  sendCalls: m.sendCalls,
  waitForCallsStatus: m.waitForCallsStatus,
  sendTransaction: m.sendTransaction,
  waitForTransactionReceipt: m.waitForTransactionReceipt,
  switchChain: m.switchChain,
}));

import { executeBatches, refreshSequentialCall } from "@/features/app/lib/executor";
import { attributeData, hasBuilderSuffix } from "@/lib/base-attribution";
import { compareOutflows, expectedOutflows } from "@/features/app/lib/simulate";
import { isAmountOverBalance } from "@/features/app/components/send-flow";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import type { ChainBatch, PreparedCall } from "@/features/app/lib/calls";
import type { SwapQuote } from "@/app/api/swap/quote/route";

const ME = "0x1111111111111111111111111111111111111111" as const;
const TO = "0x2222222222222222222222222222222222222222" as const;
const TOKEN_A = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const TOKEN_B = "0x4200000000000000000000000000000000000006" as const;
const DIAMOND = LIFI_DIAMOND[8453];
const ME_WORD = ME.slice(2).toLowerCase().padStart(64, "0");
const VALID_SWAP_DATA = (`0x12345678${ME_WORD}`) as `0x${string}`;
const FRESH_SWAP_DATA = (`0xdeadbeef${ME_WORD}`) as `0x${string}`;

const cfg = {} as never;

const makeQuote = (overrides: Partial<SwapQuote> = {}): SwapQuote => ({
  tool: "Fly",
  approvalAddress: DIAMOND,
  tx: { to: DIAMOND, data: FRESH_SWAP_DATA, value: "0" },
  toAmount: "1000000",
  toAmountMin: "995000",
  toDecimals: 6,
  toSymbol: "USDC",
  fromAmountUsd: 1,
  toAmountUsd: 1,
  gasUsd: 0.01,
  durationSec: 5,
  crossChain: false,
  bridge: null,
  feeUsd: 0,
  extraNativeValue: "0",
  expiresAt: Date.now() + 60_000,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.caps = {};
  m.chainId = 8453;
  m.connector = { id: "farcaster", name: "Farcaster", rdns: "xyz.farcaster.MiniAppWallet" };
  m.waitForTransactionReceipt.mockResolvedValue({ status: "success" });
});

describe("v3.67.2 Fix 1 — Farcaster multi-send fallback", () => {
  const sendBatch: ChainBatch = {
    chain: "base",
    chainId: 8453,
    calls: [
      { id: "t0", to: TO, value: 1n, label: "send 1", valueUsd: 1, kind: "transfer" },
      { id: "t1", to: TO, value: 2n, label: "send 2", valueUsd: 2, kind: "transfer" },
    ],
  };

  it("falls back to sequential sends when Farcaster wallet_sendCalls fails pre-submission with a non-rejection error", async () => {
    m.sendCalls.mockRejectedValue(Object.assign(new Error("Internal JSON-RPC error"), { code: -32603 }));
    m.sendTransaction.mockResolvedValueOnce("0x01").mockResolvedValueOnce("0x02");
    const ups: Record<string, { status: string; error?: string }> = {};
    const r = await executeBatches(cfg, [sendBatch], { onUpdate: (u) => (ups[u.callId] = u) });
    expect(r.ok).toBe(true);
    expect(r.note).toMatch(/wallet_sendCalls refused \(farcaster\)/);
    expect(m.sendTransaction).toHaveBeenCalledTimes(2);
    expect(ups.t0.status).toBe("success");
    expect(ups.t1.status).toBe("success");
  });

  it("does NOT fall back when user rejects wallet_sendCalls inside Farcaster", async () => {
    m.sendCalls.mockRejectedValue(Object.assign(new Error("User rejected the request."), { code: 4001 }));
    const ups: Record<string, { status: string; error?: string }> = {};
    const r = await executeBatches(cfg, [sendBatch], { onUpdate: (u) => (ups[u.callId] = u) });
    expect(r.ok).toBe(false);
    expect(m.sendTransaction).not.toHaveBeenCalled();
    expect(ups.t0.status).toBe("error");
    expect(ups.t1.status).toBe("error");
  });

  it("does NOT fall back or resubmit after wallet_sendCalls returned an id (double-spend guard)", async () => {
    m.sendCalls.mockResolvedValue({ id: "bundle-123" });
    m.waitForCallsStatus.mockRejectedValue(new Error("status failed"));
    const ups: Record<string, { status: string; error?: string }> = {};
    const r = await executeBatches(cfg, [sendBatch], { onUpdate: (u) => (ups[u.callId] = u) });
    expect(r.ok).toBe(false);
    expect(m.sendTransaction).not.toHaveBeenCalled();
    expect(ups.t0.error).toMatch(/not confirmed/);
  });
});

describe("v3.67.2 Fix 2 — Sequential multi-token swap quote refresh & leg isolation", () => {
  const swapCall = (id: string, legGroup: string, token: `0x${string}`, minToAmount = "995000"): PreparedCall => ({
    id,
    legGroup,
    to: DIAMOND,
    data: VALID_SWAP_DATA,
    value: 0n,
    label: `swap ${id}`,
    valueUsd: 1,
    kind: "swap",
    requote: {
      fromChainId: 8453,
      toChainId: 8453,
      fromToken: token,
      toToken: TOKEN_B,
      fromAmount: "1000000",
      fromAddress: ME,
      slippage: 0.005,
      minToAmount,
      expiresAt: Date.now() + 60_000,
      approvalAddress: DIAMOND,
    },
  });

  it("refreshes the quote for later sequential swap legs and executes verified fresh calldata", async () => {
    m.connector = undefined;
    const fetchQuote = vi.fn().mockResolvedValue(makeQuote({ toAmountMin: "996000" }));
    m.sendTransaction.mockResolvedValueOnce("0x01").mockResolvedValueOnce("0x02");
    const batch: ChainBatch = {
      chain: "base",
      chainId: 8453,
      calls: [swapCall("s1", "leg1", TOKEN_A), swapCall("s2", "leg2", TOKEN_B)],
    };
    const ups: Record<string, { status: string; error?: string }> = {};
    const r = await executeBatches(cfg, [batch], { haltOnError: true, fetchQuote, onUpdate: (u) => (ups[u.callId] = u) });
    expect(r.ok).toBe(true);
    expect(fetchQuote).toHaveBeenCalledTimes(1); // leg 1 used fresh initial quote; leg 2 refreshed after leg 1 ran
    expect(m.sendTransaction).toHaveBeenNthCalledWith(1, cfg, expect.objectContaining({ data: attributeData(8453, VALID_SWAP_DATA) }));
    expect(m.sendTransaction).toHaveBeenNthCalledWith(2, cfg, expect.objectContaining({ data: attributeData(8453, FRESH_SWAP_DATA) }));
    expect(hasBuilderSuffix(m.sendTransaction.mock.calls[1][1].data)).toBe(true);
  });

  it("stops a leg if refreshed quote drops below reviewed minToAmount, while unrelated later legs still run", async () => {
    m.connector = undefined;
    const fetchQuote = vi.fn()
      .mockResolvedValueOnce(makeQuote({ toAmountMin: "900000" })) // slipped below 995000 -> must stop leg2
      .mockResolvedValueOnce(makeQuote({ toAmountMin: "997000" })); // leg3 is fine -> runs
    m.sendTransaction.mockResolvedValueOnce("0x01").mockResolvedValueOnce("0x03");
    const batch: ChainBatch = {
      chain: "base",
      chainId: 8453,
      calls: [swapCall("s1", "leg1", TOKEN_A), swapCall("s2", "leg2", TOKEN_B), swapCall("s3", "leg3", TOKEN_A)],
    };
    const ups: Record<string, { status: string; error?: string }> = {};
    const r = await executeBatches(cfg, [batch], { haltOnError: true, fetchQuote, onUpdate: (u) => (ups[u.callId] = u) });
    expect(r.ok).toBe(false);
    expect(ups.s1.status).toBe("success");
    expect(ups.s2.status).toBe("error");
    expect(ups.s2.error).toMatch(/slippage limit/i);
    expect(ups.s3.status).toBe("success");
    expect(m.sendTransaction).toHaveBeenCalledTimes(2);
  });

  it("skips a leg's own swap when its approve fails, while allowing an unrelated token leg to continue", async () => {
    m.connector = undefined;
    const fetchQuote = vi.fn().mockResolvedValue(makeQuote({ toAmountMin: "996000" }));
    m.sendTransaction
      .mockResolvedValueOnce("0xapp1") // approve1 reverts
      .mockResolvedValueOnce("0xapp2") // approve2 succeeds
      .mockResolvedValueOnce("0xswp2"); // swap2 succeeds
    m.waitForTransactionReceipt
      .mockResolvedValueOnce({ status: "reverted" })
      .mockResolvedValueOnce({ status: "success" })
      .mockResolvedValueOnce({ status: "success" });

    const approveCall = (id: string, legGroup: string, token: `0x${string}`): PreparedCall => ({
      id, legGroup, to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [DIAMOND, 1000000n] }), label: id, valueUsd: 0, kind: "approve",
    });
    const batch: ChainBatch = {
      chain: "base",
      chainId: 8453,
      calls: [approveCall("a1", "leg1", TOKEN_A), swapCall("s1", "leg1", TOKEN_A), approveCall("a2", "leg2", TOKEN_B), swapCall("s2", "leg2", TOKEN_B)],
    };
    const ups: Record<string, { status: string; error?: string }> = {};
    const r = await executeBatches(cfg, [batch], { haltOnError: true, fetchQuote, onUpdate: (u) => (ups[u.callId] = u) });
    expect(r.ok).toBe(false);
    expect(ups.a1.status).toBe("error");
    expect(ups.s1.status).toBe("error");
    expect(ups.s1.error).toMatch(/Skipped after earlier failure/);
    expect(ups.a2.status).toBe("success");
    expect(ups.s2.status).toBe("success");
  });

  it("rejects fresh quote if checkQuote fails (unknown router)", async () => {
    const c = swapCall("s1", "leg1", TOKEN_A);
    await expect(
      refreshSequentialCall(c, async () => makeQuote({ tx: { to: TO, data: FRESH_SWAP_DATA, value: "0" } })),
    ).rejects.toThrow(/unknown contract/i);
  });
});

describe("v3.67.2 Fix 3 — Pre-sign simulation expectedOutflows with skipped approve", () => {
  it("counts expectedSpend when approve() was skipped due to existing allowance, and still blocks unexpected outflows", () => {
    const swapOnly: PreparedCall = {
      id: "s1",
      to: DIAMOND,
      data: VALID_SWAP_DATA,
      value: 0n,
      label: "swap USDC",
      valueUsd: 100,
      kind: "swap",
      expectedSpend: { token: TOKEN_A, amount: 100n },
    };
    const exp = expectedOutflows([swapOnly]);
    expect(exp.get(TOKEN_A.toLowerCase())).toBe(100n);
    expect(compareOutflows([{ token: TOKEN_A, symbol: "USDC", decimals: 6, diff: -100n }], exp)).toEqual([]);
    expect(compareOutflows([{ token: TOKEN_A, symbol: "USDC", decimals: 6, diff: -101n }], exp)[0].code).toBe("unexpected-outflow");
  });

  it("does not double-count when approve() is present in the same batch", () => {
    const app: PreparedCall = {
      id: "a1",
      to: TOKEN_A,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [DIAMOND, 100n] }),
      label: "approve",
      valueUsd: 0,
      kind: "approve",
    };
    const swap: PreparedCall = {
      id: "s1",
      to: DIAMOND,
      data: VALID_SWAP_DATA,
      label: "swap",
      valueUsd: 100,
      kind: "swap",
      expectedSpend: { token: TOKEN_A, amount: 100n },
    };
    const exp = expectedOutflows([app, swap]);
    expect(exp.get(TOKEN_A.toLowerCase())).toBe(100n);
    expect(compareOutflows([{ token: TOKEN_A, symbol: "USDC", decimals: 6, diff: -101n }], exp)[0].code).toBe("unexpected-outflow");
  });
});

describe("v3.67.2 Fix 4 — SendFlow inline balance warning with recipient multiplier", () => {
  const usdc = { decimals: 6, rawBalance: "100000000" }; // 100 USDC

  it("multiplies amount by recipient count in Same amount to each mode", () => {
    expect(isAmountOverBalance("60", usdc, 1)).toBe(false);
    expect(isAmountOverBalance("60", usdc, 2)).toBe(true); // 120 > 100
    expect(isAmountOverBalance("50", usdc, 2)).toBe(false); // 100 <= 100
    expect(isAmountOverBalance("34", usdc, 3)).toBe(true); // 102 > 100
    expect(isAmountOverBalance("", usdc, 3)).toBe(false);
  });
});
