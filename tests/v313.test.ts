import { describe, expect, it } from "vitest";
import { earned, parseVault } from "@/features/app/lib/earn";
import { fiatOn } from "@/features/app/privy/use-privy-methods";

const raw = { id: "v1", name: "Gauntlet USDC Prime", provider: "morpho", vault_address: "0x050cE30b927Da55177A4914EC73480238BAD56f0", asset: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "usdc", decimals: 6 }, caip2: "eip155:8453", user_apy: 512, tvl_usd: 1000, available_liquidity_usd: 500, admin_wallet_id: "secret-ish" };

describe("v3.13 earn + funding", () => {
  it("parses vault details without leaking admin fields", () => {
    const v = parseVault(raw);
    expect(v).toMatchObject({ enabled: true, chainId: 8453, apyPct: 5.12, asset: { symbol: "USDC", decimals: 6 } });
    expect(JSON.stringify(v)).not.toContain("secret-ish");
    expect(v).not.toHaveProperty("id");
  });
  it("rejects malformed or non-EVM vaults", () => {
    expect(parseVault({ ...raw, caip2: "solana:x" })).toEqual({ enabled: false, reason: "unsupported-chain" });
    expect(parseVault({ ...raw, vault_address: "nope" })).toEqual({ enabled: false, reason: "unavailable" });
    expect(parseVault(null).enabled).toBe(false);
  });
  it("computes earnings, floored at zero", () => {
    expect(earned(BigInt(850), BigInt(1000), BigInt(200))).toBe(BigInt(50));
    expect(earned(BigInt(700), BigInt(1000), BigInt(200))).toBe(BigInt(0));
  });
  it("treats funding_config methods as fiat on", () => {
    expect(fiatOn({ fiat_on_ramp_enabled: false, funding_config: { methods: ["moonpay"] } })).toBe(true);
    expect(fiatOn({ funding_config: { methods: [] } })).toBe(false);
    expect(fiatOn({})).toBe(false);
  });
});
