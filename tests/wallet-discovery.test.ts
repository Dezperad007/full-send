import { describe, expect, it } from "vitest";
import { buildChainAssets, looksLikeSpam } from "@/lib/server/wallet-balances";
import { normalizeVerifications } from "@/lib/server/farcaster-addresses";
import { mergeScans } from "@/features/app/hooks/use-wallet-assets";

const OWNER = "0x00000000000000000000000000000000000000aa" as const;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const JUNK = "0x1111111111111111111111111111111111111111" as const;
const f = (o: Partial<Parameters<typeof buildChainAssets>[1]["indexed"][number]>) => ({ address: USDC, raw: 1_000_000n, symbol: "USDC", name: "USD Coin", decimals: 6, price: 1, logo: null, verified: true, ...o });

describe("looksLikeSpam", () => {
  it("flags link/claim bait, keeps normal names", () => {
    expect(looksLikeSpam("Visit claim-rewards.com", "CLAIM")).toBe(true);
    expect(looksLikeSpam("$1000 voucher", "X")).toBe(true);
    expect(looksLikeSpam("USD Coin", "USDC")).toBe(false);
    expect(looksLikeSpam("Degen", "DEGEN")).toBe(false);
  });
});

describe("buildChainAssets", () => {
  it("keeps native + every token, tags unpriced and spam instead of dropping", () => {
    const a = buildChainAssets("base", {
      native: 10n ** 18n, nativePrice: 3000, owner: OWNER,
      indexed: [f({})],
      extra: [f({ address: JUNK, symbol: "MYST", name: "Mystery", price: 0, verified: false }), f({ address: "0x2222222222222222222222222222222222222222", symbol: "GIFT", name: "Claim at gift.xyz", price: 0, verified: false })],
    });
    expect(a).toHaveLength(4);
    expect(a.find((x) => x.isNative)?.valueUsd).toBe(3000);
    expect(a.find((x) => x.symbol === "MYST")).toMatchObject({ unpriced: true, spam: false });
    expect(a.find((x) => x.symbol === "GIFT")).toMatchObject({ spam: true });
    expect(a.every((x) => x.owner === OWNER)).toBe(true);
  });
  it("indexer wins over explorer for the same token, no duplicates", () => {
    const a = buildChainAssets("base", { native: 0n, nativePrice: 0, owner: OWNER, indexed: [f({ raw: 5_000_000n })], extra: [f({ address: USDC.toLowerCase() as `0x${string}`, raw: 1n, price: 0 })] });
    expect(a).toHaveLength(1);
    expect(a[0].balanceNum).toBe(5);
  });
  it("flagged tokens are spam even if named normally", () => {
    const a = buildChainAssets("base", { native: null, nativePrice: 0, owner: OWNER, indexed: [f({ flagged: true, verified: false })], extra: [] });
    expect(a[0].spam).toBe(true);
  });
  it("never double-counts CELO", () => {
    const a = buildChainAssets("celo", { native: 10n ** 18n, nativePrice: 0.5, owner: OWNER, indexed: [f({ address: "0x471EcE3750Da237f93B8E339c536989b8978a438", symbol: "CELO", name: "Celo", decimals: 18, raw: 10n ** 18n })], extra: [] });
    expect(a).toHaveLength(1);
  });
});

describe("normalizeVerifications", () => {
  it("primary first, checksummed, deduped, solana split", () => {
    const r = normalizeVerifications([
      { protocol: "ethereum", address: "0x00000000000000000000000000000000000000bb" },
      { protocol: "ethereum", address: OWNER, isPrimary: true },
      { protocol: "ethereum", address: OWNER.toUpperCase().replace("0X", "0x") },
      { protocol: "solana", address: "Gi4dVXuHSeQnCzJ8MzP4yqbbsV9WFRzA3tPC3LwqHZUz" },
      { protocol: "ethereum", address: "not-an-address" },
    ]);
    expect(r.evm).toHaveLength(2);
    expect(r.evm[0].toLowerCase()).toBe(OWNER);
    expect(r.solana).toHaveLength(1);
  });
});

describe("mergeScans", () => {
  it("marks other wallets view-only with unique ids, sorts by value", () => {
    const other = "0x00000000000000000000000000000000000000bb" as const;
    const assets = buildChainAssets("base", { native: null, nativePrice: 0, owner: OWNER, indexed: [f({})], extra: [] });
    const big = buildChainAssets("base", { native: null, nativePrice: 0, owner: other, indexed: [f({ raw: 9_000_000n })], extra: [] });
    const m = mergeScans([{ address: OWNER, results: [{ chain: "base", assets, error: null }] }, { address: other, results: [{ chain: "base", assets: big, error: null }] }], OWNER);
    expect(m).toHaveLength(2);
    expect(m[0]).toMatchObject({ viewOnly: true, owner: other });
    expect(m[1].viewOnly).toBe(false);
    expect(new Set(m.map((x) => x.id)).size).toBe(2);
  });
});
