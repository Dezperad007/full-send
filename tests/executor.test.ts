import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  caps: { atomic: { status: "supported" } } as Record<string, unknown>,
  chainId: 8453,
  sendCalls: vi.fn(), waitForCallsStatus: vi.fn(), sendTransaction: vi.fn(), waitForTransactionReceipt: vi.fn(), switchChain: vi.fn(),
}));
vi.mock("wagmi/actions", () => ({
  getAccount: () => ({ address: "0x1111111111111111111111111111111111111111", chainId: m.chainId }),
  getCapabilities: async () => m.caps,
  sendCalls: m.sendCalls, waitForCallsStatus: m.waitForCallsStatus, sendTransaction: m.sendTransaction,
  waitForTransactionReceipt: m.waitForTransactionReceipt, switchChain: m.switchChain,
}));
import { executeBatches, planSignatures } from "@/features/app/lib/executor";
import type { ChainBatch } from "@/features/app/lib/calls";

const to = "0x2222222222222222222222222222222222222222" as const;
const batch = (n: number, kinds: ("approve" | "swap" | "transfer")[] = []): ChainBatch => ({
  chain: "base", chainId: 8453,
  calls: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, to, label: "", valueUsd: 0, kind: kinds[i] ?? "transfer" })),
});
const cfg = {} as never;
function run(b: ChainBatch[], halt = false) {
  const ups: Record<string, { status: string; error?: string }> = {};
  return executeBatches(cfg, b, { haltOnError: halt, onUpdate: (u) => (ups[u.callId] = u) }).then((r) => ({ r, ups }));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.caps = { atomic: { status: "supported" } };
  m.chainId = 8453;
  m.waitForTransactionReceipt.mockResolvedValue({ status: "success" });
});

describe("executor", () => {
  it("counts signatures: atomic=1 per chain, sequential=per call", async () => {
    expect((await planSignatures(cfg, [batch(3)])).total).toBe(1);
    m.caps = {};
    expect((await planSignatures(cfg, [batch(3)])).total).toBe(3);
  });
  it("atomic success", async () => {
    m.sendCalls.mockResolvedValue({ id: "x" });
    m.waitForCallsStatus.mockResolvedValue({ status: "success", receipts: [{ transactionHash: "0xab" }] });
    const { r } = await run([batch(2)]);
    expect(r).toMatchObject({ batched: true, ok: true, confirmations: 1 });
    expect(m.sendTransaction).not.toHaveBeenCalled();
  });
  it("rejected bundle does NOT re-prompt sequentially", async () => {
    m.sendCalls.mockRejectedValue(Object.assign(new Error("User rejected the request."), { code: 4001 }));
    const { r, ups } = await run([batch(2)]);
    expect(r.ok).toBe(false);
    expect(m.sendTransaction).not.toHaveBeenCalled();
    expect(ups.c0.error).toMatch(/Cancelled in your wallet/);
  });
  it("unsupported 5792 falls back to sequential", async () => {
    m.sendCalls.mockRejectedValue(Object.assign(new Error("Method not supported"), { code: 4200 }));
    m.sendTransaction.mockResolvedValue("0x01");
    const { r } = await run([batch(2)]);
    expect(m.sendTransaction).toHaveBeenCalledTimes(2);
    expect(r.ok).toBe(true);
  });
  it("status timeout after submit never resends (double-spend guard)", async () => {
    m.sendCalls.mockResolvedValue({ id: "x" });
    m.waitForCallsStatus.mockRejectedValue(new Error("timeout"));
    const { r, ups } = await run([batch(2)]);
    expect(m.sendTransaction).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
    expect(ups.c0.error).toMatch(/not confirmed/);
  });
  it("sequential: rejection halts the rest; approve failure halts the swap", async () => {
    m.caps = {};
    m.sendTransaction.mockRejectedValueOnce(new Error("User rejected the request."));
    let o = await run([batch(3)]);
    expect(m.sendTransaction).toHaveBeenCalledTimes(1);
    expect(o.ups.c2.error).toMatch(/Skipped/);
    vi.clearAllMocks();
    m.sendTransaction.mockResolvedValue("0x01");
    m.waitForTransactionReceipt.mockResolvedValueOnce({ status: "reverted" });
    o = await run([batch(2, ["approve", "swap"])]);
    expect(m.sendTransaction).toHaveBeenCalledTimes(1);
    expect(o.r.ok).toBe(false);
  });
  it("partial batch: one reverted transfer, others continue (send mode)", async () => {
    m.caps = {};
    m.sendTransaction.mockResolvedValue("0x01");
    m.waitForTransactionReceipt.mockResolvedValueOnce({ status: "success" }).mockResolvedValueOnce({ status: "reverted" }).mockResolvedValueOnce({ status: "success" });
    const { r, ups } = await run([batch(3)]);
    expect(r.ok).toBe(false);
    expect([ups.c0.status, ups.c1.status, ups.c2.status]).toEqual(["success", "error", "success"]);
  });
  it("chain switch: switches, and a rejected switch fails that chain only", async () => {
    m.chainId = 1;
    m.caps = {};
    m.sendTransaction.mockResolvedValue("0x01");
    m.switchChain.mockRejectedValueOnce(new Error("User rejected the request."));
    const { ups } = await run([batch(1)]);
    expect(ups.c0.error).toBe("Network switch rejected");
    expect(m.sendTransaction).not.toHaveBeenCalled();
  });
});
