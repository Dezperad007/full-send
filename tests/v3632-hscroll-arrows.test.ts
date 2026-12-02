import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync("src/app/globals.css", "utf8");
const start = css.indexOf("/* v3.63.1");
const block = css.slice(start, css.indexOf("/* Sticky action dock"));

describe("v3.63.2 quieter HScroll arrows", () => {
  it("keeps a 26px glassy circle in a larger hit area, dim at rest and solid on hover/focus", () => {
    expect(block).toMatch(/width:\s*1\.875rem/); // 30px hit / gutter
    expect(block).toMatch(/width:\s*1\.625rem/); // 26px visual
    expect(block).toMatch(/opacity:\s*0\.4/);
    expect(block).toMatch(/\.si-hscroll:hover \.si-hscroll-btn/);
    expect(block).toMatch(/:focus-visible/);
    expect(block).toMatch(/backdrop-filter:\s*blur/);
    expect(block).toMatch(/--si-h-fade-r:\s*1\.25rem/);
  });

  it("stays fine-pointer-only, respects reduced motion, and does not target dialogs or Privy", () => {
    expect(block).toContain("@media (hover: hover) and (pointer: fine)");
    expect(block).toContain("prefers-reduced-motion: reduce");
    expect(block).not.toMatch(/\[role=["']dialog["']\]|privy/i);
  });
});
