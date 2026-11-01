import { describe, expect, it } from "vitest";
import { isRequestable } from "@/features/app/lib/risk";
import { tzGeneric } from "@/features/app/lib/schedule";

type A = Parameters<typeof isRequestable>[0];
const base = { symbol: "USDC", name: "USD Coin", chainId: 8453, contractAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", isNative: false, priceUsd: 1, balanceNum: 10 } as A;

describe("v3.10 request-link currencies", () => {
  it("keeps real priced coins and native ETH", () => {
    expect(isRequestable(base)).toBe(true);
    expect(isRequestable({ ...base, symbol: "ETH", name: "Ether", contractAddress: null, isNative: true, priceUsd: 0 } as A)).toBe(true);
  });
  it("drops unpriced spam and impostors", () => {
    expect(isRequestable({ ...base, symbol: "MYSTERY", name: "Mystery", contractAddress: "0x1111111111111111111111111111111111111111", priceUsd: 0 } as A)).toBe(false);
    expect(isRequestable({ ...base, symbol: "UЅDC", contractAddress: "0x1234567890123456789012345678901234567890" } as A)).toBe(false);
  });
});

describe("v3.10 zone labels", () => {
  it("Eastern shows ET, UTC stays UTC", () => {
    expect(tzGeneric("America/New_York")).toBe("ET");
    expect(tzGeneric("UTC")).toBe("UTC");
  });
});
