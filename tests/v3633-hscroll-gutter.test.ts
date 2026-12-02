import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync("src/app/globals.css", "utf8");
const start = css.indexOf("/* v3.63.1");
const block = css.slice(start, css.indexOf("/* Sticky action dock"));

describe("v3.63.3 HScroll arrows sit in a reserved gutter, not on chips", () => {
  it("reserves 30px columns on both sides for a fine pointer, outside the scroll viewport", () => {
    expect(block).toContain("grid-template-columns: 1.875rem minmax(0, 1fr) 1.875rem");
    expect(block).toContain("margin-inline: calc(-0.25rem - 1.875rem)");
    expect(block).toMatch(/\[data-side="l"\] \{ grid-column: 1/);
    expect(block).toMatch(/\[data-side="r"\] \{ grid-column: 3/);
    expect(block).not.toMatch(/\.si-hscroll-btn\[data-side="l"\] \{ left:/);
    expect(block).not.toMatch(/\.si-hscroll-btn\[data-side="r"\] \{ right:/);
  });

  it("keeps the quiet 40% rest look, fine-pointer-only arrows, reduced motion, and no dialog/Privy rules", () => {
    expect(block).toMatch(/opacity:\s*0\.4/);
    expect(block).toContain("@media (hover: hover) and (pointer: fine)");
    expect(block).toContain("prefers-reduced-motion: reduce");
    expect(block).not.toMatch(/\[role=["']dialog["']\]|privy/i);
  });
});
