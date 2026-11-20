import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeFunctionData, erc20Abi, erc4626Abi, isAddress } from "viem";
import { DEFAULT_VAULT_PIN, PIN_START_BLOCK } from "@/features/app/lib/earn";
import {
  AAVE_POOL_ABI,
  AAVE_V3_POOL_BASE,
  AAVE_V3_USDC_ATOKEN,
  MAX_UINT256,
  USDC_BASE,
  WETH_BASE,
  YIELD_OPTIONS,
  aaveApyPctFromLiquidityRate,
  buildEarnCalls,
  earnSignatureCopy,
  fmtTvlUsd,
  isAllowedEarnVault,
  morphoApyPct,
  optionByAddress,
  parseAaveReserveWords,
  parseMorphoVaults,
  startBlockFor,
  tvlUsdFromAmount,
} from "@/features/app/lib/earn-options";
import { chooseRoute } from "@/features/app/lib/executor";

const src = (p: string) => readFileSync(p, "utf8");
const OWNER = "0x1111111111111111111111111111111111111111" as const;

describe("v3.48 curated yield catalog", () => {
  it("pins verified addresses only: Base USDC/WETH, listed Morpho vaults, official Aave v3 pool and aToken", () => {
    const addrs = YIELD_OPTIONS.map((o) => o.address.toLowerCase());
    expect(new Set(addrs).size).toBe(YIELD_OPTIONS.length);
    for (const o of YIELD_OPTIONS) {
      expect(o.chainId).toBe(8453);
      expect(isAddress(o.address)).toBe(true);
      expect(isAddress(o.asset.address)).toBe(true);
      expect(o.startBlock).toBeGreaterThan(0);
    }
    const byId = Object.fromEntries(YIELD_OPTIONS.map((o) => [o.id, o]));
    expect(byId["privy-steakhouse-usdc"]?.address.toLowerCase()).toBe(DEFAULT_VAULT_PIN.address.toLowerCase());
    expect(byId["privy-steakhouse-usdc"]?.startBlock).toBe(PIN_START_BLOCK);
    expect(byId["morpho-gauntlet-usdc-prime"]?.address).toBe("0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61");
    expect(byId["morpho-steakhouse-usdc"]?.address).toBe("0xbeeF010f9cb27031ad51e3333f9aF9C6B1228183");
    expect(byId["morpho-moonwell-flagship-usdc"]?.address).toBe("0xc1256Ae5FF1cf2719D4937adb3bbCCab2E00A2Ca");
    expect(byId["morpho-moonwell-flagship-eth"]?.address).toBe("0xa0E430870c4604CcfC7B38Ca7845B1FF653D0ff1");
    expect(byId["morpho-moonwell-flagship-eth"]?.asset.address).toBe(WETH_BASE);
    expect(byId["aave-v3-usdc"]?.address).toBe(AAVE_V3_USDC_ATOKEN);
    expect(byId["aave-v3-usdc"]?.pool).toBe(AAVE_V3_POOL_BASE);
    expect(byId["aave-v3-usdc"]?.kind).toBe("aave-v3-supply");
    expect(YIELD_OPTIONS.filter((o) => o.source === "morpho" && o.asset.symbol === "USDC").map((o) => o.curator).sort()).toEqual(["Gauntlet", "Moonwell", "Steakhouse"]);
    expect(YIELD_OPTIONS.every((o) => o.asset.address === USDC_BASE || o.asset.address === WETH_BASE)).toBe(true);
  });

  it("history allowlist is ERC-4626 vaults only — not the Aave aToken or an unknown address", () => {
    expect(isAllowedEarnVault(DEFAULT_VAULT_PIN.address)).toBe(true);
    expect(isAllowedEarnVault("0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61")).toBe(true);
    expect(isAllowedEarnVault(AAVE_V3_USDC_ATOKEN)).toBe(false);
    expect(isAllowedEarnVault(AAVE_V3_POOL_BASE)).toBe(false);
    expect(isAllowedEarnVault("0x0000000000000000000000000000000000000000")).toBe(false);
    expect(startBlockFor("0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61")).toBe(15_327_791);
    expect(startBlockFor(DEFAULT_VAULT_PIN.address)).toBe(PIN_START_BLOCK);
    expect(startBlockFor("0x" + "ab".repeat(20))).toBe(0);
    expect(optionByAddress("0xBEEF010F9CB27031AD51E3333F9AF9C6B1228183")?.id).toBe("morpho-steakhouse-usdc");
  });
});

describe("live rate parsers (graceful dashes)", () => {
  it("maps Morpho netApy fractions to percent and ignores junk", () => {
    expect(morphoApyPct(0.09263638993542932)).toBeCloseTo(9.2636, 3);
    expect(morphoApyPct(0)).toBe(0);
    expect(morphoApyPct(2.1)).toBeNull(); // 210% is not a trustworthy fraction
    expect(morphoApyPct(-0.01)).toBeNull();
    expect(morphoApyPct(undefined)).toBeNull();
    const parsed = parseMorphoVaults({
      data: { vaults: { items: [
        { address: "0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61", state: { netApy: 0.09, totalAssetsUsd: 1000 } },
        { address: "nope", state: { netApy: 0.1, totalAssetsUsd: 1 } },
        { address: "0xbeeF010f9cb27031ad51e3333f9aF9C6B1228183", state: { netApy: 1338, totalAssetsUsd: 99 } },
      ] } },
    });
    expect(parsed["0xee8f4ec5672f09119b96ab6fb59c27e1b7e44b61"]).toEqual({ apyPct: 9, tvlUsd: 1000 });
    expect(parsed["0xbeef010f9cb27031ad51e3333f9af9c6b1228183"]?.apyPct).toBeNull();
    expect(parseMorphoVaults({ errors: ["nope"] })).toEqual({});
    expect(parseMorphoVaults(null)).toEqual({});
  });

  it("computes Aave APY from a real Base USDC liquidityRate (ray) and decodes reserve words", () => {
    const rate = 78907540266527817281435411n; // observed on Base USDC reserve, 2026-11-19
    const apy = aaveApyPctFromLiquidityRate(rate);
    expect(apy).toBeGreaterThan(8.1);
    expect(apy).toBeLessThan(8.3);
    expect(aaveApyPctFromLiquidityRate(0n)).toBe(0);
    expect(aaveApyPctFromLiquidityRate(-1n)).toBeNull();
    const words = [0n, 0n, 178_453_910_570501n, 0n, 0n, rate];
    const parsed = parseAaveReserveWords(words)!;
    expect(parsed.liquidityRate).toBe(rate);
    expect(tvlUsdFromAmount(parsed.totalAToken, 6, 1)).toBeCloseTo(178_453_910.570501, 5);
    expect(parseAaveReserveWords([1n, 2n])).toBeNull();
  });

  it("formats TVL compactly and dashes unknowns", () => {
    expect(fmtTvlUsd(396_645_246)).toBe("$396.6M");
    expect(fmtTvlUsd(2_462_735)).toBe("$2.5M");
    expect(fmtTvlUsd(880)).toBe("$880");
    expect(fmtTvlUsd(null)).toBe("—");
  });
});

describe("deposit / withdraw calls and signature honesty", () => {
  const vault = YIELD_OPTIONS.find((o) => o.id === "morpho-gauntlet-usdc-prime")!;
  const aave = YIELD_OPTIONS.find((o) => o.id === "aave-v3-usdc")!;

  it("adds an approve only when allowance is short, then ERC-4626 deposit", () => {
    const need = buildEarnCalls({ option: vault, mode: "deposit", amount: 1_000_000n, owner: OWNER, allowance: 0n, shares: 0n, inVault: 0n });
    expect(need.ok).toBe(true);
    if (!need.ok) return;
    expect(need.calls.map((c) => c.kind)).toEqual(["approve", "deposit"]);
    const appr = decodeFunctionData({ abi: erc20Abi, data: need.calls[0]!.data! });
    expect(appr.functionName).toBe("approve");
    expect(appr.args).toEqual([vault.address, 1_000_000n]);
    const dep = decodeFunctionData({ abi: erc4626Abi, data: need.calls[1]!.data! });
    expect(dep.functionName).toBe("deposit");
    expect(dep.args).toEqual([1_000_000n, OWNER]);
    const enough = buildEarnCalls({ option: vault, mode: "deposit", amount: 1_000_000n, owner: OWNER, allowance: 1_000_000n, shares: 0n, inVault: 0n });
    expect(enough.ok && enough.calls.map((c) => c.kind)).toEqual(["deposit"]);
  });

  it("redeems all shares on a full ERC-4626 withdrawal and withdraws a partial amount as assets", () => {
    const all = buildEarnCalls({ option: vault, mode: "withdraw", amount: 5_000_000n, owner: OWNER, allowance: 0n, shares: 99n, inVault: 5_000_000n });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    const d = decodeFunctionData({ abi: erc4626Abi, data: all.calls[0]!.data! });
    expect(d.functionName).toBe("redeem");
    expect(d.args).toEqual([99n, OWNER, OWNER]);
    const part = buildEarnCalls({ option: vault, mode: "withdraw", amount: 1_000_000n, owner: OWNER, allowance: 0n, shares: 99n, inVault: 5_000_000n });
    expect(part.ok).toBe(true);
    if (!part.ok) return;
    const w = decodeFunctionData({ abi: erc4626Abi, data: part.calls[0]!.data! });
    expect(w.functionName).toBe("withdraw");
    expect(w.args).toEqual([1_000_000n, OWNER, OWNER]);
    expect(buildEarnCalls({ option: vault, mode: "withdraw", amount: 9n, owner: OWNER, allowance: 0n, shares: 1n, inVault: 5n }).ok).toBe(false);
    expect(buildEarnCalls({ option: vault, mode: "deposit", amount: 0n, owner: OWNER, allowance: 0n, shares: 0n, inVault: 0n }).ok).toBe(false);
  });

  it("encodes Aave v3 supply (referral 0) and a max-uint withdraw for a full exit", () => {
    const dep = buildEarnCalls({ option: aave, mode: "deposit", amount: 2_000_000n, owner: OWNER, allowance: 0n, inVault: 0n });
    expect(dep.ok).toBe(true);
    if (!dep.ok) return;
    expect(dep.calls[0]!.to).toBe(USDC_BASE);
    expect(dep.calls[1]!.to).toBe(AAVE_V3_POOL_BASE);
    const appr = decodeFunctionData({ abi: erc20Abi, data: dep.calls[0]!.data! });
    expect(appr.args).toEqual([AAVE_V3_POOL_BASE, 2_000_000n]);
    const s = decodeFunctionData({ abi: AAVE_POOL_ABI, data: dep.calls[1]!.data! });
    expect(s.functionName).toBe("supply");
    expect(s.args).toEqual([USDC_BASE, 2_000_000n, OWNER, 0]);
    const all = buildEarnCalls({ option: aave, mode: "withdraw", amount: 7n, owner: OWNER, allowance: 0n, inVault: 7n });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    const w = decodeFunctionData({ abi: AAVE_POOL_ABI, data: all.calls[0]!.data! });
    expect(w.functionName).toBe("withdraw");
    expect(w.args).toEqual([USDC_BASE, MAX_UINT256, OWNER]);
  });

  it("approve+deposit is 1 signature only when the wallet is smart or atomic — otherwise honest multi-prompt copy", () => {
    const built = buildEarnCalls({ option: vault, mode: "deposit", amount: 1n, owner: OWNER, allowance: 0n, shares: 0n, inVault: 0n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const caps = { atomic: false, paymaster: false, batch: true };
    expect(chooseRoute({ smart: false, caps: { ...caps, atomic: true }, calls: built.calls, multicall: false })).toMatchObject({ mode: "atomic", signatures: 1 });
    expect(chooseRoute({ smart: true, caps, calls: built.calls, multicall: false })).toMatchObject({ mode: "smart", signatures: 1 });
    // batch-but-not-atomic must not combine a dependent approve → deposit
    expect(chooseRoute({ smart: false, caps, calls: built.calls, multicall: false })).toMatchObject({ mode: "sequential", signatures: 2 });
    expect(earnSignatureCopy(1, "deposit", true)).toMatch(/once/i);
    expect(earnSignatureCopy(2, "deposit", true)).toMatch(/2 times/i);
  });
});

describe("routes, panel and terms stay safe", () => {
  it("options route is public, guarded, caches, and never invents addresses or prints secrets", () => {
    const r = src("src/app/api/earn/options/route.ts");
    expect(r).toMatch(/guard\(req, "earn-options"/);
    expect(r).toMatch(/YIELD_OPTIONS\.map/);
    expect(r).toMatch(/parseMorphoVaults/);
    expect(r).toMatch(/aaveApyPctFromLiquidityRate/);
    expect(r).toMatch(/pinVault\(parseVault/);
    expect(r).toMatch(/s-maxage=120/);
    expect(r).not.toMatch(/console\.(log|info|debug).*privy/i);
    expect(r).not.toMatch(/privyAppSecret\)/);
  });

  it("history still defaults to the pinned vault and rejects anything not in the ERC-4626 allowlist", () => {
    const r = src("src/app/api/earn/history/route.ts");
    expect(r).toMatch(/guard\(req, "earn-history"/);
    expect(r).toMatch(/isAllowedEarnVault/);
    expect(r).toMatch(/unknown vault/);
    expect(r).toMatch(/asked \|\| p\.address/);
    expect(r.indexOf("scanEarnFlows(")).toBeGreaterThan(0);
    expect(r.indexOf("scanEarnFlows(")).toBeLessThan(r.indexOf("earnLogsUrl("));
  });

  it("the original Privy vault route is still pinned", () => {
    expect(src("src/app/api/earn/vault/route.ts")).toMatch(/pinVault\(parseVault/);
  });

  it("Earn panel is a picker that uses executeBatches after a confirm, and never auto-sends", () => {
    const r = src("src/features/app/components/earn-panel.tsx");
    expect(r).toMatch(/\/api\/earn\/options/);
    expect(r).toMatch(/role="listbox"/);
    expect(r).toMatch(/executeBatches/);
    expect(r).toMatch(/chooseRoute/);
    expect(r).toMatch(/earnSignatureCopy/);
    expect(r).toMatch(/await confirm\(/);
    expect(r).toMatch(/I understand/);
    expect(r).toMatch(/Review deposit/);
    expect(r).not.toMatch(/sendTransactionAsync/);
    expect(r).not.toMatch(/\[role=dialog\]/);
    expect(src("src/features/app/mini-app.tsx")).toMatch(/EarnPanel/);
  });

  it("terms distinguish the Privy performance fee from direct Morpho/Aave deposits", () => {
    const r = src("src/app/terms/page.tsx");
    expect(r).toMatch(/Morpho vaults and Aave v3/);
    expect(r).toMatch(/Direct deposits to Morpho or Aave do not include an app performance fee/);
    expect(r).toMatch(/review and confirm every deposit or withdrawal/);
  });
});
