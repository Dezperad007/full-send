import { describe, expect, it } from "vitest";
import { localParse, normalizeCommand } from "@/features/app/lib/intent";

describe("v3.63 offline parser", () => {
  it("normalizes common phrasings", () => {
    expect(normalizeCommand("send 10usdc to bob.eth")).toBe("send 10 usdc to bob.eth");
    expect(normalizeCommand("pay @bob 5 usdc")).toBe("pay 5 usdc to @bob");
    expect(normalizeCommand("please trade 10 usdc for eth")).toBe("swap 10 usdc for eth");
    expect(normalizeCommand("send 1 eth to 0xab12000000000000000000000000000000000001")).toContain("0xab12");
  });
  it("parses recipient-first sends", () => {
    const i = localParse("pay vitalik.eth 25 usdc on base");
    expect(i.action).toBe("send");
    expect(i.transfers[0]).toMatchObject({ token: "USDC", recipient: "vitalik.eth", chain: "base", amount: { type: "exact", value: 25 } });
  });
  it("parses glued amounts and swap synonyms", () => {
    expect(localParse("send 10usdc to @dwr").transfers[0]).toMatchObject({ token: "USDC", recipient: "@dwr" });
    const s = localParse("convert 50 usdc to eth");
    expect(s.action).toBe("swap");
    expect(s.swaps[0]).toMatchObject({ token: "USDC", toToken: "ETH" });
  });
  it("parses bridges", () => {
    const b = localParse("bridge 20 usdc from base to arbitrum");
    expect(b.action).toBe("swap");
    expect(b.swaps[0]).toMatchObject({ token: "USDC", toToken: "USDC", chain: "base", toChain: "arbitrum" });
  });
  it("treats dollars without a token as USDC, with a warning", () => {
    const d = localParse("send $10 to alice.eth");
    expect(d.transfers[0]).toMatchObject({ token: "USDC", amount: { type: "usd", value: 10 }, recipient: "alice.eth" });
    expect(d.warnings.join()).toMatch(/USDC/);
  });
  it("keeps the old shapes working", () => {
    expect(localParse("send 10 usdc to vitalik.eth on base").transfers[0]).toMatchObject({ token: "USDC", chain: "base" });
    expect(localParse("swap all dust under $5 to usdc on base").swapDust?.toToken).toBe("USDC");
    expect(localParse("hello there").action).toBe("unknown");
  });
});
