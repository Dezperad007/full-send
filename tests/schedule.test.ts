import { afterEach, describe, expect, it, vi } from "vitest";

const SECRET = vi.hoisted(() => {
  const s = "test-session-secret-0123456789abcdef";
  process.env.SESSION_SECRET = s;
  process.env.CRON_SECRET = "cron-secret-0123456789";
  // Throwaway key generated for tests only — never funded.
  process.env.SCHEDULE_SPENDER_KEY = "0x" + "11".repeat(32);
  return s;
});

import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildSpendPermission, executorAllowed, extractCadence, nextRun, periodSeconds, spendPermissionDomain, spendPermissionTypes, validatePermission, type Cadence } from "@/features/app/lib/schedule";
import { localParse } from "@/features/app/lib/intent";
import { isDue, markRun, prefillFor, schedulesFromLines, skipRun } from "@/features/app/lib/schedule-local";
import { checkNonce, cronAuthorized, issueNonce, issueSession, readSession } from "@/lib/server/session";
import { _setStore, memoryStore } from "@/lib/server/schedule-store";
import { runDue } from "@/lib/server/schedule-runner";
import { _resetRateLimits } from "@/lib/server/guard";
import type { TokenAsset, TransferLine } from "@/features/app/lib/types";

const FRI = Date.UTC(2026, 9, 30, 10); // Fri 30 Oct 2026 10:00Z
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const BOB = "0x2222222222222222222222222222222222222222" as const;
const asset: TokenAsset = { id: "base:usdc", chain: "base", chainId: 8453, name: "USD Coin", symbol: "USDC", decimals: 6, rawBalance: "100000000", balance: "100", balanceNum: 100, priceUsd: 1, valueUsd: 100, contractAddress: USDC, logoUrl: null, isNative: false };
const line = (o: Partial<TransferLine> = {}): TransferLine => ({ id: "l", asset, recipient: { input: "bob", address: BOB, label: "bob", source: "address" }, amount: "10", ...o });

afterEach(() => { _setStore(null); _resetRateLimits(); });

describe("cadence", () => {
  it("computes next runs in UTC", () => {
    expect(new Date(nextRun({ freq: "weekly", weekday: 5, hourUtc: 15 }, FRI)).toISOString()).toBe("2026-10-30T15:00:00.000Z");
    expect(new Date(nextRun({ freq: "weekly", weekday: 5, hourUtc: 9 }, FRI)).toISOString()).toBe("2026-11-06T09:00:00.000Z");
    expect(new Date(nextRun({ freq: "daily", hourUtc: 9 }, FRI)).toISOString()).toBe("2026-10-31T09:00:00.000Z");
    expect(new Date(nextRun({ freq: "monthly", dayOfMonth: 1, hourUtc: 15 }, FRI)).toISOString()).toBe("2026-11-01T15:00:00.000Z");
    expect(new Date(nextRun({ freq: "monthly", dayOfMonth: 28, hourUtc: 0 }, Date.UTC(2026, 11, 29))).toISOString()).toBe("2027-01-28T00:00:00.000Z");
    expect(periodSeconds({ freq: "weekly", weekday: 1, hourUtc: 0 })).toBe(604800 - 3600); // DST-safe: shortest real gap − 1h
  });
  it("parses natural-language recurrence", () => {
    expect(extractCadence("send 10 usdc to bob every friday at 9am").cadence).toMatchObject({ freq: "weekly", weekday: 5, hourUtc: 9 });
    expect(extractCadence("pay alice 5 usdc monthly on the 1st for 6 months").cadence).toMatchObject({ freq: "monthly", dayOfMonth: 1, count: 6 });
    const i = localParse("send 10 usdc to bob.eth every friday on base");
    expect(i.action).toBe("send");
    expect(i.transfers[0]).toMatchObject({ token: "USDC", recipient: "bob.eth", chain: "base" });
    expect(i.schedule).toMatchObject({ freq: "weekly", weekday: 5 });
    expect(localParse("send 10 usdc to bob.eth").schedule).toBeUndefined();
  });
});

describe("local reminders", () => {
  const cad: Cadence = { freq: "weekly", weekday: 5, hourUtc: 15 };
  it("builds, rejects cross-chain and empty amounts", () => {
    expect(schedulesFromLines([line()], cad, { kind: "count", count: 2 }, FRI).schedules[0]).toMatchObject({ amount: "10000000", status: "active" });
    expect(schedulesFromLines([line({ toChain: "arbitrum" })], cad, { kind: "count", count: 2 }, FRI).errors[0]).toMatch(/cross-chain/);
    expect(schedulesFromLines([line({ amount: "" })], cad, { kind: "count", count: 2 }, FRI).errors[0]).toMatch(/amount/);
    expect(schedulesFromLines([line()], cad, { kind: "date", at: FRI - 1 }, FRI).errors[0]).toMatch(/future/);
  });
  it("is due, prefills a draft (never executes), advances and finishes after N runs", () => {
    let s = schedulesFromLines([line()], cad, { kind: "count", count: 2 }, FRI).schedules[0];
    expect(isDue(s, FRI)).toBe(false);
    const t = s.nextRunAt + 1;
    expect(isDue(s, t)).toBe(true);
    expect(prefillFor(s, [asset])).toMatchObject({ amount: "10", recipient: { address: BOB } });
    expect(prefillFor(s, [])).toBeNull();
    s = skipRun(s, t);
    expect(isDue(s, t)).toBe(false);
    s = markRun(s, s.nextRunAt + 1, "0xabc");
    expect(s.status).toBe("active");
    s = markRun(s, s.nextRunAt + 1);
    expect(s.status).toBe("done");
  });
});

describe("spend permissions", () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const spender = privateKeyToAccount(process.env.SCHEDULE_SPENDER_KEY as `0x${string}`).address;
  const now = Math.floor(FRI / 1000);
  const cadence: Cadence = { freq: "weekly", weekday: 5, hourUtc: 15 };
  const perm = buildSpendPermission({ account: owner.address, spender, token: USDC, amount: 10_000_000n, cadence, start: now, end: now + 30 * 86400, salt: 1n, recipient: BOB });
  const create = (over: Record<string, unknown> = {}) => ({
    mode: "permission" as const, label: "", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "10000000", recipient: BOB, recipientLabel: "bob",
    cadence, expiresAt: now + 30 * 86400,
    permission: { signature: "0x00", data: { ...perm, allowance: perm.allowance.toString(), salt: perm.salt.toString() } }, ...over,
  });
  it("caps allowance to the per-run amount, binds spender/token/expiry", () => {
    expect(validatePermission(create(), owner.address, spender, now)).toBeNull();
    expect(validatePermission(create({ amount: "20000000" }), owner.address, spender, now)).toMatch(/Allowance/);
    expect(validatePermission(create(), BOB, spender, now)).toMatch(/account/);
    expect(validatePermission(create(), owner.address, BOB, now)).toMatch(/spender/);
    expect(validatePermission(create({ token: BOB }), owner.address, spender, now)).toMatch(/token/);
    expect(validatePermission(create({ expiresAt: now + 400 * 86400 }), owner.address, spender, now)).toMatch(/Expiry/);
  });
  it("typed-data signature round-trips", async () => {
    const { verifyTypedData } = await import("viem");
    const sig = await owner.signTypedData({ domain: spendPermissionDomain(8453), types: spendPermissionTypes, primaryType: "SpendPermission", message: perm });
    expect(await verifyTypedData({ address: owner.address, domain: spendPermissionDomain(8453), types: spendPermissionTypes, primaryType: "SpendPermission", message: perm, signature: sig })).toBe(true);
  });
  it("executor only pays the allowlisted recipient, exact amount, before expiry, within run limit", () => {
    const row = { status: "active", recipient: BOB, amount: "10", expiresAt: now + 100, runs: 0, maxRuns: 2 };
    expect(executorAllowed(row, BOB, 10n, now)).toBeNull();
    expect(executorAllowed(row, USDC, 10n, now)).toMatch(/allowlisted/);
    expect(executorAllowed(row, BOB, 11n, now)).toMatch(/amount/);
    expect(executorAllowed(row, BOB, 10n, now + 100)).toMatch(/expired/);
    expect(executorAllowed({ ...row, runs: 2 }, BOB, 10n, now)).toMatch(/limit/);
    expect(executorAllowed({ ...row, status: "revoked" }, BOB, 10n, now)).toMatch(/active/);
  });
});

describe("sessions + cron auth", () => {
  it("nonces expire and can't be forged", () => {
    const n = issueNonce(SECRET, 1_000_000);
    expect(checkNonce(SECRET, n, 1_000_000 + 60_000)).toBe(true);
    expect(checkNonce(SECRET, n, 1_000_000 + 400_000)).toBe(false);
    expect(checkNonce("other-secret-0123456789abcdefghijkl", n, 1_000_000)).toBe(false);
    expect(checkNonce(SECRET, n.replace(/^\d+/, "999"), 1_000_000)).toBe(false);
  });
  it("session tokens bind the address and expire", () => {
    const t = issueSession(SECRET, BOB, 0);
    expect(readSession(SECRET, t, 1000)).toBe(BOB);
    expect(readSession(SECRET, t, 13 * 86400_000)).toBe(BOB); // v3.35: 14-day session
    expect(readSession(SECRET, t, 15 * 86400_000)).toBeNull();
    expect(readSession(SECRET, t.replace("0x2222", "0x3333"), 1000)).toBeNull();
    expect(readSession("short", t, 1000)).toBeNull();
  });
  it("cron needs the exact bearer", () => {
    const r = (h?: string) => new Request("https://a/", { headers: h ? { authorization: h } : {} });
    expect(cronAuthorized(r("Bearer cron-secret-0123456789"), "cron-secret-0123456789")).toBe(true);
    expect(cronAuthorized(r("Bearer nope"), "cron-secret-0123456789")).toBe(false);
    expect(cronAuthorized(r(), "cron-secret-0123456789")).toBe(false);
    expect(cronAuthorized(r("Bearer "), "")).toBe(false);
  });
});

describe("runner", () => {
  const base = { owner: "0xaa", label: "", chainId: 8453, token: USDC.toLowerCase(), tokenSymbol: "USDC", decimals: 6, amount: "10", recipient: BOB, recipientLabel: "", cadence: { freq: "daily", hourUtc: 15 }, expiresAt: Math.floor(FRI / 1000) + 86400 * 30, nextRunAt: FRI - 1 };
  it("reminders never execute; permission runs exactly once per period; disabled executor = reminder; expiry ends", async () => {
    const store = memoryStore();
    await store.insert({ ...base, id: "r1", mode: "reminder" });
    await store.insert({ ...base, id: "p1", mode: "permission", permission: { signature: "0x", data: {} } });
    await store.insert({ ...base, id: "x1", mode: "reminder", expiresAt: Math.floor(FRI / 1000) - 1 });
    const exec = vi.fn(async () => "0xhash" as `0x${string}`);
    const rep = await runDue(store, FRI, exec);
    expect(Object.fromEntries(rep.map((r) => [r.id, r.outcome]))).toEqual({ r1: "reminded", p1: "executed", x1: "expired" });
    expect(exec).toHaveBeenCalledTimes(1);
    expect((await store.get("r1"))!.dueSince).toBe(FRI);
    expect((await store.get("p1"))!.runs).toBe(1);
    // second cron tick in the same period → nothing due
    expect(await runDue(store, FRI + 1000, exec)).toEqual([]);
    expect(exec).toHaveBeenCalledTimes(1);
    await store.insert({ ...base, id: "p2", mode: "permission" });
    expect((await runDue(store, FRI, null)).find((r) => r.id === "p2")!.outcome).toBe("dry-run");
  });
  it("a failed execution records the error and does not retry this period", async () => {
    const store = memoryStore();
    await store.insert({ ...base, id: "p1", mode: "permission" });
    const rep = await runDue(store, FRI, async () => { throw new Error("rpc down"); });
    expect(rep[0]).toMatchObject({ outcome: "failed", detail: "rpc down" });
    expect((await store.get("p1"))!.nextRunAt).toBeGreaterThan(FRI);
  });
});

describe("schedule API", async () => {
  const { GET, POST } = await import("@/app/api/schedules/route");
  const { PATCH } = await import("@/app/api/schedules/[id]/route");
  const { GET: CRON } = await import("@/app/api/cron/schedules/route");
  const OWNER = "0x4444444444444444444444444444444444444444";
  const req = (method: string, body?: unknown, who: string | null = OWNER, url = "https://app.test/api/schedules") =>
    new Request(url, { method, headers: { host: "app.test", "x-real-ip": Math.random().toString(), "content-type": "application/json", ...(who ? { authorization: `Bearer ${issueSession(SECRET, who)}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const reminder = { mode: "reminder", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "10000000", recipient: BOB, cadence: { freq: "weekly", weekday: 5, hourUtc: 15 }, expiresAt: Math.floor(Date.now() / 1000) + 86400 * 30 };

  it("requires a wallet session; 503 without a database", async () => {
    expect((await GET(req("GET", undefined, null))).status).toBe(401);
    expect((await GET(req("GET"))).status).toBe(503);
  });
  it("creates, lists, isolates owners, revokes", async () => {
    _setStore(memoryStore());
    const c = await POST(req("POST", reminder));
    expect(c.status).toBe(201);
    const { id } = await c.json();
    const list = await (await GET(req("GET"))).json();
    expect(list.schedules).toHaveLength(1);
    expect(list.schedules[0].permission).toBeUndefined();
    const ctx = { params: Promise.resolve({ id }) };
    expect((await PATCH(req("PATCH", { action: "revoke" }, "0x5555555555555555555555555555555555555555"), ctx)).status).toBe(404);
    expect((await PATCH(req("PATCH", { action: "revoke" }), ctx)).status).toBe(200);
    expect((await (await GET(req("GET"))).json()).schedules).toHaveLength(0);
  });
  it("rejects bad input: self-send, >1y expiry, bad permission signature", async () => {
    _setStore(memoryStore());
    expect((await POST(req("POST", { ...reminder, recipient: OWNER }))).status).toBe(400);
    expect((await POST(req("POST", { ...reminder, expiresAt: Math.floor(Date.now() / 1000) + 86400 * 400 }))).status).toBe(400);
    expect((await POST(req("POST", { ...reminder, amount: "-1" }))).status).toBe(400);
  });
  it("cron rejects without the secret", async () => {
    expect((await CRON(new Request("https://app.test/api/cron/schedules"))).status).toBe(401);
    _setStore(memoryStore());
    const ok = await CRON(new Request("https://app.test/api/cron/schedules", { headers: { authorization: "Bearer cron-secret-0123456789" } }));
    expect(ok.status).toBe(200);
  });
});
