import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  caps: {} as unknown,
  capsAll: undefined as unknown,
  connector: { id: "farcaster", name: "Farcaster" } as { id: string; name: string; getProvider?: () => Promise<unknown> } | undefined,
  sendCalls: vi.fn(), waitForCallsStatus: vi.fn(), sendTransaction: vi.fn(), waitForTransactionReceipt: vi.fn(), switchChain: vi.fn(),
}));
vi.mock("wagmi/actions", () => ({
  getAccount: () => ({ address: "0x1111111111111111111111111111111111111111", chainId: 8453, connector: m.connector }),
  getCapabilities: async (_c: unknown, p: { chainId?: number }) => { if (p.chainId === undefined && m.capsAll !== undefined) return m.capsAll; return m.caps; },
  sendCalls: m.sendCalls, waitForCallsStatus: m.waitForCallsStatus, sendTransaction: m.sendTransaction,
  waitForTransactionReceipt: m.waitForTransactionReceipt, switchChain: m.switchChain,
  getPublicClient: () => undefined, readContract: vi.fn(), signTypedData: vi.fn(),
}));
import { chooseRoute, executeBatches, getChainCaps, planSignatures } from "@/features/app/lib/executor";
import { parseWalletCaps, resolveCaps, walletFamily } from "@/features/app/lib/wallet-caps";
import { launchQuery, parseLaunch } from "@/features/app/lib/launch";
import { pickCopy } from "@/features/app/lib/share-copy";
import { cardText, type CardData } from "@/lib/server/share-card";
import type { ChainBatch } from "@/features/app/lib/calls";

const A = "0x2222222222222222222222222222222222222222" as const;
const batch = (n: number, kind: "transfer" | "approve" | "swap" = "transfer"): ChainBatch => ({
  chain: "base", chainId: 8453,
  calls: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, to: A, label: "", valueUsd: 0, kind, data: "0xa9059cbb" as const })),
});
const cfg = {} as never;
const run = (b: ChainBatch[]) => { const modes: string[] = []; return executeBatches(cfg, b, { onUpdate: () => {}, onMode: (_c, md) => modes.push(md) }).then((r) => ({ r, modes })); };

beforeEach(() => {
  vi.clearAllMocks();
  m.caps = {}; m.capsAll = undefined; m.connector = { id: "farcaster", name: "Farcaster" };
  m.waitForTransactionReceipt.mockResolvedValue({ status: "success" });
  m.sendCalls.mockResolvedValue({ id: "bundle" });
  m.waitForCallsStatus.mockResolvedValue({ status: "success", receipts: [{ transactionHash: "0xab", status: "success" }] });
});

describe("capability parsing", () => {
  it("reads every shape wallets use", () => {
    expect(parseWalletCaps({ atomic: { status: "supported" } }, 8453).atomic).toBe(true);
    expect(parseWalletCaps({ atomic: { status: "ready" } }, 8453).atomic).toBe(true);
    expect(parseWalletCaps({ atomic: { supported: "supported" } }, 8453).atomic).toBe(true); // Base docs spelling
    expect(parseWalletCaps({ atomic: { supported: true } }, 8453).atomic).toBe(true);
    expect(parseWalletCaps({ atomicBatch: { supported: true } }, 8453).atomic).toBe(true); // Coinbase legacy
    expect(parseWalletCaps({ atomic: { status: "unsupported" } }, 8453).atomic).toBe(false);
    expect(parseWalletCaps({ paymasterService: { supported: true } }, 8453)).toMatchObject({ found: true, atomic: false, paymaster: true });
  });
  it("picks the asked chain out of an unfiltered chain map (hex or decimal keys)", () => {
    const all = { "0x1": { atomic: { status: "unsupported" } }, "0x2105": { atomic: { status: "supported" } } };
    expect(parseWalletCaps(all, 8453).atomic).toBe(true);
    expect(parseWalletCaps(all, 1).atomic).toBe(false);
    expect(parseWalletCaps({ "8453": { atomicBatch: { supported: true } } }, 8453).atomic).toBe(true);
    expect(parseWalletCaps(all, 10).found).toBe(false);
  });
  it("empty / garbage = not found", () => {
    for (const x of [undefined, null, {}, "x", 5]) expect(parseWalletCaps(x, 8453).found).toBe(false);
  });
  it("recognises wallet families", () => {
    expect(walletFamily({ id: "farcaster" })).toBe("farcaster");
    expect(walletFamily({ id: "coinbaseWalletSDK", name: "Coinbase Wallet" })).toBe("coinbase");
    expect(walletFamily({ id: "com.coinbase.wallet" })).toBe("coinbase");
    expect(walletFamily({ id: "app.base.account", name: "Base Account" })).toBe("coinbase");
    expect(walletFamily({ id: "injected", name: "Injected" }, { isCoinbaseBrowser: true })).toBe("coinbase");
    expect(walletFamily({ id: "io.metamask", name: "MetaMask" })).toBe("other");
  });
  it("a wallet that stays silent: Coinbase asks for atomic, Farcaster/Base-app host gets one confirmation, others stay one-by-one", () => {
    const none = { found: false, atomic: false, paymaster: false };
    expect(resolveCaps(none, "coinbase")).toMatchObject({ atomic: true, batch: true });
    expect(resolveCaps(none, "farcaster")).toMatchObject({ atomic: false, batch: true });
    expect(resolveCaps(none, "other")).toMatchObject({ atomic: false, batch: false });
    // a wallet that answered is believed
    expect(resolveCaps({ found: true, atomic: false, paymaster: false }, "coinbase").atomic).toBe(false);
  });
});

describe("the reported bug: 3 payments on Base from Coinbase / Base app", () => {
  it("Coinbase Smart Wallet with Base-docs capability spelling = 1 signature", async () => {
    m.connector = { id: "coinbaseWalletSDK", name: "Coinbase Wallet" };
    m.caps = { atomic: { supported: "supported" } };
    expect((await planSignatures(cfg, [batch(3)])).total).toBe(1);
    const { r } = await run([batch(3)]);
    expect(r).toMatchObject({ ok: true, confirmations: 1 });
    expect(m.sendCalls).toHaveBeenCalledTimes(1);
    expect(m.sendCalls.mock.calls[0][1].forceAtomic).toBe(true);
    expect(m.sendTransaction).not.toHaveBeenCalled();
  });
  it("Coinbase answering {} (SDK has no cached capabilities) still = 1 signature", async () => {
    m.connector = { id: "coinbaseWalletSDK", name: "Coinbase Wallet" };
    m.caps = {};
    expect((await planSignatures(cfg, [batch(3)])).total).toBe(1);
    expect((await run([batch(3)])).r.confirmations).toBe(1);
    expect(m.sendTransaction).not.toHaveBeenCalled();
  });
  it("Coinbase in-app browser (generic injected connector, Coinbase provider flag) = 1 signature", async () => {
    m.connector = { id: "injected", name: "Injected", getProvider: async () => ({ isCoinbaseBrowser: true }) };
    m.caps = {};
    expect((await planSignatures(cfg, [batch(3)])).total).toBe(1);
  });
  it("Base app mini-app host (Farcaster connector) = 1 confirmation even if it never answers capabilities", async () => {
    m.connector = { id: "farcaster", name: "Farcaster" };
    const plan = await planSignatures(cfg, [batch(3)]);
    expect(plan.total).toBe(1);
    expect(plan.perChain[0].mode).toBe("batch");
    const { r, modes } = await run([batch(3)]);
    expect(r.confirmations).toBe(1);
    expect(m.sendCalls.mock.calls[0][1].forceAtomic).toBe(false);
    expect(modes).toContain("batch");
    expect(m.sendTransaction).not.toHaveBeenCalled();
  });
  it("wallet that refuses atomicRequired steps down to one confirmation (never silently to N prompts)", async () => {
    m.connector = { id: "coinbaseWalletSDK", name: "Coinbase Wallet" };
    m.sendCalls.mockRejectedValueOnce(Object.assign(new Error("AtomicityNotSupported"), { name: "AtomicityNotSupportedError" })).mockResolvedValueOnce({ id: "b" });
    const { r, modes } = await run([batch(3)]);
    expect(m.sendCalls).toHaveBeenCalledTimes(2);
    expect(m.sendCalls.mock.calls[1][1].forceAtomic).toBe(false);
    expect(r).toMatchObject({ ok: true, confirmations: 1 });
    expect(modes.at(-1)).toBe("batch");
    expect(m.sendTransaction).not.toHaveBeenCalled();
  });
  it("approve + swap is never batched non-atomically", async () => {
    m.connector = { id: "farcaster", name: "Farcaster" };
    const b: ChainBatch = { chain: "base", chainId: 8453, calls: [batch(1, "approve").calls[0], { ...batch(1, "swap").calls[0], id: "s" }] };
    expect((await planSignatures(cfg, [b])).perChain[0].mode).toBe("sequential");
  });
  it("unrelated wallet with no 5792 stays honest: N confirmations", async () => {
    m.connector = { id: "io.metamask", name: "MetaMask" };
    m.caps = {};
    const plan = await planSignatures(cfg, [batch(3)]);
    expect(plan.total).toBe(3);
    m.sendTransaction.mockResolvedValue("0x01");
    expect((await run([batch(3)])).r.confirmations).toBe(3);
  });
  it("capabilities request failing never throws", async () => {
    m.caps = null;
    expect((await getChainCaps(cfg, 8453)).batch).toBe(true); // farcaster family
  });
});

describe("routing", () => {
  const call = (value?: bigint) => ({ id: "x", to: A, label: "", valueUsd: 0, kind: "transfer" as const, value });
  const caps = { atomic: false, paymaster: false, batch: false };
  it("native ETH from a plain EOA = 1 tx via Multicall3", () => {
    const r = chooseRoute({ smart: false, caps, calls: [call(1n), call(2n), call(3n)], multicall: true });
    expect(r).toMatchObject({ mode: "multicall", signatures: 1 });
  });
  it("ERC-20 from a plain EOA = one by one", () => {
    expect(chooseRoute({ smart: false, caps, calls: [batch(3).calls[0], batch(3).calls[1]], multicall: true })).toMatchObject({ mode: "sequential", signatures: 2 });
  });
  it("smart account = 1", () => {
    expect(chooseRoute({ smart: true, caps, calls: batch(5).calls, multicall: false })).toMatchObject({ mode: "smart", signatures: 1 });
  });
});

describe("honest share copy", () => {
  const base = { k: "send" as const, count: 3, chains: ["base" as const], target: null, usd: null };
  it("only says one signature when exactly one was used", () => {
    const all = (sg: number | null) => [0, 1, 2, 3].map((v) => pickCopy({ ...base, sg }, false, v)).join(" | ");
    expect(all(1)).toMatch(/one signature/i);
    expect(all(3)).not.toMatch(/signature|signed once/i);
    expect(all(null)).not.toMatch(/signature|signed once/i);
    for (const k of ["swap", "bridge", "milestone", "trade", "plan"] as const)
      for (let v = 0; v < 4; v++) expect(pickCopy({ ...base, k, sg: 4, dest: "ethereum" }, false, v)).not.toMatch(/signature|signed once|one tap/i);
  });
  it("sg round-trips through the card URL, is bounded, and is dropped for plans", () => {
    const q = launchQuery({ ...base, sg: 2 }, false);
    expect(new URLSearchParams(q).get("sg")).toBe("2");
    expect(parseLaunch(new URLSearchParams(q)).sg).toBe(2);
    expect(parseLaunch(new URLSearchParams("k=send&sg=0")).sg).toBeNull();
    expect(parseLaunch(new URLSearchParams("k=send&sg=500")).sg).toBeNull();
    expect(parseLaunch(new URLSearchParams("k=send&sg=abc")).sg).toBeNull();
    expect(new URLSearchParams(launchQuery({ ...base, k: "plan", sg: 2 }, false)).has("sg")).toBe(false);
  });
  const card = (o: Partial<CardData>): CardData => ({ kind: "send", count: 3, chains: ["base"], target: null, from: [], dest: null, cad: null, usd: null, logos: {} as never, host: "x", ...o } as CardData);
  it("cards: signature claims follow the count", () => {
    const flat = (d: CardData) => { const t = cardText(d); return `${t.eyebrow} ${t.title} ${t.sub} ${t.stats.map((s) => s.join(" ")).join(" ")}`; };
    expect(flat(card({ sg: 1 }))).toMatch(/One signature/);
    expect(flat(card({ sg: 3 }))).toMatch(/3 confirmations/);
    expect(flat(card({ sg: 3 }))).not.toMatch(/One signature/);
    expect(flat(card({ sg: null }))).not.toMatch(/One signature|SIGNATURES 01/);
    expect(flat(card({ kind: "bridge", chains: ["base", "ethereum"], sg: null }))).not.toMatch(/Single signature|SIGNATURES 01/);
    expect(flat(card({ kind: "brand" }))).not.toMatch(/signed once|SIGN ONCE|One signature/i);
    expect(flat(card({ kind: "milestone" }))).not.toMatch(/one tap/i);
  });
});
