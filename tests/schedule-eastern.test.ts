import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { describeCadence, nextRun, upcomingRuns, zonedToUtc, type Cadence } from "@/features/app/lib/schedule";
import { cadenceSchema } from "@/features/app/lib/schedule-schema";
import { memoryStore } from "@/lib/server/schedule-store";
import { runDue } from "@/lib/server/schedule-runner";

const c = (x: object) => cadenceSchema.parse(x) as Cadence;
const NY = "America/New_York";
const iso = (ms: number) => new Date(ms).toISOString();

describe("Eastern time scheduling (DST ends Sun Nov 1 2026)", () => {
  it("daily 9:00 ET: 13:00Z before the change, 14:00Z after", () => {
    const from = Date.parse("2026-10-30T15:00:00Z");
    const runs = upcomingRuns(c({ freq: "daily", tz: NY, hour: 9, minute: 0 }), from, 3).map(iso);
    expect(runs).toEqual(["2026-10-31T13:00:00.000Z", "2026-11-01T14:00:00.000Z", "2026-11-02T14:00:00.000Z"]);
  });
  it("ambiguous 1:30 ET on fall-back day runs exactly once", () => {
    const from = Date.parse("2026-10-31T12:00:00Z");
    const runs = upcomingRuns(c({ freq: "daily", tz: NY, hour: 1, minute: 30 }), from, 3);
    expect(new Set(runs.map((t) => new Date(t).toISOString().slice(0, 10))).size).toBe(3);
    expect(runs[1] - runs[0]).toBeGreaterThanOrEqual(23 * 3600_000);
  });
  it("non-existent 2:30 ET on spring-forward day shifts to 3:30 EDT", () => {
    expect(iso(zonedToUtc(2027, 2, 14, 2, 30, NY))).toBe("2027-03-14T07:30:00.000Z");
  });
  it("one-time send fires once at its start and never again", () => {
    const at = zonedToUtc(2026, 10, 3, 17, 0, NY);
    const cad = c({ freq: "once", tz: NY, hour: 17, minute: 0, startAt: at });
    expect(nextRun(cad, at - 1000)).toBe(at);
    expect(upcomingRuns(cad, at - 1000, 5)).toEqual([at]);
  });
});

describe("cron dispatch dry run", () => {
  const base = { owner: "0xaa", chainId: 8453, token: "0x1", tokenSymbol: "USDC", decimals: 6, amount: "1", recipient: "0x2" };
  it("reminds once per period, skips paused, expires finished; never executes without an executor", async () => {
    const store = memoryStore();
    const now = Date.parse("2026-11-02T14:00:30Z");
    const cad = { freq: "daily", tz: NY, hour: 9, minute: 0 };
    await store.insert({ ...base, id: "rem", mode: "reminder", cadence: cad, expiresAt: now / 1000 + 86400 * 30, nextRunAt: now - 30_000 } as never);
    await store.insert({ ...base, id: "paused", mode: "reminder", status: "paused", cadence: cad, expiresAt: now / 1000 + 86400, nextRunAt: now - 1 } as never);
    await store.insert({ ...base, id: "old", mode: "reminder", cadence: cad, expiresAt: now / 1000 - 1, nextRunAt: now - 1 } as never);
    await store.insert({ ...base, id: "perm", mode: "permission", cadence: cad, expiresAt: now / 1000 + 86400 * 30, nextRunAt: now - 1 } as never);
    const r1 = await runDue(store, now, null);
    expect(Object.fromEntries(r1.map((r) => [r.id, r.outcome]))).toEqual({ rem: "reminded", old: "expired", perm: "dry-run" });
    expect(iso((await store.get("rem"))!.nextRunAt)).toBe("2026-11-03T14:00:00.000Z");
    expect(await runDue(store, now + 1000, null)).toEqual([]); // second tick in the same period: nothing
    expect((await store.get("paused"))!.status).toBe("paused");
  });
  it("overlapping triggers can't both claim the same run", async () => {
    const store = memoryStore();
    const now = Date.now();
    await store.insert({ ...base, id: "x", mode: "reminder", cadence: { freq: "daily", tz: NY, hour: 9, minute: 0 }, expiresAt: now / 1000 + 86400 * 9, nextRunAt: now - 1 } as never);
    const [a, b] = await Promise.all([runDue(store, now, null), runDue(store, now, null)]);
    expect(a.length + b.length).toBe(1);
  });
});

describe("cadence label across DST", () => {
  it("uses a DST-neutral zone name for recurring sends", () => {
    const label = describeCadence({ freq: "weekly", weekday: 5, hourUtc: 13, tz: "America/New_York", hour: 9, minute: 0 } as never);
    expect(label).toBe("Every Friday at 09:00 ET");
  });
});
