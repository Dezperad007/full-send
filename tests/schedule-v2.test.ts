import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createHash, createHmac } from "node:crypto";
import { describeCadence, extractCadence, NEVER, nextRun, periodSeconds, upcomingRuns, type Cadence } from "@/features/app/lib/schedule";
import { cadenceSchema } from "@/features/app/lib/schedule-schema";
import { verifyQstash } from "@/lib/server/qstash";
import { memoryStore } from "@/lib/server/schedule-store";
import { runDue } from "@/lib/server/schedule-runner";
import { editPatch } from "@/lib/server/schedule-edit";

const c = (x: object) => cadenceSchema.parse(x) as Cadence;
const iso = (ms: number) => new Date(ms).toISOString();

describe("cadence v2", () => {
  it("weekly in New York stays at 9:00 local across DST", () => {
    const cad = c({ freq: "weekly", weekday: 1, tz: "America/New_York", hour: 9, minute: 0 });
    const runs = upcomingRuns(cad, Date.parse("2026-10-27T00:00:00Z"), 3);
    expect(runs.map(iso)).toEqual(["2026-11-02T14:00:00.000Z", "2026-11-09T14:00:00.000Z", "2026-11-16T14:00:00.000Z"]);
    const pre = upcomingRuns(cad, Date.parse("2026-10-20T00:00:00Z"), 1);
    expect(iso(pre[0])).toBe("2026-10-26T13:00:00.000Z"); // EDT
  });
  it("once fires one time then never", () => {
    const at = Date.parse("2026-12-01T17:30:00Z");
    const cad = c({ freq: "once", startAt: at, tz: "UTC" });
    expect(nextRun(cad, at - 1000)).toBe(at);
    expect(nextRun(cad, at + 1000)).toBe(NEVER);
    expect(upcomingRuns(cad, 0, 5)).toHaveLength(1);
  });
  it("monthly on the 31st clamps to month end", () => {
    const cad = c({ freq: "monthly", dayOfMonth: 31, tz: "UTC", hour: 12, minute: 0 });
    const runs = upcomingRuns(cad, Date.parse("2027-01-31T13:00:00Z"), 2).map(iso);
    expect(runs[0]).toBe("2027-02-28T12:00:00.000Z");
    expect(runs[1]).toBe("2027-03-31T12:00:00.000Z");
  });
  it("biweekly and custom are anchored on startAt", () => {
    const start = Date.parse("2026-11-06T15:00:00Z"); // Friday
    const bi = c({ freq: "biweekly", weekday: 5, tz: "UTC", hour: 15, minute: 0, startAt: start });
    const r = upcomingRuns(bi, start - 1, 3);
    expect(r[1] - r[0]).toBe(14 * 86400_000);
    const cu = c({ freq: "custom", every: 10, unit: "day", tz: "UTC", hour: 15, minute: 0, startAt: start });
    const r2 = upcomingRuns(cu, start - 1, 2);
    expect(r2[1] - r2[0]).toBe(10 * 86400_000);
  });
  it("respects count and expiry in previews", () => {
    const cad = c({ freq: "daily", tz: "UTC", hour: 9, minute: 0, count: 3 });
    expect(upcomingRuns(cad, 0, 10, { runsDone: 1 })).toHaveLength(2);
  });
  it("periods are strictly shorter than any real gap", () => {
    expect(periodSeconds(c({ freq: "daily", tz: "UTC", hour: 1, minute: 0 }))).toBe(82800);
    expect(periodSeconds(c({ freq: "monthly", dayOfMonth: 1, tz: "UTC", hour: 1, minute: 0 }))).toBe(28 * 86400 - 3600);
  });
  it("parses natural language", () => {
    expect(extractCadence("send 5 usdc to bob every other friday").cadence?.freq).toBe("biweekly");
    const x = extractCadence("pay alice 10 usdc every 10 days");
    expect(x.cadence?.freq).toBe("custom");
    expect(x.cadence?.count ?? null).toBeNull();
    expect(describeCadence(c({ freq: "weekly", weekday: 1, tz: "UTC", hour: 9, minute: 0 }))).toMatch(/Monday/i);
  });
  it("rejects invalid cadences", () => {
    expect(cadenceSchema.safeParse({ freq: "weekly" }).success).toBe(false);
    expect(cadenceSchema.safeParse({ freq: "once" }).success).toBe(false);
    expect(cadenceSchema.safeParse({ freq: "daily", tz: "Mars/Olympus" }).success).toBe(false);
  });
});

describe("QStash signature", () => {
  const key = "sig_test_key_123";
  const sign = (body: string, claims: object = {}, k = key) => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const h = enc({ alg: "HS256", typ: "JWT" });
    const p = enc({ iss: "Upstash", sub: "https://x.vercel.app/api/cron/schedules", exp: now + 300, nbf: now, body: createHash("sha256").update(body).digest("base64url"), ...claims });
    return `${h}.${p}.${createHmac("sha256", k).update(`${h}.${p}`).digest("base64url")}`;
  };
  const opts = { path: "/api/cron/schedules" };
  it("accepts a valid signature with current or next key", () => {
    expect(verifyQstash(sign("{}"), "{}", [key, ""], opts)).toBe(true);
    expect(verifyQstash(sign("{}"), "{}", ["old", key], opts)).toBe(true);
  });
  it("rejects tampering, wrong key, expiry, other path", () => {
    expect(verifyQstash(sign("{}"), "{\"x\":1}", [key], opts)).toBe(false);
    expect(verifyQstash(sign("{}", {}, "nope"), "{}", [key], opts)).toBe(false);
    expect(verifyQstash(sign("{}", { exp: 1 }), "{}", [key], opts)).toBe(false);
    expect(verifyQstash(sign("{}", { sub: "https://x.vercel.app/api/other" }), "{}", [key], opts)).toBe(false);
    expect(verifyQstash(null, "{}", [key], opts)).toBe(false);
    expect(verifyQstash(sign("{}"), "{}", ["", ""], opts)).toBe(false);
  });
});

describe("runner claims", () => {
  it("overlapping triggers remind once", async () => {
    const store = memoryStore();
    const now = Date.parse("2026-11-02T15:00:00Z");
    await store.insert({ id: "s1", owner: "0xaa", mode: "reminder", chainId: 8453, token: "0x1", tokenSymbol: "USDC", decimals: 6, amount: "1", recipient: "0x2", cadence: { freq: "daily", tz: "UTC", hour: 15, minute: 0 }, expiresAt: Math.floor(now / 1000) + 86400 * 30, nextRunAt: now - 1 } as never);
    const [a, b] = await Promise.all([runDue(store, now, null), runDue(store, now, null)]);
    expect(a.length + b.length).toBe(1);
  });
});

describe("edit rules", () => {
  const now = Date.parse("2026-11-01T00:00:00Z");
  const base = { mode: "permission", runs: 0, amount: "10", expiresAt: Math.floor(now / 1000) + 86400 * 60, cadence: { freq: "weekly", weekday: 1, tz: "UTC", hour: 9, minute: 0 }, permission: { data: { allowance: "10", period: 604800 - 3600, end: Math.floor(now / 1000) + 86400 * 60 } } } as never;
  it("auto-pay edits must stay inside the signed permission", () => {
    expect(editPatch(base, { amount: "5" }, now).patch?.amount).toBe("5");
    expect(editPatch(base, { amount: "11" }, now).error).toMatch(/allowance/);
    expect(editPatch(base, { cadence: c({ freq: "daily", tz: "UTC", hour: 9, minute: 0 }) }, now).error).toMatch(/frequency/);
    expect(editPatch(base, { cadence: c({ freq: "weekly", weekday: 3, tz: "America/New_York", hour: 8, minute: 30 }) }, now).patch).toBeTruthy();
  });
  it("reminders can change anything; once sets maxRuns", () => {
    const r = editPatch({ ...(base as object), mode: "reminder", permission: null } as never, { cadence: c({ freq: "once", tz: "UTC", startAt: now + 86400_000 }) }, now);
    expect(r.patch?.maxRuns).toBe(1);
  });
});
