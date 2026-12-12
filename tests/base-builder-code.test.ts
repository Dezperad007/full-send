// Base Builder Code (ERC-8021) for Full Send: bc_bllid3hk. Proves the FINAL calldata decodes to the code on Base,
// is absent on other chains, and that empty-data transfers stay exactly 0x.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Attribution } from "ox/erc8021";
import { decodeFunctionData, encodeFunctionData, erc20Abi, parseAbi, type Hex } from "viem";
const multicallAbi = parseAbi(["function aggregate3Value((address target, bool allowFailure, uint256 value, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)"]);

const m = vi.hoisted(() => ({
  caps: { atomic: { status: "supported" } } as Record<string, unknown>,
  chainId: 8453,
  sendCalls: vi.fn(), waitForCallsStatus: vi.fn(), sendTransaction: vi.fn(), waitForTransactionReceipt: vi.fn(), switchChain: vi.fn(),
}));
vi.mock("wagmi/actions", () => ({
  getAccount: () => ({ address: "0x1111111111111111111111111111111111111111", chainId: m.chainId }),
  getCapabilities: async () => m.caps,
  getPublicClient: () => ({ getCode: async ({ address }: { address: string }) => (address.toLowerCase() === "0xca11bde05977b3631167028862be2a173976ca11" ? "0x6080" : "0x"), call: async () => ({}) }),
  sendCalls: m.sendCalls, waitForCallsStatus: m.waitForCallsStatus, sendTransaction: m.sendTransaction,
  waitForTransactionReceipt: m.waitForTransactionReceipt, switchChain: m.switchChain,
}));
import { executeBatches } from "@/features/app/lib/executor";
import type { ChainBatch } from "@/features/app/lib/calls";
import { attributeData, BUILDER_CODE, DATA_SUFFIX, hasBuilderSuffix, sendCallsCapabilities } from "@/lib/base-attribution";
import { executeSpend } from "@/lib/server/schedule-runner";
import { recipientExtraData, SPEND_PERMISSION_MANAGER } from "@/features/app/lib/schedule";

const EXPECTED = "0x62635f626c6c696433686b0b0080218021802180218021802180218021";
const to = "0x2222222222222222222222222222222222222222" as const;
const holder = "0x1111111111111111111111111111111111111111" as const;
const erc20 = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, 5n] });
const decoded = (data: Hex) => Attribution.fromData(data);

type K = "approve" | "swap" | "transfer";
const batch = (chainId: number, calls: { data?: Hex; value?: bigint }[], kinds: K[] = []): ChainBatch => ({
  chain: chainId === 8453 ? "base" : "ethereum", chainId,
  calls: calls.map((c, i) => ({ id: "c" + i, to, label: "", valueUsd: 0, kind: kinds[i] ?? "transfer", ...c })),
} as ChainBatch);
const run = (b: ChainBatch[]) => executeBatches({} as never, b, { haltOnError: false, onUpdate: () => {} });

beforeEach(() => {
  vi.clearAllMocks();
  m.caps = { atomic: { status: "supported" } };
  m.chainId = 8453;
  m.waitForTransactionReceipt.mockResolvedValue({ status: "success" });
  m.sendTransaction.mockResolvedValue("0x01");
  m.sendCalls.mockResolvedValue({ id: "x" });
  m.waitForCallsStatus.mockResolvedValue({ status: "success", receipts: [{ transactionHash: "0xab" }] });
});

describe("the suffix itself", () => {
  it("is the ERC-8021 suffix for bc_bllid3hk", () => {
    expect(BUILDER_CODE).toBe("bc_bllid3hk");
    expect(DATA_SUFFIX).toBe(EXPECTED);
    expect(Attribution.fromData(("0xdeadbeef" + DATA_SUFFIX.slice(2)) as Hex)).toMatchObject({ codes: ["bc_bllid3hk"] });
  });
  it("attributeData: Base contract calls only; once; other chains and empty data untouched", () => {
    const out = attributeData(8453, erc20);
    expect(out.startsWith(erc20)).toBe(true);
    expect(out.endsWith(EXPECTED.slice(2))).toBe(true);
    expect(decoded(out)?.codes).toEqual(["bc_bllid3hk"]);
    expect(attributeData(8453, out)).toBe(out); // never doubled
    for (const id of [1, 10, 137, 42161, 84532, 7777777]) expect(attributeData(id, erc20)).toBe(erc20);
    expect(attributeData(8453, "0x")).toBe("0x");
    expect(attributeData(8453, undefined)).toBeUndefined();
    expect(hasBuilderSuffix(erc20)).toBe(false);
  });
  it("sendCalls capability: Base + at least one call with data; keeps the paymaster capability", () => {
    expect(sendCallsCapabilities(8453, [{ data: "0x" }, { value: 1n } as never])).toBeUndefined();
    expect(sendCallsCapabilities(1, [{ data: erc20 }])).toBeUndefined();
    expect(sendCallsCapabilities(8453, [{ data: "0x" }, { data: erc20 }])).toEqual({ dataSuffix: { value: EXPECTED, optional: true } });
    expect(sendCallsCapabilities(8453, [{ data: erc20 }], { paymasterService: { url: "u" } })).toEqual({ paymasterService: { url: "u" }, dataSuffix: { value: EXPECTED, optional: true } });
    expect(sendCallsCapabilities(1, [{ data: erc20 }], { paymasterService: { url: "u" } })).toEqual({ paymasterService: { url: "u" } });
  });
});

describe("executor (browser wallet path)", () => {
  it("Base atomic batch: sendCalls carries dataSuffix {value, optional:true}", async () => {
    await run([batch(8453, [{ data: erc20 }, { data: erc20 }])]);
    expect(m.sendCalls.mock.calls[0][1].capabilities).toEqual({ dataSuffix: { value: EXPECTED, optional: true } });
  });
  it("Base atomic batch of only plain native transfers: no capability, data stays untouched", async () => {
    await run([batch(8453, [{ value: 1n }, { value: 2n }])]);
    expect(m.sendCalls.mock.calls[0][1].capabilities).toBeUndefined();
    expect(m.sendCalls.mock.calls[0][1].calls.every((c: { data?: Hex }) => c.data === undefined)).toBe(true);
  });
  it("other chains: no dataSuffix capability", async () => {
    await run([batch(1, [{ data: erc20 }, { data: erc20 }])]);
    expect(m.sendCalls.mock.calls[0][1].capabilities).toBeUndefined();
  });
  it("Base sequential (no atomic support): ERC-20 transfer calldata decodes to bc_bllid3hk; native transfer stays plain", async () => {
    m.caps = {};
    await run([batch(8453, [{ data: erc20 }, { value: 7n }])]);
    const [erc, native] = m.sendTransaction.mock.calls.map((c) => c[1]);
    expect(erc.data.endsWith(EXPECTED.slice(2))).toBe(true);
    expect(decoded(erc.data)?.codes).toEqual(["bc_bllid3hk"]);
    expect(erc.data.startsWith(erc20)).toBe(true);
    expect(native.data).toBeUndefined(); // empty-data native transfer is not touched
    expect(native.value).toBe(7n);
  });
  it("Base Multicall3 native batch: ONE tx to Multicall3, its calldata decodes to bc_bllid3hk; inner native calls keep callData 0x", async () => {
    m.caps = {};
    await run([batch(8453, [{ value: 1n }, { value: 2n }, { value: 3n }])]);
    expect(m.sendTransaction).toHaveBeenCalledTimes(1);
    const tx = m.sendTransaction.mock.calls[0][1];
    expect(tx.to.toLowerCase()).toBe("0xca11bde05977b3631167028862be2a173976ca11");
    expect(tx.value).toBe(6n);
    expect(decoded(tx.data)?.codes).toEqual(["bc_bllid3hk"]);
    const { args } = decodeFunctionData({ abi: multicallAbi, data: tx.data });
    expect((args[0] as unknown as { callData: Hex }[]).every((c) => c.callData === "0x")).toBe(true);
  });
  it("Multicall3 on another chain: calldata carries no suffix", async () => {
    m.caps = {}; m.chainId = 1;
    await run([batch(1, [{ value: 1n }, { value: 2n }])]);
    const tx = m.sendTransaction.mock.calls[0]?.[1];
    if (tx) expect(hasBuilderSuffix(tx.data)).toBe(false);
  });
  it("other chain sequential: calldata is byte-identical to what it was", async () => {
    m.caps = {}; m.chainId = 1;
    await run([batch(1, [{ data: erc20 }, { value: 7n }])]);
    const [erc, native] = m.sendTransaction.mock.calls.map((c) => c[1]);
    expect(erc.data).toBe(erc20);
    expect(native.data).toBeUndefined();
  });
});

describe("autopay server wallet (executeSpend)", () => {
  const recipient = "0x000000000000000000000000000000000000bEEF";
  function setup(chainId: number, token: Hex) {
    const sent: { to: Hex; data?: Hex; value?: bigint }[] = [];
    const pub = {
      readContract: async ({ functionName }: { functionName: string }) =>
        functionName === "isRevoked" ? false : functionName === "isOwnerAddress" ? true : functionName === "isApproved" ? true : { start: 0, end: 0, spend: 0n },
      getBalance: async () => 10n ** 18n,
      call: async () => ({ data: "0x" }),
      simulateContract: async () => ({}),
      estimateGas: async () => 100000n,
      waitForTransactionReceipt: async () => ({ status: "success" }),
    };
    const wallet = { chain: { id: chainId }, sendTransaction: async (tx: { to: Hex; data?: Hex; value?: bigint }) => { sent.push(tx); return ("0x" + String(sent.length).padStart(64, "0")) as Hex; } };
    const spender = { address: "0x3333333333333333333333333333333333333333" } as never;
    const row = {
      id: "r", owner: holder, chainId, token, recipient, amount: "5", status: "active", expiresAt: 2_000_000_000, runs: 0, maxRuns: null,
      permission: { signature: "0x00", data: { account: holder, spender: "0x3333333333333333333333333333333333333333", token: token === "0x0000000000000000000000000000000000000000" ? "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" : token, allowance: "100", period: 604800, start: 0, end: 2_000_000_000, salt: "1", extraData: recipientExtraData(recipient) } },
    } as never;
    return { sent, run: () => executeSpend({ account: spender, pub: pub as never, wallet: wallet as never }, row, undefined, 1_700_000_000) };
  }
  const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Hex;
  it("Base ERC-20: spend() and the forward transfer both end with the builder code", async () => {
    const s = setup(8453, USDC);
    await s.run();
    expect(s.sent).toHaveLength(2);
    expect(s.sent[0].to).toBe(SPEND_PERMISSION_MANAGER);
    for (const t of s.sent) { expect(decoded(t.data!)?.codes).toEqual(["bc_bllid3hk"]); }
    expect(s.sent[1].to).toBe(USDC);
  });
  it("Base native: spend() is attributed, the native forward has NO data (stays a plain transfer)", async () => {
    const s = setup(8453, "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee");
    await s.run();
    expect(decoded(s.sent[0].data!)?.codes).toEqual(["bc_bllid3hk"]);
    expect(s.sent[1].data).toBeUndefined();
    expect(s.sent[1].value).toBe(5n);
  });
  it("Base Sepolia (84532): nothing is suffixed", async () => {
    const s = setup(84532, USDC);
    await s.run();
    for (const t of s.sent) expect(hasBuilderSuffix(t.data!)).toBe(false);
  });
});
