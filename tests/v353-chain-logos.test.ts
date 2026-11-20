import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { CHAIN_KEYS } from "@/features/app/lib/chains";
import { CHAINS } from "@/features/app/lib/chains";

const src = (f: string) => readFileSync(f, "utf8");
const png = (b: Buffer) => ({ sig: b.subarray(0, 8).toString("hex"), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

describe("v3.53: official, uncropped chain badges", () => {
  it("every registry chain has a 256×256 official badge and in-app icon", () => {
    expect(CHAIN_KEYS.length).toBe(16);
    for (const k of CHAIN_KEYS) {
      const badge = readFileSync(`src/assets/logos/chain-${k}.png`);
      const icon = readFileSync(`public/chains/icons/${k}.png`);
      expect(png(badge)).toEqual({ sig: "89504e470d0a1a0a", w: 256, h: 256 });
      expect(png(icon)).toEqual({ sig: "89504e470d0a1a0a", w: 256, h: 256 });
      expect(CHAINS[k].icon).toBe(`/chains/icons/${k}.png`);
    }
  });

  it("the catalog rail is two rows of 8 at 32–34px, contain (never cover/crop), and art is v6 / v=354", () => {
    const card = src("src/lib/server/share-card.tsx");
    expect(card).toMatch(/const size = tall \? 34 : 32/);
    expect(card).toMatch(/const cols = 8/);
    expect(card).toMatch(/objectFit: "contain"/);
    expect(card).not.toMatch(/borderRadius: 26/);
    expect(card).not.toMatch(/width: 26, height: 26/);
    const hud = src("src/features/app/components/hud.tsx");
    expect(hud).toMatch(/preserveAspectRatio="xMidYMid meet"/);
    expect(hud).not.toMatch(/xMidYMid slice/);
    const meta = src("src/neynar-farcaster-sdk/src/nextjs/get-farcaster-page-metadata.ts");
    expect(meta).toMatch(/og\?v=354/);
    expect(meta).toMatch(/invite\?ar=og&v=354/);
    const imgs = JSON.parse(src("src/settings/app-images.json")) as { heroImageUrl: string; imageUrl: string };
    expect(imgs.heroImageUrl).toMatch(/-v7\.png$/);
    expect(imgs.imageUrl).toMatch(/-v7\.png$/);
    expect(existsSync("scripts/share-cards/build-chain-badges.py")).toBe(true);
  });
});
