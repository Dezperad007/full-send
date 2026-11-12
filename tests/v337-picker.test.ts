import { describe, expect, it } from "vitest";
import { pickWarning, type PickedToken } from "@/features/app/components/token-picker";
import { hitNote } from "@/features/app/hooks/use-token-search";

const base: PickedToken = { chain: "base", address: "0x28736C8aA1a0C5c1C4b5F3A8Bb0D1e6C0F8F3B7" as `0x${string}`, symbol: "bushidotoadz7", decimals: 18, logoURI: null, priceUSD: 0.004 };

describe("v3.37 picked-token chip: warnings stay visible, never block", () => {
  it("unverified / low-liquidity tokens get a visible warning", () => {
    expect(pickWarning({ ...base, flags: ["unverified", "low-liquidity"] })).toMatch(/Unverified token/);
    expect(pickWarning({ ...base, flags: ["low-liquidity"] })).toMatch(/Low-liquidity/);
  });
  it("look-alikes are called out first", () => {
    expect(pickWarning({ ...base, flags: ["unverified", "look-alike"] })).toMatch(/Look-alike/);
  });
  it("a token with no price says so; a clean, priced token has no warning", () => {
    expect(pickWarning({ ...base, priceUSD: undefined })).toMatch(/No price/);
    expect(pickWarning({ ...base, flags: [] })).toBeNull();
  });
  it("the search-row note still reports the same token as unverified with its liquidity", () => {
    const n = hitNote({ chain: "base", address: base.address, symbol: "x", name: "x", decimals: 18, logoURI: null, priceUSD: 0.004, liquidityUsd: 808, flags: ["unverified"] });
    expect(n?.text).toBe("unverified · liq $808");
  });
});
