import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { EmptyArt, type EmptyArtKind } from "@/features/app/components/empty-art";
import { Empty, SuccessMark } from "@/features/app/components/ui";

const css = readFileSync("src/app/globals.css", "utf8");
const read = (p: string) => readFileSync(p, "utf8");

describe("v3.61 art + motion polish", () => {
  it("every empty-state illustration renders as a fixed-size decorative SVG", () => {
    const kinds: EmptyArtKind[] = ["history", "contacts", "crews", "plans", "search", "coins", "generic"];
    for (const k of kinds) {
      const html = renderToStaticMarkup(<EmptyArt kind={k} />);
      expect(html).toContain('width="96"');
      expect(html).toContain('height="72"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain(`data-kind="${k}"`);
    }
  });

  it("Empty uses the art when given, falls back to the icon, and keeps title/body", () => {
    const withArt = renderToStaticMarkup(<Empty art="history" title="No launches yet" body="Body" />);
    expect(withArt).toContain("si-empty-art");
    expect(withArt).toContain("No launches yet");
    const withIcon = renderToStaticMarkup(<Empty icon={<i data-x="1" />} title="T" />);
    expect(withIcon).not.toContain("si-empty-art");
    expect(withIcon).toContain('data-x="1"');
  });

  it("every empty state in the app has an illustration", () => {
    for (const f of ["history-contacts", "portfolio", "schedules", "trade-page", "swap-flow"]) {
      const src = read(`src/features/app/components/${f}.tsx`);
      const tags = src.match(/<Empty[\s\n]/g) ?? [];
      const withArt = src.match(/<Empty art="/g) ?? [];
      expect(withArt.length, f).toBe(tags.length);
    }
  });

  it("SuccessMark is an accessible drawn check", () => {
    const html = renderToStaticMarkup(<SuccessMark />);
    expect(html).toContain('aria-label="Success"');
    expect(html).toContain("si-success-tick");
  });

  it("all new animations stop under prefers-reduced-motion", () => {
    const block = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    for (const c of [".si-empty-float", ".si-empty-twinkle", ".si-scan::after", ".si-pop", ".si-step-ok", ".si-success-ring", ".si-success-tick"]) expect(block).toContain(c);
    expect(block).toMatch(/animation: none !important/);
  });

  it("never styles dialogs or Privy globally", () => {
    const v361 = css.slice(css.indexOf("v3.61 polish"));
    expect(v361).not.toMatch(/\[role=["']?dialog|privy/i);
  });

  it("tab panels fade in when shown, and step rows pop on completion", () => {
    const app = read("src/features/app/mini-app.tsx");
    expect((app.match(/"si-view"/g) ?? []).length).toBeGreaterThanOrEqual(4);
    const flow = read("src/features/app/components/flow.tsx");
    expect(flow).toContain("si-pop");
    expect(flow).toContain("<SuccessMark />");
  });

  it("onboarding close button has a round, 36px hit area", () => {
    const o = read("src/features/app/components/onboarding.tsx");
    expect(o).toMatch(/aria-label="Close" className="si-close[^"]*size-9[^"]*rounded-full/);
  });
});
