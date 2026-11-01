import { describe, expect, it } from "vitest";
import { QUOTES, isoWeek, weeklyQuote } from "@/features/app/lib/quotes";

describe("weekly quote", () => {
  it("has at least 52 unique, attributed quotes", () => {
    expect(QUOTES.length).toBeGreaterThanOrEqual(52);
    expect(new Set(QUOTES.map((q) => q.text)).size).toBe(QUOTES.length);
    for (const q of QUOTES) expect(q.by.length).toBeGreaterThan(1);
  });
  it("computes ISO weeks", () => {
    expect(isoWeek(new Date("2026-01-01T12:00:00Z"))).toEqual({ year: 2026, week: 1 });
    expect(isoWeek(new Date("2021-01-03T12:00:00Z"))).toEqual({ year: 2020, week: 53 });
    expect(isoWeek(new Date("2026-10-29T12:00:00Z"))).toEqual({ year: 2026, week: 44 });
  });
  it("is stable within a week and changes on Monday", () => {
    const sun = weeklyQuote(new Date("2026-11-01T23:00:00Z"));
    expect(weeklyQuote(new Date("2026-10-26T00:30:00Z"))).toBe(sun);
    expect(weeklyQuote(new Date("2026-11-02T00:30:00Z"))).not.toBe(sun);
  });
});
