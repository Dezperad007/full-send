import { afterEach, describe, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { verifyTypedData } from "viem";
import { readFileSync } from "node:fs";

const SECRET = vi.hoisted(() => {
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  process.env.CRON_SECRET = "cron-secret-0123456789";
  process.env.LINK_SECRET = "test-link-secret-0123456789abcdefxx";
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = "privy-app-id";
  process.env.PRIVY_APP_SECRET = "privy-app-secret";
  process.env.PRIVY_AUTHORIZATION_KEY = "privy-auth-key";
  return "test-session-secret-0123456789abcdef";
});

import { memoryDcaStore, _setDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import { memoryStore, _setStore, type ScheduleRow } from "@/lib/server/schedule-store";
import { runDueAutoSend } from "@/lib/server/auto-send-runner";
import { _setPrivyWalletClient, type PrivyWalletClient } from "@/lib/server/privy-wallet";
import { memoryAuthStore, appendUsedKey, _setAuthStore } from "@/lib/server/auth-store";
import { memoryPushStore } from "@/lib/server/push";
import { mintSession } from "@/lib/server/session";
import { _setPlanVerifier, storePlanNonce, verifyFastDcaPlan } from "@/lib/server/plan-auth";
import { fastDcaPlanMessage, fastDcaPlanTypes, planAuthDomain } from "@/features/app/lib/plan-auth";
import { minOutFromSlippage } from "@/features/app/lib/dca";
import { plainPlanError } from "@/features/app/lib/plan-error";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { _resetRateLimits } from "@/lib/server/guard";
import type { Cadence } from "@/features/app/lib/schedule";

const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const account = privateKeyToAccount(KEY);
const OWNER = account.address.toLowerCase();
const BOB = "0x2222222222222222222222222222222222222222";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const WETH = "0x4200000000000000000000000000000000000006";
const cadence: Cadence = { freq: "daily", hourUtc: 15 };

afterEach(() => {
  _setDcaStore(null);
  _setStore(null);
  _setAuthStore(null);
  _setPrivyWalletClient(null);
  _setPlanVerifier(null);
  _resetRateLimits();
});

function dcaRow(id: string, now: number) {
  return {
    id, owner: OWNER, engine: "privy" as const, chainId: 8453,
    sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
    amount: "5000000", freq: "1m", maxRuns: 3, capAmount: "15000000", slippageBps: 50, minBuyAmount: "1",
    expiresAt: now + 86400_000, nextRunAt: now - 1, delegated: true,
  };
}

function quote() {
  return {
    to: LIFI_DIAMOND[8453], data: "0xdeadbeef" as `0x${string}`, value: 0n,
    approvalAddress: LIFI_DIAMOND[8453], toAmount: 10n, toAmountMin: 9n,
  };
}

function privy(onSend?: () => Promise<void>): PrivyWalletClient {
  return {
    configured: true, missing: [],
    lookupWalletId: async () => "wallet_test",
    sendTransaction: async () => {
      await onSend?.();
      return { hash: ("0x" + "11".repeat(32)) as `0x${string}` };
    },
  };
}

describe("M1 pause/cancel/revoke during a Fast DCA run", () => {
  it("keeps paused after a run that started while active", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await store.insert(dcaRow(id, now));
    const report = await runDueDca(store, now, {
      privy: privy(async () => { await store.update(id, { status: "paused" }); }),
      quote: async () => quote(),
      allowance: async () => 10n ** 18n,
    });
    expect(report[0]?.outcome).toBe("executed");
    const row = await store.get(id);
    expect(row?.status).toBe("paused");
    expect(row?.runs).toBe(1);
  });

  it("keeps cancelled and clears delegated", async () => {
    const store = memoryDcaStore();
    _setDcaStore(store);
    _setAuthStore(memoryAuthStore());
    const now = Date.now();
    const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await store.insert(dcaRow(id, now));
    await runDueDca(store, now, {
      privy: privy(async () => { await store.update(id, { status: "cancelled", delegated: false }); }),
      quote: async () => quote(),
      allowance: async () => 10n ** 18n,
    });
    expect((await store.get(id))?.status).toBe("cancelled");
    const token = await mintSession(SECRET, OWNER);
    const { PATCH } = await import("@/app/api/dca/[id]/route");
    await store.update(id, { status: "active", delegated: true });
    const res = await PATCH(new Request(`https://app.test/api/dca/${id}`, {
      method: "PATCH", headers: { host: "app.test", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    }), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
    expect((await store.get(id))?.status).toBe("cancelled");
    expect((await store.get(id))?.delegated).toBe(false);
  });

  it("does not revive a plan revoked mid-run", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await store.insert(dcaRow(id, now));
    await runDueDca(store, now, {
      privy: privy(async () => { await store.update(id, { status: "revoked", delegated: false }); }),
      quote: async () => quote(),
      allowance: async () => 10n ** 18n,
    });
    const row = await store.get(id);
    expect(row?.status).toBe("revoked");
    expect(row?.delegated).toBe(false);
  });

  it("skips the swap when pause lands during the quote", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await store.insert(dcaRow(id, now));
    const sent: string[] = [];
    const report = await runDueDca(store, now, {
      privy: { ...privy(), sendTransaction: async (p) => { sent.push(p.to); return { hash: ("0x" + "11".repeat(32)) as `0x${string}` }; } },
      quote: async () => { await store.update(id, { status: "paused" }); return quote(); },
      allowance: async () => 10n ** 18n,
    });
    expect(report[0]?.outcome).toBe("skipped");
    expect(sent).toHaveLength(0);
    expect((await store.get(id))?.status).toBe("paused");
  });
});

describe("M1 pause during Auto-send", () => {
  it("does not write active back after a mid-run pause", async () => {
    const store = memoryStore();
    const now = Date.UTC(2026, 11, 28, 12);
    const row: ScheduleRow = {
      id: "11111111-1111-4111-8111-111111111111", owner: OWNER, mode: "delegated", label: "", chainId: 8453,
      token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "1000000", recipient: BOB, recipientLabel: "bob",
      groupId: null, groupLabel: null, cadence, permission: null, status: "active", runs: 0, maxRuns: 4,
      totalCap: "4000000", spent: "0", delegated: true, expiresAt: Math.floor(now / 1000) + 86400 * 10,
      nextRunAt: now - 1, dueSince: null, lastTx: null, lastError: null, createdAt: new Date(), updatedAt: new Date(),
    };
    await store.insert(row);
    await runDueAutoSend(store, now, {
      privy: {
        configured: true, missing: [],
        lookupWalletId: async () => "wallet_test",
        sendTransaction: async () => {
          await store.update(row.id, { status: "paused" });
          return { hash: ("0x" + "22".repeat(32)) as `0x${string}` };
        },
      },
    });
    expect((await store.get(row.id))?.status).toBe("paused");
    expect((await store.get(row.id))?.runs).toBe(1);
  });
});

describe("L1 signed slippage, frequency, and minimum output", () => {
  it("includes slippage and frequency in the Fast DCA typed data", () => {
    expect(fastDcaPlanTypes.FastDcaPlan.map((f) => f.name)).toEqual(expect.arrayContaining(["slippageBps", "freq"]));
    expect(minOutFromSlippage(10_000n, 50)).toBe(9950n);
  });

  it("rejects a signature whose slippage or frequency was changed", async () => {
    const store = memoryAuthStore();
    _setAuthStore(store);
    _setPlanVerifier(async (p) => verifyTypedData({ ...p, signature: p.signature } as never).catch(() => false));
    const nonce = (`0x${"77".repeat(32)}`) as `0x${string}`;
    const expiresAt = Date.now() + 86400_000;
    await storePlanNonce(OWNER, nonce, Date.now() + 60_000);
    const message = fastDcaPlanMessage({
      owner: account.address, sellToken: USDC, buyToken: WETH, chainId: 8453,
      amountPerRun: "5000000", totalCap: "15000000", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1m", nonce,
    });
    const signature = await account.signTypedData({
      domain: planAuthDomain(8453), types: fastDcaPlanTypes, primaryType: "FastDcaPlan", message,
    });
    expect(await verifyFastDcaPlan({
      owner: OWNER, chainId: 8453, sellToken: USDC, buyToken: WETH, amount: "5000000",
      capAmount: "15000000", maxRuns: 3, expiresAt, slippageBps: 500, freq: "1m", proof: { nonce, signature },
    })).toMatchObject({ ok: false });
    const nonce2 = (`0x${"88".repeat(32)}`) as `0x${string}`;
    await storePlanNonce(OWNER, nonce2, Date.now() + 60_000);
    const message2 = fastDcaPlanMessage({
      owner: account.address, sellToken: USDC, buyToken: WETH, chainId: 8453,
      amountPerRun: "5000000", totalCap: "15000000", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1m", nonce: nonce2,
    });
    const signature2 = await account.signTypedData({
      domain: planAuthDomain(8453), types: fastDcaPlanTypes, primaryType: "FastDcaPlan", message: message2,
    });
    expect(await verifyFastDcaPlan({
      owner: OWNER, chainId: 8453, sellToken: USDC, buyToken: WETH, amount: "5000000",
      capAmount: "15000000", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1h", proof: { nonce: nonce2, signature: signature2 },
    })).toMatchObject({ ok: false });
  });

  it("uses a per-run minimum when the stored floor is 0", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    await store.insert({ ...dcaRow("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", now), minBuyAmount: "0" });
    const report = await runDueDca(store, now, {
      privy: privy(),
      quote: async () => ({ ...quote(), toAmount: 10n, toAmountMin: 1n }),
      allowance: async () => 10n ** 18n,
    });
    expect(report[0]?.outcome).toBe("failed");
    expect(report[0]?.error).toMatch(/minimum output/);
  });
});

describe("L2 atomic multi-leg nonce reuse", () => {
  it("lets only one concurrent consume win for the same leg", async () => {
    const store = memoryAuthStore();
    const id = "nonce-1";
    await store.putNonce({ id, kind: "plan", owner: OWNER, expiresAt: Date.now() + 60_000 });
    expect(await store.consumePlan({ id, owner: OWNER, payloadHash: "abc", useKey: "a:1", now: Date.now() })).toBe(true);
    const [a, b] = await Promise.all([
      store.consumePlan({ id, owner: OWNER, payloadHash: "abc", useKey: "b:1", now: Date.now() }),
      store.consumePlan({ id, owner: OWNER, payloadHash: "abc", useKey: "b:1", now: Date.now() }),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(appendUsedKey("a:1,b:1", "b:1")).toBeNull();
    expect(readFileSync("src/lib/server/auth-store.ts", "utf8")).toMatch(/string_to_array/);
  });
});

describe("L3 push subscription owner bind", () => {
  it("refuses to reassign an endpoint to another owner without the auth secret", async () => {
    const st = memoryPushStore();
    expect(await st.save({ endpoint: "https://p/1", owner: "0xa", p256dh: "k", auth: "secret-a" })).toBe(true);
    expect(await st.save({ endpoint: "https://p/1", owner: "0xb", p256dh: "k2", auth: "other" })).toBe(false);
    expect(await st.ownerOf("https://p/1")).toBe("0xa");
    expect(await st.save({ endpoint: "https://p/1", owner: "0xb", p256dh: "k", auth: "secret-a" })).toBe(true);
    expect(await st.ownerOf("https://p/1")).toBe("0xb");
  });
});

describe("L8 reminder-only done and skip", () => {
  it("rejects done and skip on a delegated Auto-send row", async () => {
    const store = memoryStore();
    _setStore(store);
    _setAuthStore(memoryAuthStore());
    const token = await mintSession(SECRET, OWNER);
    const id = "11111111-1111-4111-8111-111111111111";
    await store.insert({
      id, owner: OWNER, mode: "delegated", label: "", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6,
      amount: "1000000", recipient: BOB, recipientLabel: "", cadence, expiresAt: Math.floor(Date.now() / 1000) + 86400,
      nextRunAt: Date.now() + 1000, status: "active", maxRuns: 4, totalCap: "4000000", spent: "0", delegated: true,
    });
    const { PATCH } = await import("@/app/api/schedules/[id]/route");
    const headers = { host: "app.test", authorization: `Bearer ${token}`, "content-type": "application/json" };
    expect((await PATCH(new Request(`https://app.test/api/schedules/${id}`, { method: "PATCH", headers, body: JSON.stringify({ action: "done" }) }), { params: Promise.resolve({ id }) })).status).toBe(409);
    expect((await PATCH(new Request(`https://app.test/api/schedules/${id}`, { method: "PATCH", headers, body: JSON.stringify({ action: "skip" }) }), { params: Promise.resolve({ id }) })).status).toBe(409);
    expect((await store.get(id))?.runs).toBe(0);
  });
});

describe("Zod jitless CSP", () => {
  it("turns on jitless mode before schemas run", async () => {
    const { z } = await import("@/lib/zod");
    expect(z.config().jitless).toBe(true);
    const { contentSecurityPolicy } = await import("@/lib/csp");
    expect(contentSecurityPolicy({ nonce: "abc" })).not.toMatch(/'unsafe-eval'/);
    expect(contentSecurityPolicy({ nonce: "abc" })).toMatch(/wasm-unsafe-eval/);
  });
});

describe("plan error copy", () => {
  it("strips amounts and addresses", () => {
    expect(plainPlanError("Quote failed for 0x833589fcd6edb6e08f4c7c32d4f71b54bda02913 amount 1250.5")).toBe("Quote failed for amount");
  });
});
