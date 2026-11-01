import { describe, expect, it } from "vitest";
import { scheduledCount } from "@/features/app/lib/schedule";

describe("v3.11 plans header count", () => {
  const g = (...s: string[]) => s.map((status) => ({ status }));
  it("counts active only when nothing paused", () => expect(scheduledCount(g("active", "active"))).toBe("2"));
  it("all paused", () => expect(scheduledCount(g("paused", "paused"))).toBe("2 paused"));
  it("mixed", () => expect(scheduledCount(g("active", "paused", "paused", "revoked"))).toBe("1 active · 2 paused"));
});
