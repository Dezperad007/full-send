import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = (f: string) => readFileSync(f, "utf8");

describe("v3.54: official ETH, Base, and Optimism marks", () => {
  it("vendors official marks and uses a lighter ETH chip", () => {
    const script = src("scripts/share-cards/build-chain-badges.py");
    expect(script).toMatch(/official-marks\/ethereum\.png/);
    expect(script).toMatch(/official-marks\/base\.png/);
    expect(script).toMatch(/official-marks\/optimism\.png/);
    expect(script).toMatch(/FILL_BY_KEY = \{"ethereum": \(226, 232, 244, 255\)\}/);
    expect(readFileSync("scripts/share-cards/official-marks/ethereum.png").subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(readFileSync("scripts/share-cards/official-marks/base.png").subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(readFileSync("scripts/share-cards/official-marks/optimism.png").subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });

  it("art and cache-buster are v7 / v=354", () => {
    const meta = src("src/neynar-farcaster-sdk/src/nextjs/get-farcaster-page-metadata.ts");
    expect(meta).toMatch(/og\?v=354/);
    expect(meta).toMatch(/invite\?ar=og&v=354/);
    const imgs = JSON.parse(src("src/settings/app-images.json")) as { heroImageUrl: string; imageUrl: string };
    expect(imgs.heroImageUrl).toMatch(/-v7\.png$/);
    expect(imgs.imageUrl).toMatch(/-v7\.png$/);
  });
});
