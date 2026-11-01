import { describe, expect, it } from "vitest";
import { decodeFunctionData, hashTypedData, recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { checkPermit, encodePermit2Call, permit2ProxyAbi, PERMIT2, PERMIT2_PROXY, permitDeadline, permitTypedData, type Permit2Leg } from "@/features/app/lib/permit2";
import { analyzeCalls } from "@/features/app/lib/simulate";

// anvil default test key #0 — public, never holds real funds
const acct = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const now = 1_800_000_000_000;
const leg: Permit2Leg = { chainId: 8453, token: USDC, amount: 1_000_000n, deadline: BigInt(now / 1000 + 600), diamondCalldata: "0x12345678abcd" };

describe("permit2", () => {
  it("deadline is min(quote expiry, 30 min)", () => {
    expect(permitDeadline(now, now + 60_000)).toBe(BigInt(now / 1000 + 60));
    expect(permitDeadline(now, now + 3_600_000)).toBe(BigInt(now / 1000 + 1800));
    expect(permitDeadline(now, null)).toBe(BigInt(now / 1000 + 1800));
  });
  it("checkPermit enforces exact amount, token, expiry", () => {
    expect(checkPermit(leg, { token: USDC, amount: 1_000_000n }, now)).toBeNull();
    expect(checkPermit(leg, { token: USDC, amount: 999_999n }, now)).toMatch(/exactly/);
    expect(checkPermit(leg, { token: PERMIT2[8453], amount: 1_000_000n }, now)).toMatch(/mismatch/);
    expect(checkPermit(leg, { token: USDC, amount: 1_000_000n }, now + 601_000)).toMatch(/expired/);
    expect(checkPermit({ ...leg, deadline: BigInt(now / 1000 + 4000) }, { token: USDC, amount: 1_000_000n }, now)).toMatch(/too far/);
    expect(checkPermit({ ...leg, chainId: 999 }, { token: USDC, amount: 1_000_000n }, now)).toMatch(/available/);
  });
  it("typed data binds the proxy as spender and signs/recovers", async () => {
    const td = permitTypedData(leg, 7n);
    expect(td.message.spender).toBe(PERMIT2_PROXY[8453]);
    expect(td.domain.verifyingContract).toBe(PERMIT2[8453]);
    const sig = await acct.signTypedData(td);
    expect(await recoverTypedDataAddress({ ...td, signature: sig })).toBe(acct.address);
    expect(hashTypedData(td)).toMatch(/^0x[0-9a-f]{64}$/);
    const data = encodePermit2Call(leg, 7n, sig);
    const d = decodeFunctionData({ abi: permit2ProxyAbi, data });
    expect(d.functionName).toBe("callDiamondWithPermit2");
    const [cd, permit] = d.args as unknown as [string, { permitted: { amount: bigint }; nonce: bigint }];
    expect(cd).toBe(leg.diamondCalldata);
    expect(permit.permitted.amount).toBe(1_000_000n);
    expect(permit.nonce).toBe(7n);
  });
  it("risk analysis: Permit2 approve + proxy route recognised, unknown proxy blocked", () => {
    const approve = "0x095ea7b3" + PERMIT2[8453].slice(2).toLowerCase().padStart(64, "0") + "f".repeat(64);
    const flags = analyzeCalls(8453, [
      { id: "a", to: USDC, data: approve as `0x${string}`, label: "a", valueUsd: 0, kind: "approve" },
      { id: "s", to: PERMIT2_PROXY[8453], label: "s", valueUsd: 1, kind: "swap", permit2: leg },
    ], acct.address);
    expect(flags.map((f) => f.code)).toEqual(["permit2-once", "permit2-sig"]);
    const bad = analyzeCalls(8453, [{ id: "s", to: USDC, label: "s", valueUsd: 1, kind: "swap", permit2: leg }], acct.address);
    expect(bad.some((f) => f.level === "block")).toBe(true);
  });
});
