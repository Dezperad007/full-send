import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("v3.67 audit fixes", () => {
  it("404 has a title", () => {
    expect(read("src/app/not-found.tsx")).toMatch(/title: "Page not found · Full Send"/);
  });
  it("home link has no mismatching aria-label (wordmark carries the name)", () => {
    const h = read("src/features/app/components/header.tsx");
    expect(h).not.toMatch(/aria-label="Full Send home"/);
    expect(read("src/features/app/components/ui.tsx")).toMatch(/aria-label="Full Send"/);
  });
  it("VAPID fallback uses LEGAL_CONTACT, not example.com", () => {
    const c = read("src/config/private-config.ts");
    expect(c).toMatch(/mailto:\$\{LEGAL_CONTACT\}/);
    expect(c).not.toMatch(/example\.com/);
    expect(read("src/config/legal.ts")).toMatch(/bushid0toadz777@gmail\.com/);
  });
  it("ai/status is rate limited", () => {
    expect(read("src/app/api/ai/status/route.ts")).toMatch(/rateLimited\(`ai-status:/);
  });
  it("earn history has a wall-clock budget under 30 s", () => {
    const r = read("src/app/api/earn/history/route.ts");
    expect(r).toMatch(/TOTAL_BUDGET_MS = 22_000/);
    expect(r).toMatch(/Promise\.race/);
  });
  it("force-RLS migration covers the five legacy tables", () => {
    const m = read("drizzle/0019_si_force_rls_legacy.sql");
    for (const t of ["si_fc_notify", "si_handoff", "si_push_subs", "si_referrals", "si_schedules"]) expect(m).toContain(`ALTER TABLE "${t}" FORCE ROW LEVEL SECURITY`);
  });
  it("320px: radar legend cannot widen the page, header badge does not shrink", () => {
    expect(read("src/features/app/components/hud.tsx")).toMatch(/grid-cols-\[repeat\(2,minmax\(0,1fr\)\)\]/);
    expect(read("src/features/app/components/header.tsx")).toMatch(/si-holo shrink-0 whitespace-nowrap/);
    expect(read("src/features/app/components/portfolio.tsx")).toMatch(/max-\[339px\]:flex-wrap/);
  });
  it("Privy is never deferred by the idle-mounted extras", () => {
    expect(read("src/features/app/components/deferred-extras.tsx")).not.toMatch(/[Pp]rivy[^\n]*(dynamic|idle)/);
  });
});
