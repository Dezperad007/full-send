import { describe, expect, it } from "vitest";
import { buildChainAssets, trustOf } from "@/lib/server/wallet-balances";
import { parseZoraNode } from "@/lib/server/zora-coins";

const OWNER = "0x3DA5332aB6ADd122eE9713DDce61409600dfDf16" as const;
const f = (o: Partial<Parameters<typeof buildChainAssets>[1]["indexed"][number]>) => ({ address: "0x1111111111111111111111111111111111111111" as `0x${string}`, raw: 10n ** 18n, symbol: "TKN", name: "Token", decimals: 18, price: 0, logo: null, verified: false, ...o });

describe("coin trust badges", () => {
  it("verified / unverified / warning", () => {
    expect(trustOf(f({ verified: true, price: 1 }), 8453).trust).toBe("verified");
    expect(trustOf(f({}), 8453).trust).toBe("unverified");
    expect(trustOf(f({ symbol: "USDC", verified: true }), 8453).trust).toBe("warning"); // USDC at a non-canonical address
    expect(trustOf(f({ symbol: "UЅDC" }), 8453).trust).toBe("warning"); // homoglyph
    expect(trustOf(f({ symbol: "🌀 TOAD" }), 8453).trust).toBe("unverified"); // emoji is fine
    expect(trustOf(f({ symbol: "WETH" }), 8453).trust).toBe("warning"); // unverified major ticker
  });

  it("keeps dust, unpriced and Zora coins; spam is flagged not dropped", () => {
    const assets = buildChainAssets("base", {
      native: 1n, nativePrice: 3000, owner: OWNER,
      indexed: [f({ address: "0x2222222222222222222222222222222222222222", verified: true, price: 1, raw: 10n ** 15n, symbol: "DUST" })],
      extra: [f({ address: "0x3333333333333333333333333333333333333333", symbol: "www.claim.xyz", name: "claim reward" })],
      zora: [f({ address: "0x4444444444444444444444444444444444444444", symbol: "ernie", price: 0.00002, zora: "creator" })],
    });
    expect(assets).toHaveLength(4);
    expect(assets.find((a) => a.isNative)?.trust).toBe("verified");
    expect(assets.find((a) => a.symbol === "DUST")?.trust).toBe("verified");
    const spam = assets.find((a) => a.symbol.startsWith("www"));
    expect(spam?.spam).toBe(true);
    expect(spam?.trust).toBe("warning");
    const z = assets.find((a) => a.symbol === "ernie");
    expect(z?.zora).toBe("creator");
    expect(z?.trust).toBe("unverified");
  });

  it("Zora annotates an already-indexed coin instead of duplicating it", () => {
    const addr = "0x5555555555555555555555555555555555555555" as const;
    const assets = buildChainAssets("base", { native: null, nativePrice: 0, owner: OWNER, indexed: [f({ address: addr, price: 2 })], extra: [], zora: [f({ address: addr, zora: "content", price: 1 })] });
    expect(assets).toHaveLength(1);
    expect(assets[0].zora).toBe("content");
    expect(assets[0].priceUsd).toBe(2);
  });

  it("parses Zora API nodes", () => {
    const z = parseZoraNode({ balance: "17543162869939356156027", coin: { address: "0xfa6f950ab5fd1f4ec5d0a6b53fa8d476e352e203", name: "ernie", symbol: "ernie", chainId: 8453, coinType: "CREATOR", tokenPrice: { priceInUsdc: "0.0000241" }, mediaContent: { previewImage: { small: "https://x.example/a.png" } } } });
    expect(z?.kind).toBe("creator");
    expect(z?.price).toBeCloseTo(0.0000241);
    expect(parseZoraNode({ balance: "0", coin: { address: "0xfa6f950ab5fd1f4ec5d0a6b53fa8d476e352e203", chainId: 8453 } })).toBeNull();
  });
});
