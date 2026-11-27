import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { CHAIN_KEYS, CHAINS } from "@/features/app/lib/chains";

describe("v3.60.1 chain icons never render as a broken image", () => {
  it("every registry chain has a tracked PNG at the path the app requests", () => {
    for (const k of CHAIN_KEYS) {
      const path = `public/chains/icons/${k}.png`;
      expect(CHAINS[k].icon).toBe(`/chains/icons/${k}.png`);
      expect(existsSync(path)).toBe(true);
    }
    expect(readdirSync("public/chains/icons").filter((f) => f.endsWith(".png")).sort())
      .toEqual([...CHAIN_KEYS].map((k) => `${k}.png`).sort());
  });

  it("Trade chips use ChainMark with onError, and verify-live checks the marks return 200", () => {
    const mark = readFileSync("src/features/app/components/ui.tsx", "utf8");
    expect(mark).toMatch(/export function ChainMark/);
    expect(mark).toMatch(/onError=\{\(\) => setOk\(false\)\}/);
    const trade = readFileSync("src/features/app/components/trade-page.tsx", "utf8");
    expect(trade).toMatch(/<ChainMark src=\{icon\} color=\{color\} label=\{label\} size=\{16\} \/>/);
    expect(trade).not.toMatch(/<img src=\{icon\}/);
    const verify = readFileSync("scripts/verify-live.sh", "utf8");
    expect(verify).toMatch(/\/chains\/icons\/ethereum\.png/);
    expect(verify).toMatch(/ASSET MISSING/);
  });
});
