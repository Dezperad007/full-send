import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { edgesOf, stepAmount, wheelDelta, wouldScroll } from "@/features/app/lib/h-scroll";

const read = (p: string) => readFileSync(p, "utf8");

describe("v3.63.1 horizontal chip-row scroll", () => {
  it("turns a vertical wheel into a horizontal delta, and leaves native horizontal / pinch-zoom alone", () => {
    expect(wheelDelta({ deltaX: 0, deltaY: 80, deltaMode: 0 }, 400)).toBe(80);
    expect(wheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 400)).toBe(48);
    expect(wheelDelta({ deltaX: 40, deltaY: 10, deltaMode: 0 }, 400)).toBeNull();
    expect(wheelDelta({ deltaX: 0, deltaY: 80, deltaMode: 0, ctrlKey: true }, 400)).toBeNull();
    expect(wheelDelta({ deltaX: 0, deltaY: 0, deltaMode: 0 }, 400)).toBeNull();
  });

  it("does not steal the page scroll when the row can't move further", () => {
    expect(wouldScroll(0, 500, 40)).toBe(true);
    expect(wouldScroll(0, 500, -40)).toBe(false);
    expect(wouldScroll(500, 500, 40)).toBe(false);
    expect(wouldScroll(500, 500, -40)).toBe(true);
    expect(wouldScroll(0, 0, 40)).toBe(false);
  });

  it("reports which edges have more content and steps by most of the visible width", () => {
    expect(edgesOf(0, 800, 400)).toEqual({ left: false, right: true });
    expect(edgesOf(200, 800, 400)).toEqual({ left: true, right: true });
    expect(edgesOf(400, 800, 400)).toEqual({ left: true, right: false });
    expect(edgesOf(0, 400, 400)).toEqual({ left: false, right: false });
    expect(stepAmount(400, 1)).toBe(280);
    expect(stepAmount(100, -1)).toBe(-160);
  });

  it("is used on every overflowing chip row (Trade, Wallet filters, command examples)", () => {
    const files = [
      "src/features/app/components/trade-page.tsx",
      "src/features/app/components/portfolio.tsx",
      "src/features/app/components/grok.tsx",
    ];
    for (const f of files) {
      const s = read(f);
      expect(s, f).toContain("from \"@/features/app/components/h-scroll\"");
      expect(s, f).toContain("<HScroll");
      expect(s, f).not.toMatch(/overflow-x-auto/);
      expect(s, f).not.toContain("si-fade-x");
    }
    const trade = read("src/features/app/components/trade-page.tsx");
    expect(trade.match(/<HScroll/g)?.length).toBe(3);
  });

  it("scopes styles to .si-hscroll (no global dialog / Privy rules) and hides arrows on touch", () => {
    const css = read("src/app/globals.css");
    const start = css.indexOf("/* v3.63.1");
    expect(start).toBeGreaterThan(0);
    const block = css.slice(start, css.indexOf("/* Sticky action dock"));
    expect(block).toContain("@media (hover: hover) and (pointer: fine)");
    expect(block).toContain("prefers-reduced-motion: reduce");
    expect(block).not.toMatch(/\[role=["']dialog["']\]|privy/i);
  });
});
