import { afterEach, describe, expect, it, vi } from "vitest";

const SECRET = vi.hoisted(() => {
  const s = "test-session-secret-0123456789abcdef";
  process.env.SESSION_SECRET = s;
  process.env.CRON_SECRET = "cron-secret-0123456789";
  process.env.SCHEDULE_SPENDER_KEY = "0x" + "11".repeat(32); // throwaway, never funded
  process.env.SCHEDULE_EXECUTOR_ENABLED = "true";
  return s;
});

import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { buildSpendPermission, recipientExtraData, validatePermission, type Cadence } from "@/features/app/lib/schedule";
import { approvalSummary, failReason, periodLabel, runSummary } from "@/features/app/lib/autopay";
import type { LocalSchedule } from "@/features/app/lib/schedule-local";
import { autopayMessages } from "@/lib/server/autopay-notify";
import { executorChainAllowed, executorChainIds } from "@/lib/server/autopay-chain";
import { _setRunStore, memoryRunStore } from "@/lib/server/autopay-runs";
import { AutopayError, buildExecutor, executeSpend, runDue, type RunEvent } from "@/lib/server/schedule-runner";
import { _setStore, memoryStore, type ScheduleRow } from "@/lib/server/schedule-store";
import { issueSession } from "@/lib/server/session";
import { _resetRateLimits } from "@/lib/server/guard";

const SPENDER = privateKeyToAccount(("0x" + "11".repeat(32)) as Hex);
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913".toLowerCase() as Hex;
const OWNER = "0x4444444444444444444444444444444444444444" as const;
const BOB = "0x2222222222222222222222222222222222222222" as const;
const EVE = "0x3333333333333333333333333333333333333333" as const;
const cadence: Cadence = { freq: "weekly", weekday: 5, hourUtc: 15 };
const NOW = Date.UTC(2026, 10, 12, 12);
const nowSec = Math.floor(NOW / 1000);

const perm = buildSpendPermission({ account: OWNER, spender: SPENDER.address, token: USDC, amount: 10_000_000n, cadence, start: nowSec, end: nowSec + 30 * 86400, salt: 1n, recipient: BOB });
const row = (o: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: "11111111-1111-4111-8111-111111111111", owner: OWNER, mode: "permission", label: "rent", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "10000000",
  recipient: BOB, recipientLabel: "bob", cadence, status: "active", runs: 0, maxRuns: null, expiresAt: nowSec + 30 * 86400, nextRunAt: 1, dueSince: null, lastTx: null, lastError: null,
  groupId: null, groupLabel: null, updatedAt: new Date(),
  permission: { signature: "0x00", data: { ...perm, allowance: perm.allowance.toString(), salt: perm.salt.toString() } }, ...o,
} as ScheduleRow);

type Calls = { sent: string[] };
function fakeClients(o: { revoked?: boolean; approved?: boolean; spent?: bigint; balance?: bigint; owner?: boolean | null } = {}) {
  const c: Calls = { sent: [] };
  const pub = {
    getBalance: async () => o.balance ?? 10n ** 17n,
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === "isRevoked") return o.revoked ?? false;
      if (functionName === "isApproved") return o.approved ?? true;
      if (functionName === "isOwnerAddress") { if (o.owner === null) throw new Error("no code"); return o.owner ?? true; }
      if (functionName === "getCurrentPeriod") return { start: 0, end: 0, spend: o.spent ?? 0n };
      throw new Error("unexpected " + functionName);
    },
    call: async () => ({ data: "0x" }),
    waitForTransactionReceipt: async () => ({ status: "success" }),
  };
  const wallet = { chain: undefined, sendTransaction: async (t: { to: string }) => { c.sent.push(t.to.toLowerCase()); return ("0x" + String(c.sent.length).padStart(64, "0")) as Hex; } };
  return { pub: pub as never, wallet: wallet as never, calls: c };
}

afterEach(() => { _setStore(null); _setRunStore(null); _resetRateLimits(); });

describe("v3.42 permission is bound to its one recipient", () => {
  const create = (over: Record<string, unknown> = {}) => ({ mode: "permission" as const, label: "", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "10000000", recipient: BOB, recipientLabel: "bob", cadence, expiresAt: nowSec + 30 * 86400, permission: { signature: "0x00", data: { ...perm, allowance: perm.allowance.toString(), salt: perm.salt.toString() } }, ...over });
  it("extraData commits to the recipient; any other recipient fails validation", () => {
    expect(perm.extraData).toBe(recipientExtraData(BOB));
    expect(recipientExtraData(BOB)).toMatch(/^0x[0-9a-f]{40}$/);
    expect(validatePermission(create(), OWNER, SPENDER.address, nowSec)).toBeNull();
    expect(validatePermission(create({ recipient: EVE }), OWNER, SPENDER.address, nowSec)).toMatch(/recipient/);
  });
});

describe("v3.42 executor guards (nothing is sent when a guard trips)", () => {
  it("happy path: spend then forward to the bound recipient only", async () => {
    const k = fakeClients();
    const hooks = { setPending: vi.fn(async () => {}) };
    const r = await executeSpend({ account: SPENDER, ...k }, row(), hooks, nowSec);
    expect(r.tx).toMatch(/^0x/);
    // spend → manager; forward → ERC-20 contract (transfer to BOB encoded)
    expect(k.calls.sent).toEqual(["0xf85210b21cc50302f477ba56686d2019dc9b67ad", USDC]);
    expect(hooks.setPending).toHaveBeenLastCalledWith(null);
  });
  it("wrong recipient (row tampered) → GUARD, no tx", async () => {
    const k = fakeClients();
    await expect(executeSpend({ account: SPENDER, ...k }, row({ recipient: EVE }), undefined, nowSec)).rejects.toMatchObject({ code: "GUARD" });
    expect(k.calls.sent).toEqual([]);
  });
  it("amount above the signed allowance → GUARD; lowering is allowed", async () => {
    const k = fakeClients();
    await expect(executeSpend({ account: SPENDER, ...k }, row({ amount: "10000001" }), undefined, nowSec)).rejects.toMatchObject({ code: "GUARD" });
    expect(k.calls.sent).toEqual([]);
    await expect(executeSpend({ account: SPENDER, ...fakeClients() }, row({ amount: "5000000" }), undefined, nowSec)).resolves.toBeTruthy();
  });
  it("spender / token / account mismatches → GUARD", async () => {
    const other = privateKeyToAccount(("0x" + "22".repeat(32)) as Hex);
    for (const [acct, r] of [[other, row()], [SPENDER, row({ token: BOB })], [SPENDER, row({ owner: EVE })]] as const) {
      const k = fakeClients();
      await expect(executeSpend({ account: acct, ...k }, r, undefined, nowSec)).rejects.toMatchObject({ code: "GUARD" });
      expect(k.calls.sent).toEqual([]);
    }
  });
  it("revoked onchain → REVOKED; cap used → CAP; unfunded spender → UNFUNDED; wallet without manager → NOT_OWNER", async () => {
    for (const [o, code] of [[{ revoked: true }, "REVOKED"], [{ spent: 10_000_000n }, "CAP"], [{ balance: 0n }, "UNFUNDED"], [{ owner: false }, "NOT_OWNER"]] as const) {
      const k = fakeClients(o);
      await expect(executeSpend({ account: SPENDER, ...k }, row(), undefined, nowSec)).rejects.toMatchObject({ code });
      expect(k.calls.sent).toEqual([]);
    }
  });
  it("first run approves the signature onchain; later runs don't", async () => {
    const k = fakeClients({ approved: false });
    await executeSpend({ account: SPENDER, ...k }, row(), undefined, nowSec);
    expect(k.calls.sent).toHaveLength(3);
  });
  it("expired / run-limit rows never execute", async () => {
    const k = fakeClients();
    await expect(executeSpend({ account: SPENDER, ...k }, row({ expiresAt: nowSec - 1 }), undefined, nowSec)).rejects.toMatchObject({ code: "GUARD" });
    await expect(executeSpend({ account: SPENDER, ...k }, row({ runs: 3, maxRuns: 3 }), undefined, nowSec)).rejects.toMatchObject({ code: "GUARD" });
    expect(k.calls.sent).toEqual([]);
  });
  it("forward failure keeps a pending marker and the next attempt forwards only (no second spend)", async () => {
    let fail = true;
    const k = fakeClients();
    const wallet = { chain: undefined, sendTransaction: async (t: { to: string }) => { k.calls.sent.push(t.to.toLowerCase()); if (fail && t.to.toLowerCase() === USDC) throw new Error("rpc"); return ("0x" + "ab".repeat(32)) as Hex; } };
    let pending: unknown = null;
    const hooks = { setPending: async (p: unknown) => { pending = p; } };
    await expect(executeSpend({ account: SPENDER, pub: k.pub, wallet: wallet as never }, row(), hooks, nowSec)).rejects.toMatchObject({ code: "FORWARD_PENDING" });
    expect(pending).toMatchObject({ value: "10000000" });
    fail = false;
    k.calls.sent.length = 0;
    const withPending = row({ permission: { ...(row().permission as object), pendingForward: pending } as never });
    await executeSpend({ account: SPENDER, pub: k.pub, wallet: wallet as never }, withPending, hooks, nowSec);
    expect(k.calls.sent).toEqual([USDC]); // forward only
    expect(pending).toBeNull();
  });
});

describe("v3.42 chain allowlist (test chain can't be reached in production)", () => {
  it("defaults to Base mainnet only", () => {
    expect(executorChainIds()).toEqual([8453]);
    expect(executorChainAllowed(8453)).toBe(true);
    expect(executorChainAllowed(84532)).toBe(false);
    expect(executorChainAllowed(1)).toBe(false);
  });
  it("executor refuses a chain outside its allowlist", async () => {
    const k = fakeClients();
    const ex = buildExecutor(SPENDER, () => ({ pub: k.pub, wallet: k.wallet }), (id) => id === 8453);
    await expect(ex(row({ chainId: 84532 }))).rejects.toBeInstanceOf(AutopayError);
    expect(k.calls.sent).toEqual([]);
  });
});

describe("v3.42 runner: history, revoke, never blocks on a sink error", () => {
  it("records executed and failed events", async () => {
    const store = memoryStore();
    await store.insert(row() as never);
    const events: RunEvent[] = [];
    const rep = await runDue(store, NOW, async () => ({ tx: "0xaa" as Hex, spendTx: "0xbb" as Hex }), 50, async (e) => { events.push(e); });
    expect(rep[0]).toMatchObject({ outcome: "executed", owner: OWNER });
    expect(events[0]).toMatchObject({ status: "executed", tx: "0xaa", spendTx: "0xbb", recipient: BOB, amount: "10000000" });
    expect((await store.get(row().id))!.runs).toBe(1);
  });
  it("REVOKED marks the schedule revoked and it is never picked up again", async () => {
    const store = memoryStore();
    await store.insert(row() as never);
    const events: RunEvent[] = [];
    const exec = async () => { throw new AutopayError("REVOKED", "Auto-pay was revoked in your wallet"); };
    const rep = await runDue(store, NOW, exec, 50, async (e) => { events.push(e); });
    expect(rep[0]).toMatchObject({ outcome: "failed", code: "REVOKED" });
    expect((await store.get(row().id))!.status).toBe("revoked");
    expect(events[0].status).toBe("revoked");
    expect(await runDue(store, NOW + 10 ** 10, exec)).toEqual([]);
  });
  it("a throwing history sink never breaks a payment run", async () => {
    const store = memoryStore();
    await store.insert(row() as never);
    const rep = await runDue(store, NOW, async () => "0xaa" as Hex, 50, async () => { throw new Error("db down"); });
    expect(rep[0].outcome).toBe("executed");
  });
  it("executor disabled → permission schedules fall back to a reminder-style claim (dry-run)", async () => {
    const store = memoryStore();
    await store.insert(row() as never);
    expect((await runDue(store, NOW, null))[0].outcome).toBe("dry-run");
  });
});

describe("v3.42 notifications", () => {
  it("one generic message per wallet; no amounts or addresses", () => {
    const ev = (status: RunEvent["status"]): RunEvent => ({ owner: OWNER, scheduleId: "s", label: "rent", chainId: 8453, symbol: "USDC", decimals: 6, amount: "10000000", recipient: BOB, status, at: NOW });
    const m = autopayMessages([
      { id: "a", outcome: "executed", owner: OWNER, event: ev("executed") },
      { id: "b", outcome: "executed", owner: OWNER, event: ev("executed") },
      { id: "c", outcome: "failed", owner: EVE, event: ev("failed") },
      { id: "d", outcome: "reminded" },
    ]);
    expect(m.size).toBe(2);
    expect(m.get(OWNER)!.body).toMatch(/2 Auto-pay payments sent/);
    expect(m.get(EVE)!.title).toMatch(/needs a look/);
    for (const v of m.values()) expect(JSON.stringify(v)).not.toMatch(/0x|USDC|10/);
  });
});

describe("v3.42 approval screen + history copy", () => {
  const leg = (id: string, label: string, address: string, amount: string): LocalSchedule => ({
    id, mode: "permission", chain: "base", chainId: 8453, token: USDC, symbol: "USDC", decimals: 6, amount, recipient: { input: label, address: address as Hex, label, source: "address" },
    cadence, createdAt: NOW, expiresAt: NOW + 30 * 86400_000, nextRunAt: NOW, runs: 0, status: "active",
  });
  it("shows token, cap per period, every recipient, end date and revoke", () => {
    const s = approvalSummary([leg("1", "bob", BOB, "10000000"), leg("2", "eve", EVE, "5000000")], "UTC");
    expect(s.tokens).toBe("USDC");
    expect(s.caps).toEqual(["15 USDC per week"]);
    expect(s.lines.map((l) => l.label)).toEqual(["bob", "eve"]);
    expect(s.signatures).toBe(2);
    expect(s.endsOn).toMatch(/2026/);
    expect(s.revokeNote).toMatch(/Revoke/);
    expect(periodLabel({ freq: "monthly", dayOfMonth: 1, hourUtc: 0 })).toBe("month");
  });
  it("history lines read plainly", () => {
    const r = { id: "1", scheduleId: "s", label: "", chainId: 8453, symbol: "USDC", decimals: 6, amount: "10000000", recipient: BOB, status: "executed" as const, tx: "0xaa", error: null, at: NOW };
    expect(runSummary(r)).toMatch(/Sent 10 USDC/);
    expect(runSummary({ ...r, status: "failed" })).toMatch(/Couldn't send/);
    expect(failReason("Spend cap for this period is used up")).toMatch(/cap/);
  });
});

describe("v3.42 API", async () => {
  const { GET: RUNS } = await import("@/app/api/schedules/runs/route");
  const { POST } = await import("@/app/api/schedules/route");
  const req = (url: string, init: { method?: string; body?: unknown; who?: string | null } = {}) =>
    new Request(url, { method: init.method ?? "GET", headers: { host: "app.test", "x-real-ip": Math.random().toString(), "content-type": "application/json", ...(init.who === null ? {} : { authorization: `Bearer ${issueSession(SECRET, init.who ?? OWNER)}` }) }, body: init.body ? JSON.stringify(init.body) : undefined });
  it("history is private to the signed-in wallet", async () => {
    const rs = memoryRunStore();
    _setRunStore(rs);
    await rs.add({ id: "r1", owner: OWNER, scheduleId: "s", chainId: 8453, amount: "1", recipient: BOB, status: "executed", at: 5 });
    await rs.add({ id: "r2", owner: EVE, scheduleId: "s", chainId: 8453, amount: "2", recipient: BOB, status: "failed", at: 6 });
    expect((await RUNS(req("https://app.test/api/schedules/runs", { who: null }))).status).toBe(401);
    const mine = await (await RUNS(req("https://app.test/api/schedules/runs"))).json();
    expect(mine.runs.map((r: { id: string }) => r.id)).toEqual(["r1"]);
    expect(JSON.stringify(mine)).not.toMatch(/signature|spend_tx|spendTx/);
  });
  it("creating an Auto-pay schedule on the test chain is refused unless the deployment allows it", async () => {
    _setStore(memoryStore());
    const body = { mode: "permission", chainId: 84532, token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "10000000", recipient: BOB, cadence, expiresAt: nowSec + 30 * 86400, permission: { signature: "0x00", data: { ...perm, allowance: perm.allowance.toString(), salt: perm.salt.toString(), account: OWNER } } };
    const res = await POST(req("https://app.test/api/schedules", { method: "POST", body, who: OWNER }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Unsupported chain/);
  });
});

describe("v3.42 approval UI renders every disclosed term", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { AutoPayApproval, AutoPayBadge } = await import("@/features/app/components/autopay-ui");
  it("approval card lists token, cap, recipients, end date, revoke; badge says Auto-pay", () => {
    const s = approvalSummary([{ id: "1", mode: "permission", chain: "base", chainId: 8453, token: USDC, symbol: "USDC", decimals: 6, amount: "10000000", recipient: { input: "bob", address: BOB, label: "bob", source: "address" }, cadence, createdAt: NOW, expiresAt: NOW + 30 * 86400_000, nextRunAt: NOW, runs: 0, status: "active" } as LocalSchedule], "UTC");
    const html = renderToStaticMarkup(createElement(AutoPayApproval, { s, busy: false, error: null, onApprove: () => {}, onBack: () => {} }));
    for (const t of ["Approve Auto-pay", "USDC on Base", "10 USDC per week", "bob", "Approve &amp; sign", "Revoke", "never sees your private key", "never unlimited"]) expect(html).toContain(t);
    expect(renderToStaticMarkup(createElement(AutoPayBadge))).toContain("Auto-pay");
  });
});
