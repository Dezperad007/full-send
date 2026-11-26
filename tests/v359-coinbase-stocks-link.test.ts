import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { allStocksRestricted, COINBASE_STOCKS_URL, isUsViewer } from "@/features/app/lib/stocks";

describe("v3.59 Coinbase stocks link-out (US only)", () => {
  it("uses the same geo signal as the buy block, but only for US — not Canada", () => {
    expect(isUsViewer("US")).toBe(true);
    expect(isUsViewer("us")).toBe(true);
    expect(isUsViewer("CA")).toBe(false);
    expect(isUsViewer("DE")).toBe(false);
    expect(isUsViewer(null)).toBe(false);
    expect(isUsViewer(undefined)).toBe(false);
    expect(allStocksRestricted("US")).toBe(true);
    expect(allStocksRestricted("CA")).toBe(true);
  });

  it("is a compact external link with a not-affiliated note", () => {
    expect(COINBASE_STOCKS_URL).toBe("https://www.coinbase.com/stocks");
    const src = readFileSync("src/features/app/components/stock-picker.tsx", "utf8");
    expect(src).toMatch(/href=\{COINBASE_STOCKS_URL\}/);
    expect(src).toMatch(/target="_blank"/);
    expect(src).toMatch(/rel="noopener noreferrer"/);
    expect(src).toMatch(/Trade stocks on Coinbase/);
    expect(src).toMatch(/Opens an external site\. Full Send isn&apos;t affiliated\./);
    expect(src).toMatch(/if \(!isUsViewer\(country\)\) return null/);
    expect(src).toMatch(/<CoinbaseStocksLink country=\{info\?\.country\} \/>/);
    const trade = readFileSync("src/features/app/components/trade-page.tsx", "utf8");
    expect(trade).toMatch(/<CoinbaseStocksLink country=\{stocksInfo\.data\?\.country\} \/>/);
  });
});
