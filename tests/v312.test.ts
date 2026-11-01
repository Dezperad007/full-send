import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(`src/features/app/${p}`, "utf8");

describe("v3.12 fund wallet + privy", () => {
  it("button label is exactly 'Fund wallet'", () => {
    expect(src("components/fund-wallet.tsx")).toMatch(/aria-hidden \/> Fund wallet\n/);
  });
  it("placed in empty state, assets header and account menu", () => {
    expect(src("components/portfolio.tsx").match(/<FundWalletButton/g)?.length).toBe(2);
    expect(src("components/onboarding.tsx")).toMatch(/<FundWalletButton[\s\S]*<FundWalletButton/);
  });
  it("on-ramp defaults to Base and is gated on the dashboard flag", () => {
    const s = src("privy/privy-stack.tsx");
    expect(s).toMatch(/chain: base/);
    expect(src("privy/use-privy-methods.ts")).toContain("fiat_on_ramp_enabled === true");
  });
  it("always offers the free Receive fallback", () => {
    expect(src("components/fund-wallet.tsx")).toContain("<ReceiveCard");
  });
});
