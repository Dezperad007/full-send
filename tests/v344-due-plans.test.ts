import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { buildSafetyContext, knownAddresses } from "@/features/app/lib/recipient-safety";
import { selectActivityItems } from "@/features/app/lib/activity";
import { openPlans, visiblePlansAnchor } from "@/features/app/components/due-banner";

const item = { chainId: 8453, hash: "0xh", block: 1, ts: Date.now(), dir: "out", token: "0x0", symbol: "USDC", decimals: 6, amount: "1", counterparty: "0x2222222222222222222222222222222222222222", source: "rpc" };

describe("v3.44 review crash: shared 'activity' query cache", () => {
  it("History caches {items, sources} under the same key the send review reads — both shapes yield a list", () => {
    expect(selectActivityItems({ items: [item], sources: { base: true } })).toHaveLength(1);
    expect(selectActivityItems([item])).toHaveLength(1);
    expect(selectActivityItems(undefined)).toBeNull();
    expect(selectActivityItems({ error: "x" })).toBeNull();
  });
  it("the send review applies that selector to its query", () => {
    const src = readFileSync("src/features/app/components/flow.tsx", "utf8");
    expect(src).toContain("select: selectActivityItems");
  });
  it("safety context never throws on a non-array activity/book/history (the 'object is not iterable' crash)", () => {
    const bad = { items: [item] } as never;
    expect(() => buildSafetyContext({ history: [], book: [], activity: bad })).not.toThrow();
    expect(() => buildSafetyContext({ history: {} as never, book: {} as never, activity: null })).not.toThrow();
    expect(knownAddresses({} as never, {} as never).size).toBe(0);
    expect(buildSafetyContext({ history: [], book: [], activity: bad }).onchain).toBe(false);
  });
  it("an error boundary exists so a crash never falls through to the host's blank page", () => {
    const src = readFileSync("src/app/error.tsx", "utf8");
    expect(src).toContain('"use client"');
    expect(src).toContain("Try again");
  });
});

describe("v3.44 'Payments due' banner", () => {
  it("opening Plans switches the tab AND scrolls the visible Plans panel into view", () => {
    const calls: string[] = [];
    const hidden = { getClientRects: () => [], scrollIntoView: () => calls.push("hidden") };
    const shown = { getClientRects: () => [{}], scrollIntoView: () => calls.push("shown") };
    const root = { querySelectorAll: () => [hidden, shown] } as never;
    expect(visiblePlansAnchor(root)).toBe(shown);
    const doc = { querySelectorAll: () => [hidden, shown] };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { requestAnimationFrame: (f: () => void) => f(), setTimeout: (f: () => void) => f() });
    const setTab = vi.fn();
    openPlans(setTab);
    expect(setTab).toHaveBeenCalledWith("scheduled");
    expect(calls).toEqual(["shown"]);
    vi.unstubAllGlobals();
  });
  it("the whole card is tappable, sits above decoration, and the copy no longer promises a dismiss button", () => {
    const src = readFileSync("src/features/app/components/due-banner.tsx", "utf8");
    expect(src).toContain("onClick={open}");
    expect(src).toContain("z-20");
    expect(src).not.toMatch(/or dismiss/);
    expect(readFileSync("src/features/app/mini-app.tsx", "utf8")).toContain("data-plans-anchor");
  });
});
