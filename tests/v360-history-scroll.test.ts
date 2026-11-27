import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ACTIVITY_PAGE_SIZE, nextActivityVisible, routescanCursor, selectActivityItems } from "@/features/app/lib/activity";

describe("v3.60 History overflow menu", () => {
  const src = readFileSync("src/features/app/components/history-contacts.tsx", "utf8");
  it("moves CSV and Clear into an accessible menu, with the tax note inside it", () => {
    expect(src).toMatch(/aria-haspopup="menu"/);
    expect(src).toMatch(/role="menu"/);
    expect(src).toMatch(/Export CSV \(taxes\)/);
    expect(src).toMatch(/Estimates only, not tax advice/);
    expect(src).toMatch(/Clear history…/);
    expect(src).toMatch(/ask\(CLEAR_HISTORY\)/);
    expect(src).not.toMatch(/role="dialog"/);
    // note is no longer a standing line in the card body
    expect(src).not.toMatch(/CSV export includes sends, swaps, bridges and Earn with fees and a simple cost basis — Estimates only, not tax advice/);
    expect(src).toMatch(/titleClassName="shrink-0 whitespace-nowrap"/);
    expect(src).toMatch(/More history actions/);
  });
  it("does not add global [role=dialog] CSS", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/\[role=dialog\]/);
    expect(css).toMatch(/\.si-card-scroll/);
    expect(css).toMatch(/overscroll-behavior:\s*contain/);
  });
});

describe("v3.60 card scroll + onchain pages", () => {
  it("pages the loaded list twenty at a time", () => {
    expect(ACTIVITY_PAGE_SIZE).toBe(20);
    expect(nextActivityVisible(20, 15)).toBe(15);
    expect(nextActivityVisible(20, 55)).toBe(40);
    expect(nextActivityVisible(40, 55)).toBe(55);
    expect(nextActivityVisible(0, 0)).toBe(0);
  });
  it("reads a Routescan next cursor and keeps the shared activity cache shape", () => {
    expect(routescanCursor({ items: [], link: { nextToken: "abc" } })).toBe("abc");
    expect(routescanCursor({ items: [] })).toBeNull();
    expect(routescanCursor({ link: { nextToken: "x".repeat(3000) } })).toBeNull();
    expect(selectActivityItems({ items: [], sources: {}, next: "abc" })).toEqual([]);
  });
  it("wires scroll, Show more, and the next-page fetch", () => {
    const src = readFileSync("src/features/app/components/history-contacts.tsx", "utf8");
    expect(src).toMatch(/<ScrollFade label="History">/);
    expect(src).toMatch(/<ScrollFade label="Onchain activity">/);
    expect(src).toMatch(/Show more/);
    expect(src).toMatch(/\/api\/activity\?address=\$\{address\}&next=\$\{encodeURIComponent\(cursor\)\}/);
    const route = readFileSync("src/app/api/activity/route.ts", "utf8");
    expect(route).toMatch(/searchParams\.set\("next", next\)/);
    expect(route).toMatch(/if \(cursor\)/);
  });
});
