import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CHAINS, ZORA_BLUE } from "@/features/app/lib/chains";

const src = (p: string) => readFileSync(p, "utf8");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

describe("v3.32 Zora orb", () => {
  const hud = src("src/features/app/components/hud.tsx");
  it("the tiny lavender badge dot on the Zora coins blip is gone", () => {
    expect(hud).not.toMatch(/!b\.chain && <circle/);
    expect(hud).not.toMatch(/#c9a2ff/i);
  });
  it("Zora blips get the soft sheen instead; black orbs keep their gloss and the core keeps its eye", () => {
    expect(hud).toMatch(/zoraLike \? <ZoraSheen/);
    expect(hud).toMatch(/fill="url\(#rd-gloss\)"/);
    expect(hud).toMatch(/useOrbEye<SVGGElement>\("idle"\)/);
    expect(src("src/app/globals.css")).toMatch(/\.si-zora-sheen \{ animation/);
    expect(src("src/app/globals.css")).toMatch(/prefers-reduced-motion[^\n]*\.si-zora-sheen/);
  });
  it("the legend, chips and badges use a mini Zora gradient orb", () => {
    expect(hud).toMatch(/si-zora-orb/);
    expect(src("src/features/app/components/portfolio.tsx")).toMatch(/si-zora-orb/);
    expect(src("src/features/app/components/ui.tsx").match(/si-zora-orb/g)?.length).toBe(2);
  });
  it("flat Zora colour is the logo blue, and the old flat purple is gone everywhere", () => {
    expect(CHAINS.zora.color).toBe(ZORA_BLUE);
    expect(ZORA_BLUE).toBe("#4178F1");
    const hits = walk("src").filter((f) => /\.(tsx?|css)$/.test(f) && /#a855f7/i.test(src(f)));
    expect(hits).toEqual([]);
  });
});
