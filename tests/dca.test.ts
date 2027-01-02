import { afterEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

const SECRET = vi.hoisted(() => {
  process.env.CRON_SECRET = "cron-secret-0123456789";
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  return "cron-secret-0123456789";
});

import {
  firstDcaRunAt,
  guardDcaRun,
  intervalMs,
  nextDcaRunAt,
  routeDca,
} from "@/features/app/lib/dca";
import {
  buildCowSetupCalls,
  encodeComposableCreate,
  encodeExecuteOwnHooks,
  encodeTwapStaticInput,
  hashConditionalOrder,
  TWAP_HANDLER,
  validateTwapData,
  type TwapData,
} from "@/features/app/lib/cow-twap";
import { memoryDcaStore, _setDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import { _setPrivyWalletClient, canonicalize, type PrivyWalletClient } from "@/lib/server/privy-wallet";
import { quoteDcaSwap } from "@/lib/server/dca-quote";
import { attributeData, hasBuilderSuffix } from "@/lib/base-attribution";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { _resetRateLimits } from "@/lib/server/guard";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const WETH = "0x4200000000000000000000000000000000000006" as const;
const SHED = "0x2222222222222222222222222222222222222222" as const;
const SALT = ("0x" + "ab".repeat(32)) as `0x${string}`;

afterEach(() => {
  vi.unstubAllGlobals();
  _resetRateLimits();
  _setDcaStore(null);
  _setPrivyWalletClient(null);
});

describe("DCA cadence", () => {
  it("uses 1-minute and standard interval math", () => {
    expect(intervalMs("1m")).toBe(60_000);
    expect(intervalMs("5m")).toBe(300_000);
    expect(intervalMs("15m")).toBe(900_000);
    expect(intervalMs("1h")).toBe(3_600_000);
    expect(intervalMs("daily")).toBe(86_400_000);
    expect(intervalMs("weekly")).toBe(604_800_000);
    const now = 1_700_000_000_000;
    expect(nextDcaRunAt("1m", now)).toBe(now + 60_000);
    expect(firstDcaRunAt("1m", now)).toBe(now);
    expect(firstDcaRunAt("1h", now)).toBe(now + 3_600_000);
  });
});

describe("engine routing", () => {
  const base = {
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
  it("defaults eligible standard DCA to CoW TWAP", () => {
    const r = routeDca(base);
    expect(r.engine).toBe("cow");
    expect(r.eligibleCow).toBe(true);
  });
  it("routes 1-minute, sub-minimum, and long-tail plans to Fast DCA", () => {
    expect(routeDca({ ...base, freq: "1m" }).engine).toBe("privy");
    expect(routeDca({ ...base, sliceUsd: 2 }).engine).toBe("privy");
    expect(routeDca({ ...base, buySymbol: "DEGEN", buyToken: "0x4ed4e862860bed51a9570b96d89af5e1b0efefed" }).engine).toBe("privy");
    expect(routeDca({ ...base, chainId: 324, freq: "1h" }).engine).toBe("privy");
  });
  it("explains eligibility when neither engine can run", () => {
    const r = routeDca({ ...base, freq: "1m", privyEmbedded: false, privyFastReady: false });
    expect(r.engine).toBeNull();
    expect(r.reasons[0]).toMatch(/Full Send wallet/);
    expect(r.reasons.join(" ")).toMatch(/5-minute|Full Send wallet|enabled/i);
    expect(r.reasons.every((x) => /[.!?]$/.test(x))).toBe(true);
  });
});

describe("guards", () => {
  const ok = {
    now: 1000, status: "active", nextRunAt: 900, expiresAt: 5000, runs: 1, maxRuns: 8,
    spent: 10n, cap: 100n, slice: 10n, slippageBps: 50, quotedOut: 100n, minOut: 90n,
  };
  it("accepts a healthy slice and rejects slippage, cap, and expiry", () => {
    expect(guardDcaRun(ok).ok).toBe(true);
    expect(guardDcaRun({ ...ok, quotedOut: 80n, minOut: 90n }).ok).toBe(false);
    expect(guardDcaRun({ ...ok, spent: 95n, slice: 10n, cap: 100n })).toMatchObject({ ok: false, terminal: true });
    expect(guardDcaRun({ ...ok, now: 6000 })).toMatchObject({ ok: false, reason: "Plan expired", terminal: true });
    expect(guardDcaRun({ ...ok, runs: 8, maxRuns: 8 })).toMatchObject({ ok: false, terminal: true });
  });
});

describe("CoW TWAP encoding", () => {
  const data: TwapData = {
    sellToken: USDC, buyToken: WETH, receiver: OWNER,
    partSellAmount: 10_000_000n, minPartLimit: 1n, t0: 1_800_000_000n, n: 4n, t: 3600n, span: 0n,
    appData: "0x0000000000000000000000000000000000000000000000000000000000000000",
  };
  it("validates TWAP fields and encodes static input + create selector", () => {
    expect(validateTwapData(data).ok).toBe(true);
    expect(validateTwapData({ ...data, n: 1n }).ok).toBe(false);
    expect(validateTwapData({ ...data, sellToken: "0x0000000000000000000000000000000000000000" }).ok).toBe(false);
    const input = encodeTwapStaticInput(data);
    expect(input.startsWith("0x")).toBe(true);
    const created = encodeComposableCreate({ handler: TWAP_HANDLER, salt: SALT, staticInput: input }, true);
    expect(created.slice(0, 10)).toBe("0x6bfae1ca");
    expect(hashConditionalOrder({ handler: TWAP_HANDLER, salt: SALT, staticInput: input })).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("builds wrap + poller approve + executeOwnHooks setup", () => {
    const calls = buildCowSetupCalls({
      chain: "base", chainId: 8453, owner: OWNER, sellToken: "0x0000000000000000000000000000000000000000",
      buyToken: USDC, sellIsNative: true, buyIsNative: false, partSellAmount: 10n ** 16n, minPartLimit: 1n,
      parts: 4, intervalSec: 3600, startSec: 1_800_000_000, salt: SALT, wrapAmount: 4n * 10n ** 16n,
    }, SHED);
    expect(calls[0]?.label).toMatch(/Wrap/);
    expect(calls.some((c) => c.label.includes("Poller"))).toBe(true);
    const setup = calls.at(-1)!;
    expect(setup.data.slice(0, 10)).toBe("0x4937b62b");
    expect(encodeExecuteOwnHooks([]).slice(0, 10)).toBe("0x4937b62b");
  });
});

describe("atomic claim", () => {
  it("lets only one overlapping claim win and advances nextRunAt", async () => {
    const store = memoryDcaStore();
    await store.insert({
      id: "11111111-1111-4111-8111-111111111111", owner: OWNER, engine: "privy", chainId: 8453,
      sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
      amount: "1000000", freq: "1m", maxRuns: 4, capAmount: "4000000", expiresAt: Date.now() + 86400_000, nextRunAt: 100,
    });
    const a = await store.claim("11111111-1111-4111-8111-111111111111", 100, { nextRunAt: 200 });
    const b = await store.claim("11111111-1111-4111-8111-111111111111", 100, { nextRunAt: 300 });
    expect(a).toBe(true);
    expect(b).toBe(false);
    expect((await store.get("11111111-1111-4111-8111-111111111111"))?.nextRunAt).toBe(200);
  });
});

describe("Privy Fast DCA runner", () => {
  it("executes a mocked slice, stamps builder code, and does not double-run", async () => {
    const store = memoryDcaStore();
    _setDcaStore(store);
    const now = Date.now();
    await store.insert({
      id: "22222222-2222-4222-8222-222222222222", owner: OWNER, engine: "privy", chainId: 8453,
      sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
      amount: "5000000", freq: "1m", maxRuns: 3, capAmount: "15000000", slippageBps: 50, minBuyAmount: "1",
      expiresAt: now + 86400_000, nextRunAt: now - 1, delegated: true,
    });
    const swapData = ("0xdeadbeef" + OWNER.slice(2).padStart(64, "0")) as `0x${string}`;
    const sent: { data: string; to: string }[] = [];
    const privy: PrivyWalletClient = {
      configured: true, missing: [],
      lookupWalletId: async () => "wallet_test",
      sendTransaction: async (p) => { sent.push({ data: p.data, to: p.to }); return { hash: ("0x" + "11".repeat(32)) as `0x${string}` }; },
    };
    const quote = async () => ({
      to: LIFI_DIAMOND[8453],
      data: attributeData(8453, swapData),
      value: 0n,
      approvalAddress: LIFI_DIAMOND[8453],
      toAmount: 10n,
      toAmountMin: 9n,
    });
    const report = await runDueDca(store, now, { privy, quote, allowance: async () => 0n, waitReceipt: async () => ({ status: "success" }) });
    expect(report[0]?.outcome).toBe("executed");
    expect(sent.length).toBe(2); // approve + swap
    expect(hasBuilderSuffix(sent[0]!.data)).toBe(true);
    expect(hasBuilderSuffix(sent[1]!.data)).toBe(true);
    const again = await runDueDca(store, now, { privy, quote, allowance: async () => 10n ** 18n });
    expect(again.length).toBe(0);
    expect((await store.get("22222222-2222-4222-8222-222222222222"))?.runs).toBe(1);
  });

  it("refuses a slice when the quote misses min output", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    await store.insert({
      id: "33333333-3333-4333-8333-333333333333", owner: OWNER, engine: "privy", chainId: 8453,
      sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
      amount: "5000000", freq: "5m", maxRuns: 3, capAmount: "15000000", slippageBps: 50, minBuyAmount: "100",
      expiresAt: now + 86400_000, nextRunAt: now - 1, delegated: true,
    });
    const privy: PrivyWalletClient = {
      configured: true, missing: [],
      lookupWalletId: async () => "wallet_test",
      sendTransaction: async () => { throw new Error("must not send"); },
    };
    const report = await runDueDca(store, now, {
      privy,
      quote: async () => ({ to: LIFI_DIAMOND[8453], data: "0xdeadbeef", value: 0n, approvalAddress: LIFI_DIAMOND[8453], toAmount: 10n, toAmountMin: 9n }),
      allowance: async () => 10n ** 18n,
    });
    expect(report[0]?.outcome).toBe("failed");
    expect(report[0]?.error).toMatch(/minimum output/);
  });
});

describe("LI.FI quote attribution", () => {
  it("appends Base Builder Code to Fast DCA swap calldata", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      tool: "x",
      estimate: { approvalAddress: LIFI_DIAMOND[8453], toAmount: "10", toAmountMin: "9" },
      transactionRequest: { to: LIFI_DIAMOND[8453], data: "0xdeadbeef" + OWNER.slice(2).padStart(64, "0"), value: "0", chainId: 8453 },
    }))));
    const q = await quoteDcaSwap({ chainId: 8453, sellToken: USDC, buyToken: WETH, amount: "1000000", owner: OWNER, slippageBps: 50 });
    expect(hasBuilderSuffix(q.data)).toBe(true);
  });
});

describe("/api/cron/dca auth", () => {
  it("returns 401 without or with bad auth, and 200 with a valid bearer", async () => {
    const { GET } = await import("@/app/api/cron/dca/route");
    const bare = await GET(new Request("https://app.test/api/cron/dca"));
    expect(bare.status).toBe(401);
    const bad = await GET(new Request("https://app.test/api/cron/dca", { headers: { authorization: "Bearer nope" } }));
    expect(bad.status).toBe(401);
    const ok = await GET(new Request("https://app.test/api/cron/dca", { headers: { authorization: `Bearer ${SECRET}` } }));
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.ok).toBe(true);
  });
});

describe("ops constraints", () => {
  it("does not add a sub-daily DCA cron to vercel.json", () => {
    const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(v.crons.some((c) => c.path.includes("/dca"))).toBe(false);
    expect(readFileSync("drizzle/0020_si_dca.sql", "utf8")).toMatch(/\* \* \* \* \*/);
    expect(readFileSync("drizzle/0020_si_dca.sql", "utf8")).toMatch(/FORCE ROW LEVEL SECURITY/);
  });
  it("keeps the DCA screen wrap-safe and the Home subtitle short", () => {
    const panel = readFileSync("src/features/app/components/dca-panel.tsx", "utf8");
    const home = readFileSync("src/features/app/mini-app.tsx", "utf8");
    const status = readFileSync("src/app/api/dca/status/route.ts", "utf8");
    expect(panel).toMatch(/grid-cols-3/);
    expect(panel).toMatch(/overflow-x-hidden/);
    expect(panel).not.toMatch(/reasons\.join\(" "\)/);
    expect(panel).not.toMatch(/CoW TWAP still works from any connected wallet/);
    expect(home).toMatch(/Recurring buys on a schedule/);
    expect(home).not.toMatch(/Buy on a schedule — CoW TWAP/);
    expect(status).toMatch(/Fast DCA \(1-min buys & small slices\) isn't enabled/);
    expect(status).not.toMatch(/authorization key/);
    expect(panel).toMatch(/Full Send never sees your private key/);
    expect(panel).toMatch(/never unlimited/);
    expect(panel).not.toMatch(/delegated signer/);
  });
  it("canonicalizes Privy auth payloads with sorted keys", () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
});

// Keep a P-256 key generator referenced so the test file documents that signing keys stay in-process and unfunded.
void generateKeyPairSync;
