import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CHAIN_KEYS } from "@/features/app/lib/chains";
import { cardChains, CHAIN_COUNT } from "@/lib/server/share-card";

const src = (f: string) => readFileSync(f, "utf8");

describe("v3.52: chain badges match the real registry", () => {
  it("CHAIN_COUNT and catalog badges come from CHAIN_KEYS, not a hardcoded trio", () => {
    expect(CHAIN_KEYS.length).toBeGreaterThanOrEqual(16);
    expect(CHAIN_COUNT).toBe(CHAIN_KEYS.length);
    expect(CHAIN_KEYS).toContain("base");
    expect(CHAIN_KEYS).toContain("ethereum");
    expect(CHAIN_KEYS).toContain("arbitrum");
    expect(CHAIN_KEYS).toContain("optimism");
    expect(CHAIN_KEYS).toContain("polygon");
    expect(CHAIN_KEYS).toContain("zora");
    const catalog = cardChains({ kind: "brand", chains: ["base", "ethereum", "arbitrum"] });
    expect(catalog).toEqual([...CHAIN_KEYS]);
    expect(catalog.length).toBe(CHAIN_COUNT);
    expect(cardChains({ kind: "invite", chains: [] }).length).toBe(CHAIN_COUNT);
    expect(cardChains({ kind: "send", chains: ["base", "optimism"] })).toEqual(["base", "optimism"]);
    expect(cardChains({ kind: "earn", chains: ["base"] })).toEqual(["base"]);
  });

  it("the card, image route, and static manifest art all use that list, with a cache-bust", () => {
    const card = src("src/lib/server/share-card.tsx");
    expect(card).toMatch(/cardChains\(/);
    expect(card).toMatch(/function ChainRail/);
    expect(card).toMatch(/CHAIN_KEYS\.length/);
    expect(card).not.toMatch(/d\.chains\.slice\(0, 4\)/);
    const route = src("src/app/api/share/image/[type]/route.tsx");
    expect(route).toMatch(/chains: \[\.\.\.CHAIN_KEYS\]/);
    expect(route).toMatch(/for \(const c of CHAIN_KEYS\) localLogo/);
    const render = src("scripts/share-cards/render.tsx");
    expect(render).toMatch(/chains: \[\.\.\.CHAIN_KEYS\]/);
    expect(render).not.toMatch(/01-home-default[\s\S]{0,80}base", "ethereum", "arbitrum/);
    const meta = src("src/neynar-farcaster-sdk/src/nextjs/get-farcaster-page-metadata.ts");
    expect(meta).toMatch(/invite\?ar=og&v=353/);
    expect(meta).toMatch(/og\?v=353/);
    const imgs = JSON.parse(src("src/settings/app-images.json")) as { heroImageUrl: string; imageUrl: string };
    expect(imgs.heroImageUrl).toMatch(/-v6\.png$/);
    expect(imgs.imageUrl).toMatch(/-v6\.png$/);
  });
});
