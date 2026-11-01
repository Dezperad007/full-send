import { describe, expect, it } from "vitest";
import { CATEGORIES, CG_PLATFORM, TW_CHAIN, isEvmAddress, isSolanaMint, logoFallbackUrl } from "@/features/app/lib/market";
import { ALL_CHAINS } from "@/features/app/lib/chains";

describe("trade catalog", () => {
  it("covers every supported chain plus Solana for logo lookups", () => {
    for (const c of ALL_CHAINS) {
      expect(CG_PLATFORM[c.key]).toBeTruthy();
      expect(c.key in TW_CHAIN).toBe(true);
    }
    expect(CG_PLATFORM.solana).toBe("solana");
  });
  it("has the requested categories", () => {
    expect(CATEGORIES.map((c) => c.id)).toEqual(expect.arrayContaining(["all", "majors", "stocks", "stablecoins", "defi", "memes", "ai", "gaming", "l2"]));
  });
  it("detects contract addresses and mints", () => {
    expect(isEvmAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")).toBe(true);
    expect(isEvmAddress("USDC")).toBe(false);
    expect(isSolanaMint("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263")).toBe(true);
    expect(isSolanaMint("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")).toBe(false);
  });
  it("logo fallback is same-origin and skips native placeholders", () => {
    expect(logoFallbackUrl("base", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")).toBe("/api/logo?c=base&a=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
    expect(logoFallbackUrl("base", "0x0000000000000000000000000000000000000000")).toBeNull();
    expect(logoFallbackUrl(undefined, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")).toBeNull();
  });
});
