import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = vi.hoisted(() => {
  const s = "test-session-secret-0123456789abcdef";
  process.env.SESSION_SECRET = s;
  return s;
});

import { applyBack, overdueSchedules, reconcile, stableHash, syncSummary, emptyLists, type Item, type Lists, type Meta, type Remote } from "@/features/app/lib/wallet-sync";
import { cleanRecord, MAX_ROWS_PER_KIND } from "@/features/app/lib/wallet-sync-schema";
import { memoryWalletDataStore, _setWalletDataStore } from "@/lib/server/wallet-data-store";
import { _resetRateLimits } from "@/lib/server/guard";
import { issueSession } from "@/lib/server/session";
import { GET, POST } from "@/app/api/sync/route";
import { GET as handoffGET } from "@/app/api/handoff/route";
import { parseRoutescan, parseTransferLog, scanBaseTransfers, TRANSFER_TOPIC } from "@/features/app/lib/activity";

const A = "0x659393e9bfc4c1bf723573604dae1a744073c700";
const B = "0x1111111111111111111111111111111111111111";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bDA02913";
const now = 1_800_000_000_000;

const hist = (id: string, account = A, t = now - 5000): Item => ({ id, timestamp: t, mode: "send", account, lines: [{ id: "l1", label: "Send 1 USDC → bob", chain: "base", status: "success", valueUsd: 1, hash: "0x" + "ab".repeat(32) }], totalUsd: 1, summary: "Sent 1 USDC", batched: false });
const sched = (id: string, over: Record<string, unknown> = {}): Item => ({
  id, mode: "reminder", chain: "base", chainId: 8453, token: USDC, symbol: "USDC", decimals: 6, amount: "1000000",
  recipient: { input: "bob.eth", address: B, label: "bob", source: "ens" },
  cadence: { freq: "once", hourUtc: 15, startAt: now + 86400_000, tz: "America/New_York", hour: 9, minute: 0, count: null },
  createdAt: now - 1000, expiresAt: now + 8 * 86400_000, nextRunAt: now + 86400_000, runs: 0, status: "active", ...over,
});
const lists = (p: Partial<Lists>): Lists => ({ ...emptyLists(), ...p });

describe("reconcile: the device is a cache of the account", () => {
  it("a brand-new device pulls everything the account has", () => {
    const remote: Remote[] = [{ kind: "history", id: "h1", u: 10, data: hist("h1") }, { kind: "schedule", id: "s1", u: 11, data: sched("s1") }];
    const r = reconcile(emptyLists(), remote, {}, now);
    expect(r.lists.history.map((x) => x.id)).toEqual(["h1"]);
    expect(r.lists.schedule.map((x) => x.id)).toEqual(["s1"]);
    expect(r.push).toEqual([]);
    expect(syncSummary(r)).toBe("Synced: brought in 1 history item, 1 scheduled send.");
  });
  it("device-only data is backed up once, then not re-pushed", () => {
    const l = lists({ history: [hist("h1")], schedule: [sched("s1")] });
    const r1 = reconcile(l, [], {}, now);
    expect(r1.push.map((p) => `${p.kind}:${p.id}`).sort()).toEqual(["history:h1", "schedule:s1"]);
    expect(syncSummary(r1)).toBe("Backed up 1 history item, 1 scheduled send to your account.");
    // incremental pull afterwards: the server returns our own writes with the same version, or nothing at all
    const echo: Remote[] = r1.push.map((p) => ({ kind: p.kind, id: p.id, u: p.u, data: p.data }));
    for (const remote of [echo, []]) {
      const r2 = reconcile(r1.lists, remote, r1.meta, now + 60_000, false);
      expect(r2.push).toEqual([]);
      expect(r2.lists.history).toHaveLength(1);
    }
  });
  it("edits win by time, in both directions", () => {
    const base = sched("s1");
    const meta: Meta = { "schedule:s1": { h: stableHash(base), u: 100 } };
    // edited here → pushed with a fresh time
    const edited = { ...base, status: "paused" };
    const up = reconcile(lists({ schedule: [edited] }), [{ kind: "schedule", id: "s1", u: 100, data: base }], meta, now);
    expect(up.push).toHaveLength(1);
    expect(up.push[0]).toMatchObject({ u: now, data: { status: "paused" } });
    // edited on another device later → taken here
    const remoteEdit = { ...base, status: "revoked" };
    const down = reconcile(lists({ schedule: [base] }), [{ kind: "schedule", id: "s1", u: 200, data: remoteEdit }], meta, now);
    expect(down.push).toEqual([]);
    expect(down.lists.schedule[0].status).toBe("revoked");
  });
  it("deleting on one device removes it everywhere (tombstones), and a stale device can't resurrect it", () => {
    const h = hist("h1");
    const meta: Meta = { "history:h1": { h: stableHash(h), u: 50 } };
    // deleted here: the account still has it → tombstone pushed
    const del = reconcile(lists({}), [{ kind: "history", id: "h1", u: 50, data: h }], meta, now);
    expect(del.push).toEqual([{ kind: "history", id: "h1", u: now, data: null }]);
    // deleted on another device: tombstone arrives → removed here
    const gone = reconcile(lists({ history: [h] }), [{ kind: "history", id: "h1", u: now, data: null }], meta, now + 1);
    expect(gone.lists.history).toEqual([]);
    expect(gone.push).toEqual([]);
    // incremental pull, record known and gone locally and absent from the (empty) delta → tombstone
    expect(reconcile(lists({}), [], meta, now, false).push).toEqual([{ kind: "history", id: "h1", u: now, data: null }]);
  });
  it("applyBack keeps edits and new items made while the network call was running", () => {
    const a = { id: "a", n: 1 }, b = { id: "b", n: 1 };
    const snap = new Map([["a", stableHash(a)], ["b", stableHash(b)]]);
    const result = [{ id: "a", n: 9 }, { id: "b", n: 9 }, { id: "c", n: 9 }];
    const prev: Item[] = [{ id: "a", n: 1 }, { id: "b", n: 2 /* edited mid-sync */ }, { id: "z", n: 1 /* created mid-sync */ }];
    const out = applyBack(prev, snap, result, () => true);
    expect(out.find((x) => x.id === "a")?.n).toBe(9);
    expect(out.find((x) => x.id === "b")?.n).toBe(2);
    expect(out.map((x) => x.id).sort()).toEqual(["a", "b", "c", "z"]);
    // deleted here mid-sync must not come back
    expect(applyBack([{ id: "b", n: 1 }], snap, result, () => true).map((x) => x.id)).not.toContain("a");
  });
  it("a missed one-time send (e.g. 11/11) is surfaced as missed, never auto-sent", () => {
    const s = sched("s1", { nextRunAt: Date.parse("2026-11-11T14:00:00Z"), expiresAt: Date.parse("2026-11-18T14:00:00Z") });
    const at = (iso: string) => overdueSchedules([s as never], Date.parse(iso));
    expect(at("2026-11-10T00:00:00Z")).toEqual({ due: [], missed: [] });
    expect(at("2026-11-12T14:00:00Z").due).toHaveLength(1);
    expect(at("2026-11-19T00:00:00Z").missed).toHaveLength(1);
    expect(at("2026-11-12T14:00:00Z").missed).toHaveLength(0);
  });
});

describe("record validation (server)", () => {
  it("history must belong to the signed-in wallet and not be demo", () => {
    expect(typeof cleanRecord({ kind: "history", id: "h1", u: 1, data: hist("h1", B) }, A, now)).toBe("string");
    expect(typeof cleanRecord({ kind: "history", id: "h1", u: 1, data: { ...hist("h1"), demo: true } }, A, now)).toBe("string");
    expect(cleanRecord({ kind: "history", id: "h1", u: 1, data: hist("h1") }, A, now)).toMatchObject({ kind: "history", id: "h1" });
  });
  it("rejects id mismatch, another wallet's schedule, junk and oversize fields; clamps the clock; allows tombstones", () => {
    expect(typeof cleanRecord({ kind: "schedule", id: "other", u: 1, data: sched("s1") }, A, now)).toBe("string");
    expect(typeof cleanRecord({ kind: "schedule", id: "s1", u: 1, data: sched("s1", { owner: B }) }, A, now)).toBe("string");
    expect(typeof cleanRecord({ kind: "schedule", id: "s1", u: 1, data: sched("s1", { amount: "-5" }) }, A, now)).toBe("string");
    expect(typeof cleanRecord({ kind: "contact", id: "c1", u: 1, data: { id: "c1", label: "x".repeat(500), address: B, createdAt: 1 } }, A, now)).toBe("string");
    expect(typeof cleanRecord({ kind: "crew", id: "c1", u: 1, data: { id: "c1", name: "x", chainId: 8453, token: null, symbol: "ETH", createdAt: 1, members: [{ contactId: "a", amount: "1e9" }] } }, A, now)).toBe("string");
    const far = cleanRecord({ kind: "history", id: "h1", u: now * 3, data: hist("h1") }, A, now);
    expect(typeof far !== "string" && far.u).toBe(now + 5 * 60_000);
    expect(cleanRecord({ kind: "history", id: "h1", u: 5, data: null }, A, now)).toEqual({ kind: "history", id: "h1", u: 5, data: null });
  });
  it("unknown fields are dropped, not stored", () => {
    const c = cleanRecord({ kind: "contact", id: "c1", u: 1, data: { id: "c1", label: "bob", address: B, createdAt: 1, evil: "<script>" } }, A, now);
    expect(c).toMatchObject({ data: { label: "bob" } });
    expect(typeof c !== "string" && "evil" in (c.data ?? {})).toBe(false);
  });
});

describe("/api/sync — no wallet can read or write another wallet's data", () => {
  const store = memoryWalletDataStore();
  const tok = (a: string) => issueSession(SECRET, a, Date.now());
  const call = (m: "GET" | "POST", a: string | null, body?: unknown, qs = ""): Promise<Response> =>
    (m === "GET" ? GET : POST)(new Request(`https://full-send.tech/api/sync${qs}`, { method: m, headers: { ...(a ? { authorization: `Bearer ${tok(a)}` } : {}), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }));
  beforeEach(() => { _resetRateLimits(); store._rows.clear(); _setWalletDataStore(store); });

  it("needs a session", async () => {
    expect((await call("GET", null)).status).toBe(401);
    expect((await call("POST", null, { records: [] })).status).toBe(401);
    const bad = await GET(new Request("https://full-send.tech/api/sync", { headers: { authorization: "Bearer " + tok(A).replace(/.$/, "x") } })) as Response;
    expect(bad.status).toBe(401);
  });
  it("round-trips for the owner and stays invisible to everyone else", async () => {
    const put = await call("POST", A, { records: [{ kind: "history", id: "h1", u: now, data: hist("h1") }, { kind: "schedule", id: "s1", u: now, data: sched("s1") }] });
    expect(await put.json()).toMatchObject({ applied: 2, stale: 0 });
    const mine = (await (await call("GET", A)).json()) as { records: { kind: string; id: string }[] };
    expect(mine.records.map((r) => r.id).sort()).toEqual(["h1", "s1"]);
    const theirs = (await (await call("GET", B)).json()) as { records: unknown[] };
    expect(theirs.records).toEqual([]);
  });
  it("B can't overwrite or delete A's record even with the same id (it lands in B's own namespace)", async () => {
    await call("POST", A, { records: [{ kind: "contact", id: "c1", u: now, data: { id: "c1", label: "alice-contact", address: B, createdAt: 1 } }] });
    await call("POST", B, { records: [{ kind: "contact", id: "c1", u: now + 10, data: { id: "c1", label: "evil", address: A, createdAt: 1 } }, { kind: "contact", id: "c1", u: now + 20, data: null }] });
    const a = (await (await call("GET", A)).json()) as { records: { id: string; data: { label: string } | null }[] };
    expect(a.records).toHaveLength(1);
    expect(a.records[0].data?.label).toBe("alice-contact");
  });
  it("B can't plant history or schedules that name A as the account", async () => {
    const r = await call("POST", B, { records: [{ kind: "history", id: "h9", u: now, data: hist("h9", A) }, { kind: "schedule", id: "s9", u: now, data: sched("s9", { owner: A }) }] });
    const j = (await r.json()) as { applied: number; rejectedCount: number };
    expect(j.applied).toBe(0);
    expect(j.rejectedCount).toBe(2);
    expect(((await (await call("GET", A)).json()) as { records: unknown[] }).records).toEqual([]);
  });
  it("the owner comes from the session only (query/body owner fields are ignored)", async () => {
    await call("POST", A, { owner: B, records: [{ kind: "contact", id: "c2", u: now, data: { id: "c2", label: "x", address: A, createdAt: 1 }, owner: B }] });
    expect(((await (await call("GET", B, undefined, `?owner=${A}`)).json()) as { records: unknown[] }).records).toEqual([]);
    expect([...store._rows.values()].every((r) => r.owner === A)).toBe(true);
  });
  it("older writes lose (last write wins), tombstones propagate, incremental pulls only return changes", async () => {
    await call("POST", A, { records: [{ kind: "contact", id: "c1", u: 200, data: { id: "c1", label: "new", address: B, createdAt: 1 } }] });
    const stale = await (await call("POST", A, { records: [{ kind: "contact", id: "c1", u: 100, data: { id: "c1", label: "old", address: B, createdAt: 1 } }] })).json();
    expect(stale).toMatchObject({ applied: 0, stale: 1 });
    const first = (await (await call("GET", A)).json()) as { cursor: number };
    expect(((await (await call("GET", A, undefined, `?since=${first.cursor}`)).json()) as { records: unknown[] }).records).toEqual([]);
    await call("POST", A, { records: [{ kind: "contact", id: "c1", u: 300, data: null }] });
    const delta = (await (await call("GET", A, undefined, `?since=${first.cursor}`)).json()) as { records: { id: string; data: unknown }[] };
    expect(delta.records).toEqual([{ kind: "contact", id: "c1", u: 300, data: null }]);
  });
  it("caps rows per kind and request size", async () => {
    const recs = Array.from({ length: 40 }, (_, i) => ({ kind: "crew", id: `c${i}`, u: now, data: { id: `c${i}`, name: "n", chainId: 8453, token: null, symbol: "ETH", createdAt: 1, members: [] } }));
    for (let i = 0; i < 3; i++) await call("POST", A, { records: recs.map((r) => ({ ...r, id: `${r.id}-${i}`, data: { ...r.data, id: `${r.id}-${i}` } })) });
    const live = [...store._rows.values()].filter((r) => r.kind === "crew" && r.data).length;
    expect(live).toBe(MAX_ROWS_PER_KIND.crew);
    expect((await call("POST", A, { records: Array.from({ length: 301 }, () => ({ kind: "crew", id: "x", u: 1, data: null })) })).status).toBe(400);
  });
  it("the retired public pending lookup now needs a session", async () => {
    const r = await handoffGET(new Request(`https://full-send.tech/api/handoff?pending=1&address=${A}`));
    expect(r.status).toBe(401);
  });
});

describe("database policy (migration 0009)", () => {
  const sql = readFileSync("drizzle/0009_si_wallet_data.sql", "utf8");
  it("RLS is forced, API roles get nothing, and the app role is scoped to one wallet per transaction", () => {
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/revoke all on public\.si_wallet_data from anon, authenticated/);
    expect(sql).toMatch(/select current_setting\('app\.wallet', true\)/);
    expect(sql).not.toMatch(/using \(true\)/);
    expect(sql).not.toMatch(/security definer/i);
    const store = readFileSync("src/lib/server/wallet-data-store.ts", "utf8");
    expect(store).toMatch(/set_config\('app\.wallet'/);
  });
  it("no service-role key or NEXT_PUBLIC secret is involved", () => {
    for (const f of ["src/lib/server/wallet-data-store.ts", "src/app/api/sync/route.ts", "src/features/app/components/sync-manager.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/service_role|SERVICE_ROLE|NEXT_PUBLIC_[A-Z_]*(SECRET|KEY)/);
    }
  });
});

describe("onchain activity", () => {
  const pad = (a: string) => "0x" + a.toLowerCase().slice(2).padStart(64, "0");
  const log = (from: string, to: string, amt: bigint, extra: Record<string, unknown> = {}) => ({ address: USDC, topics: [TRANSFER_TOPIC, pad(from), pad(to)], data: "0x" + amt.toString(16).padStart(64, "0"), blockNumber: "0x10", transactionHash: "0x" + "cd".repeat(32), logIndex: "0x1", ...extra });
  it("parses in/out transfers of known tokens and skips NFTs, unknown tokens and strangers", () => {
    expect(parseTransferLog(log(A, B, 1_000_000n), A)).toMatchObject({ dir: "out", symbol: "USDC", amount: "1000000", counterparty: B });
    expect(parseTransferLog(log(B, A, 5n), A)).toMatchObject({ dir: "in" });
    expect(parseTransferLog(log(B, B, 5n), A)).toBeNull();
    expect(parseTransferLog(log(A, B, 5n, { topics: [TRANSFER_TOPIC, pad(A), pad(B), pad(B)] }), A)).toBeNull();
    expect(parseTransferLog(log(A, B, 5n, { address: B }), A)).toBeNull();
  });
  it("scans in chunks with retries and returns newest first with block times", async () => {
    let calls = 0;
    const f = async (_u: string, i: { body: string }) => {
      const { method, params } = JSON.parse(i.body) as { method: string; params: { topics?: string[]; address?: string[] }[] };
      calls++;
      if (calls === 2) return { ok: false, json: async () => ({}) }; // one dropped call
      const result = method === "eth_blockNumber" ? "0x186a0"
        : method === "eth_getBlockByNumber" ? { timestamp: "0x65000000" }
        : params[0].topics![1] === pad(A) ? [log(A, B, 2_000_000n)] : [];
      return { ok: true, json: async () => ({ result }) };
    };
    const r = await scanBaseTransfers({ owner: A, days: 1, fetch: f, span: 50_000, retryMs: 1 });
    expect(r).toHaveLength(1);
    expect(r![0]).toMatchObject({ dir: "out", symbol: "USDC", ts: 0x65000000 * 1000 });
    expect(await scanBaseTransfers({ owner: "nope", fetch: f })).toBeNull();
  });
  it("routescan items keep only this wallet's transfers", () => {
    const t = (over: object) => ({ chainId: "1", txHash: "0x1", from: A, to: B, amount: "5", tokenAddress: USDC, tokenSymbol: "USDC", tokenDecimals: 6, timestamp: "2026-01-01T00:00:00.000Z", ...over });
    const items = parseRoutescan({ items: [t({}), t({ from: B, to: B }), t({ chainId: "8453" }), t({ amount: "x" })] }, A, [8453]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ chainId: 1, dir: "out" });
  });
  it("the route validates the address and is rate limited", () => {
    const r = readFileSync("src/app/api/activity/route.ts", "utf8");
    expect(r).toMatch(/guard\(req, "activity"/);
    expect(r).toMatch(/ADDR\.test/);
  });
});
