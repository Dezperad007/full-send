import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { decodeFunctionData, erc20Abi } from "viem";
import { dcaExpiresAt, intervalMs, MAX_DCA_SECONDS, routeDca } from "@/features/app/lib/dca";
import { buildTokenTransfer, buildUsdcTransfer, fastDcaLead, planTotalHuman, planTotalUnits } from "@/features/app/lib/dca-fund";
import { usdcOn } from "@/features/app/lib/usdc";
import { embeddedEthereumAddressFromPrivyUser } from "@/lib/server/privy-wallet";
import { memoryDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import type { PrivyWalletClient } from "@/lib/server/privy-wallet";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const WETH = "0x4200000000000000000000000000000000000006" as const;
const EXTERNAL = "0x1111111111111111111111111111111111111111" as const;
const EMBEDDED = "0x2222222222222222222222222222222222222222" as const;

const baseRoute = {
  chainId: 8453,
  freq: "1h" as const,
  sellSymbol: "USDC",
  buySymbol: "WETH",
  sellToken: USDC,
  buyToken: WETH,
  sliceUsd: 25,
  maxRuns: 8,
  privyEmbedded: true,
  privyFastReady: true,
};

describe("1-minute routing", () => {
  it("still routes 1-minute plans to Fast DCA when a Full Send wallet exists", () => {
    expect(routeDca({ ...baseRoute, freq: "1m" }).engine).toBe("privy");
  });
  it("leads blocked 1-minute plans with the Full Send wallet reason, then the CoW note", () => {
    const r = routeDca({ ...baseRoute, freq: "1m", privyEmbedded: false });
    expect(r.engine).toBeNull();
    expect(r.reasons[0]).toBe("1-minute buys run from your Full Send wallet. Add USDC to it to start.");
    expect(r.reasons.at(-1)).toBe("CoW TWAP starts at 5-minute intervals.");
    expect(r.reasons.findIndex((x) => x.includes("Full Send wallet"))).toBeLessThan(r.reasons.findIndex((x) => x.includes("5-minute")));
  });
});

describe("1-minute messaging order", () => {
  it("puts the add-USDC action ahead of the CoW 5-minute note", () => {
    const blocked = fastDcaLead({
      freq: "1m",
      engine: "privy",
      privyEmbedded: true,
      privyFastReady: true,
      needsUsdc: true,
      cowBlockers: ["CoW TWAP starts at 5-minute intervals."],
      privyBlockers: [],
    });
    expect(blocked.lead).toBe("1-minute buys use your Full Send wallet.");
    expect(blocked.why).toMatch(/Add USDC to it to start/);
    expect(blocked.action).toBe("add-usdc");
    expect(blocked.secondary[0]).toBe("CoW TWAP starts at 5-minute intervals.");
    expect(blocked.why!.indexOf("Add USDC")).toBeLessThan(blocked.why!.indexOf("5-minute"));
  });
  it("asks to create the Full Send wallet before mentioning CoW", () => {
    const lead = fastDcaLead({
      freq: "1m",
      engine: null,
      privyEmbedded: false,
      privyFastReady: true,
      creatingWallet: true,
      cowBlockers: ["CoW TWAP starts at 5-minute intervals."],
      privyBlockers: ["Fast DCA needs your Full Send wallet."],
    });
    expect(lead.lead).toMatch(/Full Send wallet/);
    expect(lead.action).toBe("create-wallet");
    expect(lead.why).toMatch(/5-minute/);
    expect(lead.secondary[0]).toMatch(/5-minute/);
  });
  it("does not lead hourly CoW plans with Fast DCA funding copy", () => {
    expect(fastDcaLead({
      freq: "1h", engine: "cow", privyEmbedded: false, privyFastReady: true,
      cowBlockers: [], privyBlockers: [],
    }).lead).toBeNull();
  });
  it("keeps Fast DCA funding UI off the default hourly CoW form", () => {
    const panel = readFileSync("src/features/app/components/dca-panel.tsx", "utf8");
    expect(panel).toMatch(/usesFullSendWallet && fastCase/);
    expect(panel).toMatch(/Why\?/);
    expect(panel).not.toMatch(/DcaFundCard/);
  });
});

describe("transfer-amount building", () => {
  it("uses plan total = amount per buy × buys, in exact USDC units", () => {
    expect(planTotalUnits("10", 6, 8)).toBe(80_000_000n);
    expect(planTotalHuman("10", 6, 8)).toBe("80");
    expect(planTotalUnits("1.5", 6, 3)).toBe(4_500_000n);
  });
  it("uses 6 USDC decimals on Base and 18 on BNB Chain", () => {
    expect(usdcOn(8453)?.decimals).toBe(6);
    expect(usdcOn(56)?.decimals).toBe(18);
    const base = buildUsdcTransfer({ chainId: 8453, to: EMBEDDED, amount: "80" });
    const bsc = buildUsdcTransfer({ chainId: 56, to: EMBEDDED, amount: "80" });
    expect("error" in base).toBe(false);
    expect("error" in bsc).toBe(false);
    if ("error" in base || "error" in bsc) return;
    expect(base.amount).toBe(80_000_000n);
    expect(bsc.amount).toBe(80n * 10n ** 18n);
    expect(base.token.toLowerCase()).toBe(USDC.toLowerCase());
    const decoded = decodeFunctionData({ abi: erc20Abi, data: base.data });
    expect(decoded.functionName).toBe("transfer");
    expect(decoded.args?.[0]).toBe(EMBEDDED);
    expect(decoded.args?.[1]).toBe(80_000_000n);
  });
  it("builds an exact ERC-20 transfer for any Full Send wallet token", () => {
    const t = buildTokenTransfer({ token: WETH, to: EXTERNAL, amount: "0.5", decimals: 18 });
    expect("error" in t).toBe(false);
    if ("error" in t) return;
    expect(t.amount).toBe(5n * 10n ** 17n);
    expect(decodeFunctionData({ abi: erc20Abi, data: t.data }).functionName).toBe("transfer");
  });
});

describe("expiry math", () => {
  const now = 1_700_000_000_000;
  it("sizes sub-daily plans from cadence × buys, not days per run", () => {
    const oneMin = dcaExpiresAt("1m", 8, now);
    expect(oneMin).toBe(now + 8 * intervalMs("1m") + 60 * 60_000);
    expect(oneMin - now).toBeLessThan(2 * 86_400_000);
    const hourly = dcaExpiresAt("1h", 8, now);
    expect(hourly).toBe(now + 8 * intervalMs("1h") + intervalMs("1h"));
    expect(hourly - now).toBeLessThan(2 * 86_400_000);
  });
  it("keeps daily and weekly plans on a day-scale window", () => {
    expect(dcaExpiresAt("daily", 8, now)).toBe(now + 8 * 86_400_000 + 86_400_000);
    expect(dcaExpiresAt("weekly", 8, now)).toBe(now + 8 * 7 * 86_400_000 + 86_400_000);
  });
  it("never exceeds the existing 1-year cap", () => {
    const far = dcaExpiresAt("daily", 500, now);
    expect(far).toBe(now + MAX_DCA_SECONDS * 1000);
    expect(dcaExpiresAt("1m", 10_000, now)).toBeLessThanOrEqual(now + MAX_DCA_SECONDS * 1000);
  });
});

describe("embedded wallet lookup", () => {
  it("reads the Privy embedded Ethereum wallet from a user object", () => {
    expect(embeddedEthereumAddressFromPrivyUser({
      linked_accounts: [
        { type: "wallet", address: EXTERNAL, chain_type: "ethereum", wallet_client_type: "coinbase_wallet" },
        { type: "wallet", address: EMBEDDED, chain_type: "ethereum", wallet_client_type: "privy" },
      ],
    })).toBe(EMBEDDED);
  });
});

describe("Fast DCA runner spend wallet", () => {
  it("quotes and spends from the Full Send wallet when the plan owner is an external wallet", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    await store.insert({
      id: "44444444-4444-4444-8444-444444444444", owner: EXTERNAL, engine: "privy", chainId: 8453,
      sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
      amount: "5000000", freq: "1m", maxRuns: 3, capAmount: "15000000", slippageBps: 50, minBuyAmount: "1",
      expiresAt: now + 86400_000, nextRunAt: now - 1, delegated: true,
    });
    const owners: string[] = [];
    const privy: PrivyWalletClient = {
      configured: true, missing: [],
      lookupWalletId: async (a) => (a.toLowerCase() === EMBEDDED ? "wallet_embedded" : null),
      resolveSpendWallet: async (owner) => (owner.toLowerCase() === EXTERNAL ? { walletId: "wallet_embedded", address: EMBEDDED } : null),
      sendTransaction: async () => ({ hash: ("0x" + "11".repeat(32)) as `0x${string}` }),
    };
    const report = await runDueDca(store, now, {
      privy,
      quote: async (p) => {
        owners.push(p.owner);
        return { to: LIFI_DIAMOND[8453], data: "0xdeadbeef", value: 0n, approvalAddress: LIFI_DIAMOND[8453], toAmount: 10n, toAmountMin: 9n };
      },
      allowance: async (_c, _t, owner) => { owners.push(owner); return 10n ** 18n; },
    });
    expect(report[0]?.outcome).toBe("executed");
    expect(owners.every((o) => o.toLowerCase() === EMBEDDED)).toBe(true);
  });
});

describe("ops constraints", () => {
  it("creates a Full Send wallet for every signed-in user and does not defer Privy", () => {
    const stack = readFileSync("src/features/app/privy/privy-stack.tsx", "utf8");
    const host = readFileSync("src/features/app/lib/host-quick.ts", "utf8");
    const panel = readFileSync("src/features/app/components/dca-panel.tsx", "utf8");
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(stack).toMatch(/createOnLogin: "all-users"/);
    expect(stack).toMatch(/createWallet/);
    expect(stack).toMatch(/showWalletUIs: true/);
    expect(host).toMatch(/return typeof window !== "undefined"/);
    expect(panel).toMatch(/dcaExpiresAt/);
    expect(panel).toMatch(/Add USDC/);
    expect(readFileSync("src/features/app/components/dca-fund.tsx", "utf8")).toMatch(/Move back/);
    expect(panel).not.toMatch(/days per run/);
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/\[role=dialog\]/);
    expect(readFileSync("vercel.json", "utf8")).not.toMatch(/\/api\/cron\/dca/);
  });
});
