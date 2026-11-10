import { describe, expect, it } from "vitest";
import { buildRadarSlices, layoutBlips } from "@/features/app/lib/radar";

const by = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { valueUsd: v }])) as never;

describe("radar slices", () => {
  it("splits Zora coins out of Base when ≥ $2 and keeps totals", () => {
    const s = buildRadarSlices(by({ base: 40, zora: 5, ethereum: 10 }), [
      { chain: "base", valueUsd: 30 }, { chain: "base", valueUsd: 6, zora: "creator" }, { chain: "base", valueUsd: 4, zora: "content" },
      { chain: "zora", valueUsd: 5 }, { chain: "ethereum", valueUsd: 10 }, { chain: "base", valueUsd: 99, zora: "creator", spam: true },
    ] as never);
    const m = Object.fromEntries(s.map((x) => [x.id, x]));
    expect(m.base.usd).toBe(30); expect(m.base.count).toBe(1);
    expect(m["zora-coins"].usd).toBe(10); expect(m["zora-coins"].count).toBe(2); expect(m["zora-coins"].icon).toBe("/chains/zora.png");
    expect(m.zora.icon).toBe("/chains/zora.png");
    expect(s.reduce((a, x) => a + x.usd, 0)).toBe(55);
  });
  it("keeps small Zora amounts in place", () => {
    const s = buildRadarSlices(by({ base: 10, zora: 1.5 }), [{ chain: "base", valueUsd: 1.5, zora: "creator" }, { chain: "zora", valueUsd: 1.5 }] as never);
    expect(s.map((x) => x.id)).toEqual(["base"]); expect(s[0].usd).toBe(10);
  });
});

describe("radar layout", () => {
  it("never overlaps blips", () => {
    const sl = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, chain: null, label: "x", short: "X", usd: 100 / (i + 1), count: 1, icon: "", color: "#fff" }));
    const b = layoutBlips(sl, sl.reduce((a, x) => a + x.usd, 0));
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(Math.hypot(b[i].x - b[j].x, b[i].y - b[j].y)).toBeGreaterThanOrEqual(b[i].r + b[j].r + 2);
    for (const p of b) expect(Math.hypot(p.x - 120, p.y - 120)).toBeLessThanOrEqual(108);
  });
});
