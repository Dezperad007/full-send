import { describe, expect, it } from "vitest";
import { encodeFunctionData, erc20Abi, maxUint256, parseAbi } from "viem";
import { analyzeCalls, compareOutflows, expectedOutflows, NATIVE, simulateBatch } from "@/features/app/lib/simulate";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import type { PreparedCall } from "@/features/app/lib/calls";

const ME = "0x1111111111111111111111111111111111111111" as const;
const EVIL = "0x6666666666666666666666666666666666666666" as const;
const TOKEN = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const call = (o: Partial<PreparedCall>): PreparedCall => ({ id: Math.random().toString(), to: TOKEN, label: "x", valueUsd: 0, kind: "transfer", ...o });
const approve = (spender: `0x${string}`, amt: bigint) => encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amt] });

describe("static risk analysis", () => {
  it("blocks approvals to unknown spenders, warns on unlimited", () => {
    expect(analyzeCalls(8453, [call({ kind: "approve", data: approve(EVIL, 1n) })], ME)[0].level).toBe("block");
    expect(analyzeCalls(8453, [call({ kind: "approve", data: approve(LIFI_DIAMOND[8453], maxUint256) })], ME)[0].code).toBe("approval-unlimited");
    expect(analyzeCalls(8453, [call({ kind: "approve", data: approve(LIFI_DIAMOND[8453], 5n) })], ME)[0].level).toBe("info");
  });
  it("blocks operator grants, permits, transferFrom pulls and unknown routers", () => {
    const sa = encodeFunctionData({ abi: parseAbi(["function setApprovalForAll(address,bool)"]), functionName: "setApprovalForAll", args: [EVIL, true] });
    const tf = encodeFunctionData({ abi: erc20Abi, functionName: "transferFrom", args: [ME, EVIL, 1n] });
    expect(analyzeCalls(1, [call({ data: sa })], ME)[0].code).toBe("operator");
    expect(analyzeCalls(1, [call({ data: tf })], ME)[0].code).toBe("pull");
    expect(analyzeCalls(1, [call({ kind: "swap", to: EVIL, data: "0x12345678" })], ME)[0].code).toBe("router-unknown");
  });
  it("flags EIP-7702 delegated and contract recipients", () => {
    const c = call({ recipient: EVIL, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [EVIL, 1n] }) });
    expect(analyzeCalls(1, [c], ME, { [EVIL]: "0xef01008a67b5020ee254ef48e3b6a04927f39baf7e408a" })[0].code).toBe("recipient-7702");
    expect(analyzeCalls(1, [c], ME, { [EVIL]: "0x6080" })[0].code).toBe("recipient-contract");
  });
  it("detects unexpected outflows", () => {
    const exp = expectedOutflows([call({ data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [EVIL, 100n] }) }), call({ to: EVIL, value: 10n ** 18n })]);
    expect(exp.get(TOKEN.toLowerCase())).toBe(100n);
    expect(compareOutflows([{ token: TOKEN, symbol: "USDC", decimals: 6, diff: -100n }], exp)).toEqual([]);
    expect(compareOutflows([{ token: TOKEN, symbol: "USDC", decimals: 6, diff: -101n }], exp)[0].code).toBe("unexpected-outflow");
    expect(compareOutflows([{ token: NATIVE, symbol: "ETH", decimals: 18, diff: -(10n ** 18n + 10n ** 14n) }], exp)).toEqual([]); // gas tolerance
  });
});

describe("simulateBatch fallback", () => {
  it("uses eth_call when eth_simulateV1 is unsupported; post-approve failures are unverified", async () => {
    const client = {
      simulateCalls: async () => { throw new Error("Method eth_simulateV1 not found"); },
      call: async ({ data }: { data?: string }) => { if (data === "0xdead") throw new Error("execution reverted: nope"); return { data: "0x" }; },
      getCode: async () => undefined,
    } as never;
    const r = await simulateBatch(client, ME, { chain: "base", chainId: 8453, calls: [call({ kind: "approve", data: approve(LIFI_DIAMOND[8453], 1n) }), call({ kind: "swap", to: LIFI_DIAMOND[8453], data: "0xdead" })] });
    expect(r.method).toBe("eth_call");
    expect(r.blocked).toBe(false);
    expect(r.flags.some((f) => f.code === "unverified")).toBe(true);
    const r2 = await simulateBatch(client, ME, { chain: "base", chainId: 8453, calls: [call({ data: "0xdead" })] });
    expect(r2.blocked).toBe(true);
  });
});
