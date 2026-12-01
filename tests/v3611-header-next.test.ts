import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("v3.61.1 Next patch and header version label", () => {
  it("pins Next and eslint-config-next to a patched 16.4.x (>= 16.4.4)", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    const ver = (s: string) => s.split(".").map(Number);
    const next = ver(pkg.dependencies.next);
    const eslint = ver(pkg.devDependencies["eslint-config-next"]);
    expect(next[0]).toBe(16);
    expect(next[1]).toBe(4);
    expect(next[2]).toBeGreaterThanOrEqual(4);
    expect(eslint).toEqual(next);
  });

  it("desktop header no longer shows a v2 label next to the wordmark", () => {
    const src = readFileSync("src/features/app/components/header.tsx", "utf8");
    expect(src).toContain("<Wordmark");
    expect(src).not.toMatch(/>v2<\/span>/i);
    expect(src).not.toMatch(/sm:inline">v2/i);
  });
});
