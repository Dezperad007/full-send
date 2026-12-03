import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("v3.66.1 panel titles never truncate", () => {
  it("gives every Panel title shrink-0 and nowrap, and lets the action row wrap", () => {
    const ui = read("src/features/app/components/ui.tsx");
    expect(ui).toMatch(/header className="flex min-h-11 min-w-0 flex-wrap items-center justify-between/);
    expect(ui).toMatch(/si-label flex shrink-0 items-center gap-2 whitespace-nowrap/);
    expect(ui).toMatch(/ms-auto flex min-w-0 flex-wrap items-center justify-end/);
    expect(ui).not.toMatch(/titleClassName \?\? "min-w-0 truncate"/);
  });
  it("keeps Your coins title untruncated and wraps Fund wallet + hide/spam toggles", () => {
    const src = read("src/features/app/components/portfolio.tsx");
    expect(src).toMatch(/title=\{`Your coins/);
    expect(src).toMatch(/flex flex-wrap items-center justify-end/);
    expect(src).toMatch(/FundWalletButton size="sm"[^>]*className="shrink-0 whitespace-nowrap"/s);
    expect(src).toMatch(/Hide &lt;\$1\{dustCount \? ` \(\$\{dustCount\}\)` : ""\}/);
    expect(src).toMatch(/Spam \(\{spamCount\}\)/);
    expect(src).toMatch(/whitespace-nowrap rounded-md/);
  });
  it("History still pins its title so the overflow menu cannot squeeze it", () => {
    expect(read("src/features/app/components/history-contacts.tsx")).toMatch(/titleClassName="shrink-0 whitespace-nowrap"/);
  });
});

describe("v3.66.1 Earn and Plans breathing room", () => {
  it("spaces the Earn card: padded tiles, looser groups, larger wallet line and footnote", () => {
    const src = read("src/features/app/components/earn-panel.tsx");
    expect(src).toMatch(/space-y-5 px-4 py-4" data-testid="earn-panel"/);
    expect(src).toMatch(/si-input px-3\.5 py-3"><div className="si-tele">IN VAULT/);
    expect(src).toMatch(/si-input px-3\.5 py-3" data-testid="earn-earned"/);
    expect(src).toMatch(/relative z-10 space-y-3\.5" data-testid="earn-amount-row"/);
    expect(src).toMatch(/text-\[12px\] uppercase leading-relaxed tracking-wide text-\[var\(--si-muted\)\]/);
    expect(src).toMatch(/pt-1 text-\[11px\] leading-relaxed text-\[var\(--si-muted\)\]/);
    expect(src).toMatch(/mt-2 leading-relaxed/);
  });
  it("moves the Terms/Privacy footer further from the cards, and loosens Plans forms", () => {
    const home = read("src/features/app/mini-app.tsx");
    expect(home).toMatch(/LegalLinks className=\{cn\("mt-8 pt-4 text-center"/);
    expect(read("src/features/app/components/schedules.tsx")).toMatch(/si-sched space-y-4 p-4 text-xs/);
    expect(read("src/features/app/components/request-links.tsx")).toMatch(/space-y-4 p-4 text-sm/);
  });
});
