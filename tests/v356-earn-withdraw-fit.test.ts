import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeFunctionData, erc4626Abi } from "viem";
import {
  AAVE_POOL_ABI,
  MAX_UINT256,
  USDC_BASE,
  YIELD_OPTIONS,
  buildEarnCalls,
  fmtEarnAmount,
} from "@/features/app/lib/earn-options";

const src = (p: string) => readFileSync(p, "utf8");
const OWNER = "0x1111111111111111111111111111111111111111" as const;
const vault = YIELD_OPTIONS.find((o) => o.kind === "erc4626")!;
const aave = YIELD_OPTIONS.find((o) => o.kind === "aave-v3-supply")!;

describe("v3.56: withdraw earned / all, and text fit", () => {
  it("formats display amounts to 4 fraction digits without grouping", () => {
    expect(fmtEarnAmount(1_002_467n, 6)).toBe("1.0025");
    expect(fmtEarnAmount(1_000_000n, 6)).toBe("1");
    expect(fmtEarnAmount(250_000n, 6)).toBe("0.25");
    expect(fmtEarnAmount(1_000_000_000_000n, 6)).toBe("1000000");
    // 18-decimal amounts must not go through Number() (precision loss past 2^53)
    expect(fmtEarnAmount(1_000_000_000_000_000_000n, 18)).toBe("1");
    expect(fmtEarnAmount(1_500_000_000_000_000n, 18)).toBe("0.0015");
  });

  it("All uses redeem(all shares) or Aave max-uint even if the displayed amount wouldn't match inVault exactly", () => {
    const erc = buildEarnCalls({ option: vault, mode: "withdraw", amount: 1_002_500n, owner: OWNER, allowance: 0n, shares: 42n, inVault: 1_002_467n, all: true });
    expect(erc.ok).toBe(true);
    if (!erc.ok) return;
    const d = decodeFunctionData({ abi: erc4626Abi, data: erc.calls[0]!.data! });
    expect(d.functionName).toBe("redeem");
    expect(d.args).toEqual([42n, OWNER, OWNER]);

    const av = buildEarnCalls({ option: aave, mode: "withdraw", amount: 1n, owner: OWNER, allowance: 0n, inVault: 7n, all: true });
    expect(av.ok).toBe(true);
    if (!av.ok) return;
    const w = decodeFunctionData({ abi: AAVE_POOL_ABI, data: av.calls[0]!.data! });
    expect(w.functionName).toBe("withdraw");
    expect(w.args).toEqual([USDC_BASE, MAX_UINT256, OWNER]);
  });

  it("a partial / earned withdrawal still uses withdraw(assets), not a full exit", () => {
    const part = buildEarnCalls({ option: vault, mode: "withdraw", amount: 1_300n, owner: OWNER, allowance: 0n, shares: 42n, inVault: 1_002_467n, all: false });
    expect(part.ok).toBe(true);
    if (!part.ok) return;
    const d = decodeFunctionData({ abi: erc4626Abi, data: part.calls[0]!.data! });
    expect(d.functionName).toBe("withdraw");
    expect(d.args).toEqual([1_300n, OWNER, OWNER]);
  });

  it("the Earn panel has Earned and All chips, and review copy names the mode", () => {
    const panel = src("src/features/app/components/earn-panel.tsx");
    expect(panel).toMatch(/data-testid="earn-earned-chip"/);
    expect(panel).toMatch(/data-testid="earn-all"/);
    expect(panel).toMatch(/Withdraw all /);
    expect(panel).toMatch(/Withdraw earned /);
    expect(panel).toMatch(/earned can't be withdrawn on its own|earned can’t be withdrawn on its own/);
    expect(panel).toMatch(/whole position/);
    expect(panel).not.toMatch(/data-testid="earn-max".*inVault/);
  });

  it("the crew edit form stacks and can shrink so Save changes isn't clipped", () => {
    const contacts = src("src/features/app/components/history-contacts.tsx");
    expect(contacts).toMatch(/grid min-w-0 grid-cols-1 gap-2/);
    expect(contacts).toMatch(/Save changes/);
    expect(contacts).toMatch(/whitespace-normal/);
    expect(contacts).not.toMatch(/grid grid-cols-2 gap-2/);
    const ui = src("src/features/app/components/ui.tsx");
    expect(ui).toMatch(/si-panel min-w-0 max-w-full/);
    expect(ui).toMatch(/tracking-\[0\.06em\]/);
    const app = src("src/features/app/mini-app.tsx");
    expect(app).toMatch(/hidden min-w-0 space-y-3 lg:block/);
  });
});
