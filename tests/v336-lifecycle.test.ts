import { describe, expect, it } from "vitest";
import { NEVER, nextRun, type Cadence } from "@/features/app/lib/schedule";
import { editSchedule, isDue, markRun, needsRemote, prefillFor, remoteBody, skipRun, type LocalSchedule } from "@/features/app/lib/schedule-local";
import type { TokenAsset } from "@/features/app/lib/types";

const NY = "America/New_York";
const iso = (ms: number) => new Date(ms).toISOString();
const base = (cadence: Cadence, nextRunAt: number, over: Partial<LocalSchedule> = {}): LocalSchedule => ({
  id: "s1", mode: "reminder", chain: "base", chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bDA02913", symbol: "USDC", decimals: 6, amount: "5000000",
  recipient: { input: "bob.eth", address: "0x1111111111111111111111111111111111111111", label: "bob", kind: "address" } as never,
  cadence, createdAt: 0, expiresAt: nextRunAt + 120 * 86400_000, nextRunAt, runs: 0, status: "active", ...over,
});

describe("scheduled sends: lifecycle (America/New_York)", () => {
  it("one-time 9:00 ET on 11/13/2026 is 14:00Z (EST); after the confirmed tx it is done and never due again", () => {
    const startAt = Date.UTC(2026, 10, 13, 14, 0);
    const cad: Cadence = { freq: "once", tz: NY, hour: 9, minute: 0, startAt, hourUtc: 14, count: null } as Cadence;
    const first = nextRun(cad, Date.UTC(2026, 10, 12, 12, 0));
    expect(iso(first)).toBe("2026-11-13T14:00:00.000Z");
    const s = base(cad, first, { expiresAt: first + 7 * 86400_000 });
    expect(isDue(s, first - 1)).toBe(false);
    expect(isDue(s, first)).toBe(true);
    const paid = markRun(s, first + 3_600_000, "0xabc");
    expect(paid.status).toBe("done");
    expect(paid.nextRunAt).toBe(NEVER);
    expect(paid.lastTx).toBe("0xabc");
    expect(isDue(paid, first + 86400_000 * 3)).toBe(false);
  });

  it("weekly Friday 9:00 ET rolls to the NEXT Friday (not the missed one) and keeps 9:00 local across the March DST start", () => {
    const cad: Cadence = { freq: "weekly", weekday: 5, tz: NY, hour: 9, minute: 0, hourUtc: 14, count: null } as Cadence;
    const fri = Date.UTC(2027, 2, 12, 14, 0); // Fri Mar 12 2027, EST
    expect(iso(nextRun(cad, fri - 1000))).toBe("2027-03-12T14:00:00.000Z");
    // paid 2 days late, on Sunday: next is Fri Mar 19, now EDT => 13:00Z, still 9:00 in New York
    const s = base(cad, fri);
    const paid = markRun(s, fri + 2 * 86400_000);
    expect(iso(paid.nextRunAt)).toBe("2027-03-19T13:00:00.000Z");
    expect(paid.status).toBe("active");
    expect(paid.runs).toBe(1);
    // November DST end: Fri Nov 5 2027 9:00 EDT (13:00Z) -> Fri Nov 12 9:00 EST (14:00Z)
    expect(iso(nextRun(cad, Date.UTC(2027, 10, 5, 13, 0)))).toBe("2027-11-12T14:00:00.000Z");
  });

  it("a run-count schedule finishes after its last confirmed payment", () => {
    const cad: Cadence = { freq: "weekly", weekday: 5, tz: NY, hour: 9, minute: 0, hourUtc: 14, count: 2 } as Cadence;
    const t0 = Date.UTC(2026, 10, 13, 14, 0);
    let s = base(cad, t0);
    s = markRun(s, t0 + 1000);
    expect(s.status).toBe("active");
    s = markRun(s, s.nextRunAt + 1000);
    expect(s.status).toBe("done");
  });

  it("skip moves to the next occurrence without counting a run; edit recomputes; the end date is honoured", () => {
    const cad: Cadence = { freq: "daily", tz: NY, hour: 9, minute: 0, hourUtc: 14, count: null } as Cadence;
    const t0 = Date.UTC(2026, 10, 13, 14, 0);
    const s = base(cad, t0);
    const sk = skipRun(s, t0 + 1000);
    expect(iso(sk.nextRunAt)).toBe("2026-11-14T14:00:00.000Z");
    expect(sk.runs).toBe(0);
    const ed = editSchedule(s, { amount: "7000000", cadence: { ...cad, hour: 18 } as Cadence }, t0 - 1000);
    expect(typeof ed).toBe("object");
    if (typeof ed === "object") { expect(ed.amount).toBe("7000000"); expect(iso(ed.nextRunAt)).toBe("2026-11-13T23:00:00.000Z"); }
    expect(typeof editSchedule(s, { expiresAt: t0 - 5 }, t0)).toBe("string");
  });

  it("'Review & pay now' pre-fills the exact recipient, token and amount; a missing balance gives no draft", () => {
    const usdc = { chainId: 8453, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bDA02913", isNative: false, symbol: "USDC", decimals: 6 } as unknown as TokenAsset;
    const eth = { chainId: 8453, isNative: true, symbol: "ETH", decimals: 18 } as unknown as TokenAsset;
    const s = base({ freq: "daily", hourUtc: 14 } as Cadence, 1);
    const line = prefillFor(s, [eth, usdc]);
    expect(line?.asset).toBe(usdc);
    expect(line?.amount).toBe("5");
    expect(line?.recipient.address).toBe("0x1111111111111111111111111111111111111111");
    expect(prefillFor(s, [eth])).toBeNull();
    const native = prefillFor({ ...s, token: null, decimals: 18, amount: "1500000000000000000" }, [eth, usdc]);
    expect(native?.asset).toBe(eth);
    expect(native?.amount).toBe("1.5");
  });

  it("reminders made before sign-in are queued for the server (so push can fire); done/paused/foreign/synced ones are not", () => {
    const me = "0xAbCdEf0000000000000000000000000000000001";
    const cad = { freq: "daily", hourUtc: 14 } as Cadence;
    const now = 1_000;
    const mk = (id: string, o: Partial<LocalSchedule>) => base(cad, now + 10, { id, expiresAt: now + 1e9, ...o });
    const list = [mk("a", {}), mk("b", { remoteId: "r" }), mk("c", { status: "paused" }), mk("d", { status: "done", nextRunAt: NEVER }), mk("e", { owner: "0x0000000000000000000000000000000000000002" }), mk("f", { owner: me.toLowerCase() as `0x${string}` }), mk("g", { mode: "permission" }), mk("h", { expiresAt: now - 1 })];
    expect(needsRemote(list, me, now).map((s) => s.id)).toEqual(["a", "f"]);
  });

  it("the server copy never carries more than what the schedule says (native token uses the sentinel)", () => {
    const body = remoteBody(base({ freq: "daily", hourUtc: 14 } as Cadence, 5, { token: null }));
    expect(body.token).toBe("0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE");
    expect(body.recipient).toBe("0x1111111111111111111111111111111111111111");
    expect(Object.keys(body)).not.toContain("permission");
  });
});

import { paidLegIds } from "@/features/app/lib/schedule-local";
describe("done-after-confirmed-tx", () => {
  const leg = (id: string, addr: string) => base({ freq: "weekly", weekday: 5, hourUtc: 14 } as Cadence, 1, { id, recipient: { input: id, address: addr, label: id, source: "address" } as never });
  const a = leg("a", "0xAaAa000000000000000000000000000000000001"), b = leg("b", "0xBbBb000000000000000000000000000000000002");
  const ids = new Set(["a", "b"]);
  it("fully successful run pays every due leg", () => {
    expect([...paidLegIds([a, b], ids, { ok: true, lines: [] })].sort()).toEqual(["a", "b"]);
  });
  it("partly failed batch advances only the legs that landed (no double-pay, failed leg stays due)", () => {
    const run = { ok: false, lines: [{ to: "0xaaaa000000000000000000000000000000000001", status: "success", hash: "0x1" }, { to: b.recipient.address, status: "error" }] };
    expect([...paidLegIds([a, b], ids, run)]).toEqual(["a"]);
  });
  it("rejected / failed run advances nothing", () => {
    expect(paidLegIds([a, b], ids, { ok: false, lines: [{ to: a.recipient.address, status: "error" }] }).size).toBe(0);
  });
  it("legs not part of this run are never touched", () => {
    expect(paidLegIds([a, b], new Set(["a"]), { ok: true, lines: [] }).has("b")).toBe(false);
  });
});
