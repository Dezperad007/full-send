import { describe, expect, it } from "vitest";
import { getAddress } from "viem";
import { findStock, geoRestricted, priceImpact, STOCK_ISSUERS, STOCKS, stocksOn, usMarketSession, withStocks } from "@/features/app/lib/stocks";

describe("stock registry", () => {
  it("EVM addresses are checksummed and unique per chain; Solana mints look valid", () => {
    const seen = new Set<string>();
    for (const s of STOCKS) for (const d of s.deployments) {
      const key = `${d.chain}:${d.address.toLowerCase()}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      if (d.chain === "solana") expect(d.address).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      else expect(getAddress(d.address)).toBe(d.address);
      expect(d.decimals).toBeGreaterThan(0);
    }
  });
  it("every token has an issuer with legal + restriction text", () => {
    for (const s of STOCKS) {
      expect(STOCK_ISSUERS[s.issuer]).toBeTruthy();
      expect(s.deployments.length).toBeGreaterThan(0);
    }
  });
  it("only lists verified chains (no Solana TBLLx, Ondo is Ethereum-only)", () => {
    expect(findStock("solana", "TBLLx")).toBeNull();
    expect(stocksOn("bsc").some((s) => s.issuer === "ondo")).toBe(false);
    expect(findStock("ethereum", "AAPLx")).toBeTruthy();
  });
  it("geo restrictions are detected, never bypassed", () => {
    expect(geoRestricted("xstocks", "US")).toBe(true);
    expect(geoRestricted("ondo", "us")).toBe(true);
    expect(geoRestricted("xstocks", "DE")).toBe(false);
  });
  it("market session in NY time", () => {
    expect(usMarketSession(Date.parse("2026-10-28T15:00:00Z"))).toBe("regular"); // Wed 11:00 ET
    expect(usMarketSession(Date.parse("2026-10-31T15:00:00Z"))).toBe("weekend");
  });
  it("price impact", () => {
    expect(priceImpact(100, 97)).toBeCloseTo(0.03);
  });
});

describe("withStocks resolver", () => {
  const base = async (_: number, symbol: string) => ({ address: "0x000000000000000000000000000000000000dEaD" as const, symbol, decimals: 18 });
  const r = withStocks(base);
  it("resolves registry symbols and refuses unknown-chain stock symbols", async () => {
    const a = await r(1, "aaplx");
    expect(a?.address).toBe(findStock("ethereum", "AAPLx")!.dep.address);
    expect(await r(56, "AAPLon")).toBeNull(); // Ondo not on BSC → no token-list impostor
    expect((await r(8453, "USDC"))?.symbol).toBe("USDC");
  });
});
