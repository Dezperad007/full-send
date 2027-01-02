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

import { memoryAuthStore, nonceId, _setAuthStore } from "@/lib/server/auth-store";
import { checkNonce, issueNonce, issueSession, mintSession, sessionAddress, SESSION_TTL } from "@/lib/server/session";
import { _setPlanVerifier, storePlanNonce, verifyAutoSendPlan, verifyFastDcaPlan } from "@/lib/server/plan-auth";
import { autoSendPlanMessage, autoSendPlanTypes, fastDcaPlanMessage, fastDcaPlanTypes, planAuthDomain } from "@/features/app/lib/plan-auth";
import { editPatch } from "@/lib/server/schedule-edit";
import { memoryStore, _setStore, type ScheduleRow } from "@/lib/server/schedule-store";
import { memoryDcaStore, _setDcaStore } from "@/lib/server/dca-store";
import { runDueDca } from "@/lib/server/dca-runner";
import { _setPrivyWalletClient, type PrivyWalletClient } from "@/lib/server/privy-wallet";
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

function authReq(token: string) {
  return new Request("https://app.test/api", { headers: { authorization: `Bearer ${token}`, host: "app.test" } });
}

afterEach(() => {
  _setAuthStore(null);
  _setStore(null);
  _setDcaStore(null);
  _setPrivyWalletClient(null);
  _setPlanVerifier(null);
  _resetRateLimits();
});

describe("session lifetime, SIWE nonce, revocation", () => {
  it("issues a 7-day session", () => {
    expect(SESSION_TTL).toBe(7 * 24 * 3600);
  });

  it("consumes a SIWE nonce once", async () => {
    const store = memoryAuthStore();
    _setAuthStore(store);
    const nonce = issueNonce(SECRET);
    expect(checkNonce(SECRET, nonce)).toBe(true);
    await store.putNonce({ id: nonceId(nonce), kind: "siwe", expiresAt: Date.now() + 60_000 });
    expect(await store.consumeSiwe(nonceId(nonce), Date.now())).toBe(true);
    expect(await store.consumeSiwe(nonceId(nonce), Date.now())).toBe(false);
  });

  it("rejects a revoked session version", async () => {
    const store = memoryAuthStore();
    _setAuthStore(store);
    const token = await mintSession(SECRET, OWNER);
    expect(await sessionAddress(authReq(token), SECRET)).toBe(OWNER);
    await store.bumpVersion(OWNER);
    expect(await sessionAddress(authReq(token), SECRET)).toBeNull();
    const next = await mintSession(SECRET, OWNER);
    expect(await sessionAddress(authReq(next), SECRET)).toBe(OWNER);
    expect(issueSession(SECRET, OWNER)).toBeTruthy();
  });
});

describe("EIP-712 plan authorization", () => {
  async function signAuto(nonce: `0x${string}`, over: Partial<{ amount: string; recipient: string; expiresAt: number }> = {}) {
    const message = autoSendPlanMessage({
      owner: account.address,
      recipients: [over.recipient ?? BOB],
      token: USDC,
      chainId: 8453,
      amounts: [over.amount ?? "1000000"],
      totalCap: "4000000",
      maxRuns: 4,
      expiresAt: over.expiresAt ?? Math.floor(Date.now() / 1000) + 86400,
      nonce,
    });
    const signature = await account.signTypedData({
      domain: planAuthDomain(8453),
      types: autoSendPlanTypes,
      primaryType: "AutoSendPlan",
      message,
    });
    return { message, signature };
  }

  it("accepts a valid Auto-send signature and rejects replay, tamper, and expiry", async () => {
    const store = memoryAuthStore();
    _setAuthStore(store);
    _setPlanVerifier(async (p) => verifyTypedData({ ...p, signature: p.signature } as never).catch(() => false));
    const nonce = (`0x${"11".repeat(32)}`) as `0x${string}`;
    const expiresAt = Math.floor(Date.now() / 1000) + 86400;
    await storePlanNonce(OWNER, nonce, Date.now() + 60_000);
    const { signature } = await signAuto(nonce, { expiresAt });
    const base = {
      owner: OWNER, chainId: 8453, token: USDC, recipient: BOB, amount: "1000000",
      totalCap: "4000000", maxRuns: 4, expiresAt, proof: { nonce, signature, recipients: [BOB], amounts: ["1000000"] },
    };
    expect(await verifyAutoSendPlan(base)).toEqual({ ok: true });
    expect(await verifyAutoSendPlan(base)).toMatchObject({ ok: false });

    const nonce2 = (`0x${"22".repeat(32)}`) as `0x${string}`;
    await storePlanNonce(OWNER, nonce2, Date.now() + 60_000);
    const signed = await signAuto(nonce2, { expiresAt });
    expect(await verifyAutoSendPlan({ ...base, amount: "2000000", proof: { nonce: nonce2, signature: signed.signature, recipients: [BOB], amounts: ["1000000"] } })).toMatchObject({ ok: false });

    const nonce3 = (`0x${"33".repeat(32)}`) as `0x${string}`;
    await storePlanNonce(OWNER, nonce3, Date.now() - 1);
    const expired = await signAuto(nonce3, { expiresAt });
    expect(await verifyAutoSendPlan({ ...base, proof: { nonce: nonce3, signature: expired.signature, recipients: [BOB], amounts: ["1000000"] } })).toMatchObject({ ok: false });

    const nonce4 = (`0x${"44".repeat(32)}`) as `0x${string}`;
    await storePlanNonce(OWNER, nonce4, Date.now() + 60_000);
    expect(await verifyAutoSendPlan({ ...base, proof: { nonce: nonce4, signature: "0xdead", recipients: [BOB], amounts: ["1000000"] } })).toMatchObject({ ok: false });
  });

  it("accepts a valid Fast DCA signature and rejects a tampered cap", async () => {
    const store = memoryAuthStore();
    _setAuthStore(store);
    _setPlanVerifier(async (p) => verifyTypedData({ ...p, signature: p.signature } as never).catch(() => false));
    const nonce = (`0x${"55".repeat(32)}`) as `0x${string}`;
    const expiresAt = Date.now() + 86400_000;
    await storePlanNonce(OWNER, nonce, Date.now() + 60_000);
    const message = fastDcaPlanMessage({
      owner: account.address, sellToken: USDC, buyToken: WETH, chainId: 8453,
      amountPerRun: "5000000", totalCap: "15000000", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1m", nonce,
    });
    const signature = await account.signTypedData({
      domain: planAuthDomain(8453), types: fastDcaPlanTypes, primaryType: "FastDcaPlan", message,
    });
    const ok = await verifyFastDcaPlan({
      owner: OWNER, chainId: 8453, sellToken: USDC, buyToken: WETH, amount: "5000000",
      capAmount: "15000000", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1m", proof: { nonce, signature },
    });
    expect(ok).toEqual({ ok: true });
    const nonceB = (`0x${"66".repeat(32)}`) as `0x${string}`;
    await storePlanNonce(OWNER, nonceB, Date.now() + 60_000);
    const messageB = fastDcaPlanMessage({
      owner: account.address, sellToken: USDC, buyToken: WETH, chainId: 8453,
      amountPerRun: "5000000", totalCap: "15000000", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1m", nonce: nonceB,
    });
    const signatureB = await account.signTypedData({
      domain: planAuthDomain(8453), types: fastDcaPlanTypes, primaryType: "FastDcaPlan", message: messageB,
    });
    expect(await verifyFastDcaPlan({
      owner: OWNER, chainId: 8453, sellToken: USDC, buyToken: WETH, amount: "5000000",
      capAmount: "99999999", maxRuns: 3, expiresAt, slippageBps: 50, freq: "1m", proof: { nonce: nonceB, signature: signatureB },
    })).toMatchObject({ ok: false });
  });
});

describe("delegated edit preservation", () => {
  it("keeps maxRuns and nextRunAt when only the label or end date changes", () => {
    const row = {
      id: "11111111-1111-4111-8111-111111111111", owner: OWNER, mode: "delegated", label: "old", chainId: 8453,
      token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "1000000", recipient: BOB, recipientLabel: "bob",
      groupId: null, groupLabel: null, cadence, permission: null, status: "active", runs: 1, maxRuns: 4,
      totalCap: "4000000", spent: "1000000", delegated: true, expiresAt: Math.floor(Date.now() / 1000) + 86400 * 10,
      nextRunAt: Date.now() + 3600_000, dueSince: null, lastTx: null, lastError: null, createdAt: new Date(), updatedAt: new Date(),
    } as ScheduleRow;
    const r = editPatch(row, { label: "new", groupLabel: "crew", expiresAt: row.expiresAt - 100 }, Date.now());
    expect(r.error).toBeUndefined();
    expect(r.patch?.maxRuns).toBe(4);
    expect(r.patch?.nextRunAt).toBe(row.nextRunAt);
    expect(r.patch?.label).toBe("new");
    expect(r.patch?.expiresAt).toBe(row.expiresAt - 100);
    expect(editPatch(row, { expiresAt: row.expiresAt + 100 }, Date.now()).error).toMatch(/sooner/);
  });
});

describe("approve wait in the DCA runner", () => {
  it("waits for the approve receipt before swapping and does not swap if approval fails", async () => {
    const store = memoryDcaStore();
    const now = Date.now();
    await store.insert({
      id: "22222222-2222-4222-8222-222222222222", owner: OWNER, engine: "privy", chainId: 8453,
      sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
      amount: "5000000", freq: "1m", maxRuns: 3, capAmount: "15000000", slippageBps: 50, minBuyAmount: "1",
      expiresAt: now + 86400_000, nextRunAt: now - 1, delegated: true,
    });
    const sent: string[] = [];
    const privy: PrivyWalletClient = {
      configured: true, missing: [],
      lookupWalletId: async () => "wallet_test",
      sendTransaction: async (p) => { sent.push(p.to); return { hash: ("0x" + "11".repeat(32)) as `0x${string}` }; },
    };
    const quote = async () => ({
      to: LIFI_DIAMOND[8453], data: "0xdeadbeef" as `0x${string}`, value: 0n,
      approvalAddress: LIFI_DIAMOND[8453], toAmount: 10n, toAmountMin: 9n,
    });
    const order: string[] = [];
    const ok = await runDueDca(store, now, {
      privy, quote, allowance: async () => 0n,
      waitReceipt: async () => { order.push("wait"); return { status: "success" }; },
    });
    expect(ok[0]?.outcome).toBe("executed");
    expect(order).toEqual(["wait"]);
    expect(sent).toHaveLength(2);

    const store2 = memoryDcaStore();
    await store2.insert({
      id: "33333333-3333-4333-8333-333333333333", owner: OWNER, engine: "privy", chainId: 8453,
      sellToken: USDC, sellSymbol: "USDC", sellDecimals: 6, buyToken: WETH, buySymbol: "WETH", buyDecimals: 18,
      amount: "5000000", freq: "1m", maxRuns: 3, capAmount: "15000000", slippageBps: 50, minBuyAmount: "1",
      expiresAt: now + 86400_000, nextRunAt: now - 1, delegated: true,
    });
    const sent2: string[] = [];
    const fail = await runDueDca(store2, now, {
      privy: { ...privy, sendTransaction: async (p) => { sent2.push(p.to); return { hash: ("0x" + "22".repeat(32)) as `0x${string}` }; } },
      quote, allowance: async () => 0n,
      waitReceipt: async () => ({ status: "reverted" }),
    });
    expect(fail[0]?.outcome).toBe("failed");
    expect(sent2).toHaveLength(1);
  });
});

describe("schedule resume/revoke and referrals auth", () => {
  it("resumes only paused schedules and clears delegated on revoke", async () => {
    const store = memoryStore();
    _setStore(store);
    _setAuthStore(memoryAuthStore());
    const token = await mintSession(SECRET, OWNER);
    const id = "11111111-1111-4111-8111-111111111111";
    await store.insert({
      id, owner: OWNER, mode: "delegated", label: "", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6,
      amount: "1000000", recipient: BOB, recipientLabel: "", cadence, expiresAt: Math.floor(Date.now() / 1000) + 86400,
      nextRunAt: Date.now() + 1000, status: "done", maxRuns: 4, totalCap: "4000000", spent: "0", delegated: true,
    });
    const { PATCH } = await import("@/app/api/schedules/[id]/route");
    const done = await PATCH(new Request(`https://app.test/api/schedules/${id}`, {
      method: "PATCH", headers: { host: "app.test", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "resume" }),
    }), { params: Promise.resolve({ id }) });
    expect(done.status).toBe(409);
    await store.update(id, { status: "paused" });
    const resumed = await PATCH(new Request(`https://app.test/api/schedules/${id}`, {
      method: "PATCH", headers: { host: "app.test", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "resume" }),
    }), { params: Promise.resolve({ id }) });
    expect(resumed.status).toBe(200);
    const revoked = await PATCH(new Request(`https://app.test/api/schedules/${id}`, {
      method: "PATCH", headers: { host: "app.test", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "revoke" }),
    }), { params: Promise.resolve({ id }) });
    expect(revoked.status).toBe(200);
    expect((await store.get(id))?.delegated).toBe(false);
    expect((await store.get(id))?.status).toBe("revoked");
  });

  it("requires a session to mint a referral code", async () => {
    _setAuthStore(memoryAuthStore());
    const { POST } = await import("@/app/api/referrals/route");
    const bare = await POST(new Request("https://app.test/api/referrals", {
      method: "POST", headers: { host: "app.test", "content-type": "application/json" }, body: JSON.stringify({ address: OWNER }),
    }));
    expect(bare.status).toBe(401);
    const token = await mintSession(SECRET, OWNER);
    const ok = await POST(new Request("https://app.test/api/referrals", {
      method: "POST", headers: { host: "app.test", authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}",
    }));
    expect(ok.status).toBe(200);
  });
});

describe("source constraints", () => {
  it("keeps production CSP free of vercel.live and documents Upstash", () => {
    const cfg = readFileSync("src/lib/csp.ts", "utf8") + readFileSync("src/proxy.ts", "utf8");
    expect(cfg).toMatch(/VERCEL_ENV === "preview"/);
    expect(cfg).toMatch(/vercelLive/);
    expect(readFileSync("next.config.ts", "utf8")).not.toMatch(/unsafe-inline/);
    expect(readFileSync(".env.example", "utf8")).toMatch(/UPSTASH_REDIS_REST_URL/);
    expect(readFileSync("src/lib/server/guard.ts", "utf8")).toMatch(/upstashUrl && upstashToken/);
    expect(readFileSync("scripts/verify-live.sh", "utf8")).toMatch(/\/tmp\/pp\/node_modules/);
    expect(readFileSync("src/app/api/dca/cow/route.ts", "utf8")).toMatch(/programmaticOrders/);
    expect(readFileSync("src/app/api/dca/cow/route.ts", "utf8")).not.toMatch(/twapOrders\(/);
  });
});
