import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_CHAINS, CHAIN_KEYS, CHAINS } from "@/features/app/lib/chains";
import { BALANCE_CHAINS, BRIDGE_DEST_CHAINS, CHAIN_CAPS, canSwapFrom, chainLimitLabel, enforceChainCaps, SEND_CHAINS, SWAP_CHAINS } from "@/features/app/lib/chain-caps";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { DEAD_DEFAULT_RPC, PUBLIC_RPCS, rpcUrls } from "@/features/app/lib/rpc";
import { destOptions } from "@/features/app/components/send-flow";
import { localParse } from "@/features/app/lib/intent";
import { FALLBACK_TOKENS, LIFI_UNINDEXED } from "@/lib/server/wallet-balances";

const src = (p: string) => readFileSync(p, "utf8");

describe("v3.28 chain capability map", () => {
  it("covers every chain with all five capabilities", () => {
    expect(Object.keys(CHAIN_CAPS).sort()).toEqual([...CHAIN_KEYS].sort());
    for (const k of CHAIN_KEYS) expect(Object.keys(CHAIN_CAPS[k]).sort()).toEqual(["balances", "bridgeIn", "bridgeOut", "send", "swap"]);
  });
  it("matches the quote guard: a chain is swappable only if LI.FI has a diamond there", () => {
    for (const c of ALL_CHAINS) expect(CHAIN_CAPS[c.key].swap, c.key).toBe(Boolean(LIFI_DIAMOND[c.id]));
  });
  it("Blast and Zora are send-only (LI.FI doesn't serve them); every other chain is fully tradeable", () => {
    expect(SWAP_CHAINS.map((c) => c.key)).not.toContain("blast");
    expect(SWAP_CHAINS.map((c) => c.key)).not.toContain("zora");
    expect(SWAP_CHAINS).toHaveLength(14);
    expect(SEND_CHAINS).toHaveLength(16);
    expect(BALANCE_CHAINS).toHaveLength(16);
    expect(BRIDGE_DEST_CHAINS.map((c) => c.key)).not.toContain("blast");
    expect(canSwapFrom("blast")).toBe(false);
    expect(chainLimitLabel("blast")).toBe("Send only");
    expect(chainLimitLabel("base")).toBeNull();
  });
});

describe("v3.28 selectors hide unsupported chains", () => {
  it("destination picker drops chains without bridge-in (not disabled — absent)", () => {
    const keys = destOptions().map((c) => c.key);
    expect(keys).not.toContain("blast");
    expect(keys).not.toContain("zora");
    expect(keys).toContain("base");
    // all coins already on Blast still can't be swapped there
    expect(destOptions(["blast"]).map((c) => c.key)).not.toContain("blast");
  });
  it("trade chips, swap flow, AI prompt and portfolio read the capability map", () => {
    expect(src("src/features/app/components/trade-page.tsx")).toMatch(/SWAP_CHAINS\.map/);
    expect(src("src/features/app/components/trade-page.tsx")).not.toMatch(/ALL_CHAINS\.map/);
    expect(src("src/features/app/components/send-flow.tsx")).toMatch(/destOptions\(from\)\.map/);
    expect(src("src/features/app/components/swap-flow.tsx")).toMatch(/canSwapFrom\(a\.chain\)/);
    const ai = src("src/app/api/ai/command/route.ts");
    expect(ai).toMatch(/SWAP_CHAINS\.map/);
    expect(ai).toMatch(/enforceChainCaps\(intent\)/);
    expect(ai).not.toMatch(/unichain, blast, zora/);
    expect(src("src/features/app/components/portfolio.tsx")).toMatch(/chainLimitLabel\(a\.chain\)/);
  });
});

describe("v3.28 Grok/planner chain enforcement", () => {
  it("drops a swap on Blast with a warning", () => {
    const i = enforceChainCaps(localParse("swap 0.1 ETH to USDC on blast"));
    expect(i.swaps).toHaveLength(0);
    expect(i.warnings.join(" ")).toMatch(/Blast/);
  });
  it("drops a cross-chain send into Zora but keeps a same-chain Blast send", () => {
    const x = enforceChainCaps({ transfers: [{ token: "ETH", chain: "base", toChain: "zora" }, { token: "ETH", chain: "blast", toChain: null }], swaps: [], swapDust: null, warnings: [] });
    expect(x.transfers).toEqual([{ token: "ETH", chain: "blast", toChain: null }]);
    expect(x.warnings[0]).toMatch(/Zora/);
  });
  it("leaves supported routes untouched", () => {
    const i = localParse("swap 10 USDC to ETH on base");
    expect(enforceChainCaps(i).swaps).toEqual(i.swaps);
  });
});

describe("v3.28 Blast balances", () => {
  it("uses working free Blast RPCs and skips viem's dead default", () => {
    expect(PUBLIC_RPCS.blast[0]).toBe("https://blast.api.pocket.network");
    expect(PUBLIC_RPCS.blast.join(" ")).not.toMatch(/publicnode|drpc/);
    expect(DEAD_DEFAULT_RPC.has("blast")).toBe(true);
    const urls = rpcUrls("blast", undefined, CHAINS.blast.viem.rpcUrls.default.http[0]);
    expect(urls).not.toContain(CHAINS.blast.viem.rpcUrls.default.http[0]);
    expect(urls[0]).toBe("https://blast.api.pocket.network");
    expect(rpcUrls("blast", "https://my.rpc")[0]).toBe("https://my.rpc");
    expect(rpcUrls("base", undefined, "https://mainnet.base.org")[0]).toBe("https://mainnet.base.org");
  });
  it("drops dead llamarpc endpoints", () => {
    expect(Object.values(PUBLIC_RPCS).flat().join(" ")).not.toMatch(/llamarpc/);
  });
  it("scans Blast tokens directly since LI.FI doesn't index it", () => {
    expect(LIFI_UNINDEXED.has("blast")).toBe(true);
    expect(FALLBACK_TOKENS.blast?.map((t) => t.symbol)).toEqual(["USDB", "WETH", "BLAST"]);
  });
  it("every server read path goes through rpcUrls()", () => {
    for (const f of ["src/lib/server/wallet-balances.ts", "src/lib/server/token-index.ts", "src/lib/server/chain-client.ts"]) expect(src(f), f).toMatch(/rpcUrls\(/);
  });
});
