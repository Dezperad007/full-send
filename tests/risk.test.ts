import { describe, expect, it } from "vitest";
import { isScam, priceRisks, tokenRisks } from "@/features/app/lib/risk";
const t = (o: object) => ({ symbol: "USDC", name: "USD Coin", chainId: 8453, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", isNative: false, priceUsd: 1, balanceNum: 5, ...o }) as Parameters<typeof tokenRisks>[0];
describe("risk flags", () => {
  it("real USDC is clean", () => expect(tokenRisks(t({}))).toEqual([]));
  it("fake USDC / lures / homoglyphs", () => {
    expect(isScam(t({ contractAddress: "0x1234567890123456789012345678901234567890" }))).toBe(true);
    expect(isScam(t({ symbol: "VISIT", name: "Claim at usdc-rewards.xyz", contractAddress: "0x1234567890123456789012345678901234567890" }))).toBe(true);
    expect(tokenRisks(t({ symbol: "UЅDC", contractAddress: "0x1234567890123456789012345678901234567890" }))[0]!.code).toBe("token-homoglyph");
    expect(tokenRisks(t({ symbol: "PEPE", name: "Pepe", priceUsd: 0 }))[0]!.code).toBe("token-unpriced");
  });
  it("bad prices", () => {
    const r = (fromUsd: number, toUsd: number) => priceRisks([{ id: "x", label: "ETH→USDC", fromUsd, toUsd }]).map((f) => f.level);
    expect(r(100, 99)).toEqual([]);
    expect(r(100, 95)).toEqual(["warn"]);
    expect(r(100, 80)).toEqual(["block"]);
    expect(r(0, 5)).toEqual(["info"]);
  });
});
