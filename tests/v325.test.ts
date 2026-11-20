import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_VAULT_PIN, parseVault, pinVault } from "@/features/app/lib/earn";

const raw = (o: Record<string, unknown> = {}) => ({ caip2: "eip155:8453", vault_address: DEFAULT_VAULT_PIN.address, name: "V", asset: { address: DEFAULT_VAULT_PIN.asset, symbol: "usdc", decimals: 6 }, user_apy: 450, ...o });

describe("v3.25 Earn vault pin", () => {
  it("accepts the pinned vault (case-insensitive)", () => {
    const v = pinVault(parseVault(raw({ vault_address: DEFAULT_VAULT_PIN.address.toUpperCase().replace("0X", "0x") })));
    expect(v.enabled).toBe(true);
  });
  it("hides Earn if upstream returns another vault, chain or asset", () => {
    expect(pinVault(parseVault(raw({ vault_address: "0x" + "1".repeat(40) }))).enabled).toBe(false);
    expect(pinVault(parseVault(raw({ caip2: "eip155:1" }))).enabled).toBe(false);
    expect(pinVault(parseVault(raw({ asset: { address: "0x" + "2".repeat(40), decimals: 6 } }))).enabled).toBe(false);
  });
  it("supports an explicit pin override", () => {
    const p = { address: "0x" + "1".repeat(40), chainId: 1, asset: "0x" + "2".repeat(40) };
    expect(pinVault(parseVault(raw({ caip2: "eip155:1", vault_address: p.address, asset: { address: p.asset, decimals: 6 } })), p).enabled).toBe(true);
  });
});

describe("v3.25 security guards", () => {
  const src = (p: string) => readFileSync(p, "utf8");
  it("earn route always applies the pin", () => expect(src("src/app/api/earn/vault/route.ts")).toMatch(/pinVault\(parseVault/));
  it("privy secret and vault id are never NEXT_PUBLIC", () => {
    expect(src("src/config/private-config.ts")).not.toMatch(/NEXT_PUBLIC_PRIVY_(APP_SECRET|EARN)/);
    expect(src("src/config/client-env.ts")).not.toMatch(/APP_SECRET|EARN_VAULT/);
  });
  it("earn approvals are exact-amount, never unlimited", () => {
    const e = src("src/features/app/components/earn-panel.tsx");
    const o = src("src/features/app/lib/earn-options.ts");
    expect(e).not.toMatch(/maxUint256/);
    expect(o).toMatch(/encodeApprove\(spender, s\.amount\)/);
    expect(o).not.toMatch(/encodeApprove\([^)]*MAX_UINT256/);
  });
  it("logo proxy memo is bounded", () => expect(src("src/app/api/logo/route.ts")).toMatch(/memo\.size > 20_000/));
});
