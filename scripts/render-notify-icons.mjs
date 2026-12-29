#!/usr/bin/env node
/** Rasterize notification SVGs in public/icons/notify to PNG. Uses the sharp copy Next already installs. */
import { readFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "public/icons/notify");
const outDir = join(root, "public/icons");
mkdirSync(outDir, { recursive: true });

const jobs = [
  // Badge stays as committed; do not regenerate it in art-only passes unless badge.svg changes.
  { svg: "dca.svg", outs: [{ file: "notify-dca.png", w: 192, h: 192 }] },
  { svg: "autosend.svg", outs: [{ file: "notify-autosend.png", w: 192, h: 192 }] },
  { svg: "reminder.svg", outs: [{ file: "notify-reminder.png", w: 192, h: 192 }] },
  { svg: "received.svg", outs: [{ file: "notify-received.png", w: 192, h: 192 }] },
  { svg: "bridge.svg", outs: [{ file: "notify-bridge.png", w: 192, h: 192 }] },
  { svg: "problem.svg", outs: [{ file: "notify-problem.png", w: 192, h: 192 }] },
  { svg: "success.svg", outs: [{ file: "notify-success.png", w: 192, h: 192 }] },
  { svg: "hero-dca-done.svg", outs: [{ file: "notify-hero-dca-done.png", w: 720, h: 360 }] },
  { svg: "hero-cap.svg", outs: [{ file: "notify-hero-cap.png", w: 720, h: 360 }] },
  { svg: "hero-problem.svg", outs: [{ file: "notify-hero-problem.png", w: 720, h: 360 }] },
];

for (const job of jobs) {
  const svg = readFileSync(join(srcDir, job.svg));
  for (const o of job.outs) {
    const palette = o.w >= 720;
    const buf = await sharp(svg, { density: 144 }).resize(o.w, o.h).png(palette ? { compressionLevel: 9, palette: true, quality: 90, effort: 10 } : { compressionLevel: 9 }).toFile(join(outDir, o.file));
    console.log(o.file, buf.size);
  }
}

const icons = ["notify-dca.png", "notify-autosend.png", "notify-reminder.png", "notify-received.png", "notify-bridge.png", "notify-success.png", "notify-problem.png"];
const heroes = ["notify-hero-dca-done.png", "notify-hero-cap.png", "notify-hero-problem.png"];
const gap = 16;
const iconRowW = icons.length * 192 + (icons.length + 1) * gap;
const smallRowW = icons.length * 48 + (icons.length + 1) * gap;
const heroW = 720;
const W = Math.max(iconRowW, heroW + gap * 2, smallRowW);
const H = gap + 192 + gap + 48 + gap + heroes.length * (360 + gap) + 48 + gap;
const composites = [];
for (let i = 0; i < icons.length; i++) {
  composites.push({ input: await sharp(join(outDir, icons[i])).png().toBuffer(), left: gap + i * (192 + gap), top: gap });
  composites.push({ input: await sharp(join(outDir, icons[i])).resize(48, 48).png().toBuffer(), left: gap + i * (48 + gap), top: gap + 192 + gap });
}
for (let i = 0; i < heroes.length; i++) {
  composites.push({
    input: await sharp(join(outDir, heroes[i])).png().toBuffer(),
    left: gap,
    top: gap + 192 + gap + 48 + gap + i * (360 + gap),
  });
}
const heroSmallTop = H - 48 - gap;
const heroSmall = [];
for (let i = 0; i < heroes.length; i++) {
  heroSmall.push({
    input: await sharp(join(outDir, heroes[i])).resize(96, 48).png().toBuffer(),
    left: gap + i * (96 + gap),
    top: heroSmallTop,
  });
}
const sheet = await sharp({ create: { width: W, height: H, channels: 4, background: "#07101f" } })
  .composite([...composites, ...heroSmall])
  .png({ compressionLevel: 9 })
  .toBuffer();
mkdirSync("/opt/cursor/artifacts", { recursive: true });
await sharp(sheet).toFile("/opt/cursor/artifacts/notify-icons-preview.png");
console.log("preview", sheet.length, W, H);
