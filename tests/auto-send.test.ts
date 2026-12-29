import { afterEach, describe, expect, it, vi } from "vitest";

const SECRET = vi.hoisted(() => {
  process.env.CRON_SECRET = "cron-secret-0123456789";
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  return "cron-secret-0123456789";
});

import { guardAutoSendRun, validateAutoSendCreate } from "@/features/app/lib/auto-send";
import { memoryStore, _setStore, type ScheduleRow } from "@/lib/server/schedule-store";
import { runDueAutoSend } from "@/lib/server/auto-send-runner";
import { runDue } from "@/lib/server/schedule-runner";
import { hasBuilderSuffix } from "@/lib/base-attribution";
import type { PrivyWalletClient } from "@/lib/server/privy-wallet";
import type { Cadence } from "@/features/app/lib/schedule";

const OWNER = "0x1111111111111111111111111111111111111111";
const BOB = "0x2222222222222222222222222222222222222222";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const NOW = Date.UTC(2026, 11, 28, 12);
const cadence: Cadence = { freq: "daily", hourUtc: 15 };

function row(o: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: "11111111-1111-4111-8111-111111111111", owner: OWNER, mode: "delegated", label: "", chainId: 8453,
    token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "1000000", recipient: BOB, recipientLabel: "bob",
    groupId: null, groupLabel: null, cadence, permission: null, status: "active", runs: 0, maxRuns: 4,
    totalCap: "4000000", spent: "0", delegated: true, expiresAt: Math.floor(NOW / 1000) + 86400 * 10,
    nextRunAt: NOW - 1, dueSince: null, lastTx: null, lastError: null, createdAt: new Date(), updatedAt: new Date(),
    ...o,
  };
}

afterEach(() => { _setStore(null); });

describe("auto-send caps", () => {
  const base = { amount: "1000000", totalCap: "4000000", maxRuns: 4, expiresAt: Math.floor(NOW / 1000) + 86400, recipient: BOB, token: USDC, chainId: 8453, delegated: true };
  it("rejects unlimited runs, missing caps, and caps above amount × max runs", () => {
    expect(validateAutoSendCreate(base, Math.floor(NOW / 1000))).toBeNull();
    expect(validateAutoSendCreate({ ...base, maxRuns: null }, Math.floor(NOW / 1000))).toMatch(/finite|Unlimited/i);
    expect(validateAutoSendCreate({ ...base, totalCap: "" }, Math.floor(NOW / 1000))).toMatch(/cap/i);
    expect(validateAutoSendCreate({ ...base, totalCap: "5000000" }, Math.floor(NOW / 1000))).toMatch(/cannot be higher/i);
    expect(validateAutoSendCreate({ ...base, expiresAt: Math.floor(NOW / 1000) + 400 * 86400 }, Math.floor(NOW / 1000))).toMatch(/year/i);
    expect(validateAutoSendCreate({ ...base, delegated: false }, Math.floor(NOW / 1000))).toMatch(/approval/i);
  });
  it("halts when the cap, max runs, expiry, or recipient lock fails", () => {
    const ok = {
      nowSec: Math.floor(NOW / 1000), status: "active", mode: "delegated", delegated: true, owner: OWNER,
      recipient: BOB, storedRecipient: BOB, token: USDC, storedToken: USDC, chainId: 8453, storedChainId: 8453,
      amount: 1000000n, storedAmount: 1000000n, spent: 0n, totalCap: 4000000n, runs: 0, maxRuns: 4, expiresAt: Math.floor(NOW / 1000) + 100,
    };
    expect(guardAutoSendRun(ok).ok).toBe(true);
    expect(guardAutoSendRun({ ...ok, spent: 4000000n })).toMatchObject({ ok: false, terminal: true });
    expect(guardAutoSendRun({ ...ok, runs: 4 })).toMatchObject({ ok: false, terminal: true });
    expect(guardAutoSendRun({ ...ok, nowSec: ok.expiresAt })).toMatchObject({ ok: false, terminal: true });
    expect(guardAutoSendRun({ ...ok, recipient: "0x3333333333333333333333333333333333333333" }).ok).toBe(false);
  });
});

describe("auto-send runner", () => {
  it("claims once, sends the exact transfer with builder code, and does not double-send", async () => {
    const store = memoryStore();
    _setStore(store);
    await store.insert(row());
    const sent: { to: string; data: string; value: bigint }[] = [];
    const privy: PrivyWalletClient = {
      configured: true, missing: [],
      lookupWalletId: async () => "wallet_test",
      sendTransaction: async (p) => { sent.push({ to: p.to, data: p.data, value: p.value }); return { hash: ("0x" + "22".repeat(32)) as `0x${string}` }; },
    };
    const first = await runDueAutoSend(store, NOW, { privy });
    expect(first[0]?.outcome).toBe("executed");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to.toLowerCase()).toBe(USDC);
    expect(sent[0]?.value).toBe(0n);
    expect(hasBuilderSuffix(sent[0]!.data)).toBe(true);
    expect(sent[0]!.data.toLowerCase()).not.toContain("ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff");
    const second = await runDueAutoSend(store, NOW, { privy });
    expect(second).toHaveLength(0);
    expect((await store.get(row().id))?.runs).toBe(1);
    expect((await store.get(row().id))?.spent).toBe("1000000");
  });

  it("does not let the Coinbase Auto-pay runner execute delegated rows", async () => {
    const store = memoryStore();
    await store.insert(row({ nextRunAt: NOW - 1 }));
    const report = await runDue(store, NOW, async () => { throw new Error("autopay must not run"); });
    expect(report).toHaveLength(0);
    expect((await store.get(row().id))?.runs).toBe(0);
  });
});

describe("auto-send cron auth", () => {
  it("returns 401 without or with bad auth, and 200 with a valid bearer", async () => {
    const { GET } = await import("@/app/api/cron/dca/route");
    expect((await GET(new Request("https://app.test/api/cron/dca"))).status).toBe(401);
    expect((await GET(new Request("https://app.test/api/cron/dca", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    const ok = await GET(new Request("https://app.test/api/cron/dca", { headers: { authorization: `Bearer ${SECRET}` } }));
    expect(ok.status).toBe(200);
  });
});
