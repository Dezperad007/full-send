#!/usr/bin/env node
/** Rasterize notification SVGs in public/icons/notify to PNG. Uses the sharp copy Next already installs. */
import { readdirSync, readFileSync, mkdirSync } from "node:fs";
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
  { svg: "badge.svg", outs: [{ file: "badge-96.png", w: 96, h: 96 }, { file: "badge-72.png", w: 72, h: 72 }] },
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
    const buf = await sharp(svg, { density: 144 }).resize(o.w, o.h).png({ compressionLevel: 9, palette: true, quality: 80, effort: 10 }).toFile(join(outDir, o.file));
    console.log(o.file, buf.size);
  }
}

// Preview sheet for review: badge + category icons on navy.
const tiles = ["badge-96.png", "notify-dca.png", "notify-autosend.png", "notify-reminder.png", "notify-received.png", "notify-bridge.png", "notify-problem.png", "notify-success.png"];
const size = 96, gap = 16, cols = 4, rows = 2;
const W = cols * size + (cols + 1) * gap, H = rows * size + (rows + 1) * gap + 28;
const composites = [];
for (let i = 0; i < tiles.length; i++) {
  const x = gap + (i % cols) * (size + gap);
  const y = gap + 20 + Math.floor(i / cols) * (size + gap);
  const img = await sharp(join(outDir, tiles[i])).resize(size, size).png().toBuffer();
  composites.push({ input: img, left: x, top: y });
}
const preview = await sharp({ create: { width: W, height: H, channels: 4, background: "#07101f" } })
  .composite(composites)
  .png({ compressionLevel: 9 })
  .toBuffer();
const heroes = ["notify-hero-dca-done.png", "notify-hero-cap.png", "notify-hero-problem.png"];
const heroBufs = await Promise.all(heroes.map((f) => sharp(join(outDir, f)).resize(360, 180).png().toBuffer()));
const sheetH = H + 180 + gap * 2;
const sheet = await sharp({ create: { width: Math.max(W, 360 * 3 + gap * 4), height: sheetH, channels: 4, background: "#07101f" } })
  .composite([
    { input: preview, left: 0, top: 0 },
    ...heroBufs.map((input, i) => ({ input, left: gap + i * (360 + gap), top: H + gap })),
  ])
  .png({ compressionLevel: 9 })
  .toBuffer();
mkdirSync("/opt/cursor/artifacts", { recursive: true });
await sharp(sheet).toFile("/opt/cursor/artifacts/notify-icons-preview.png");
console.log("preview", sheet.length);
void readdirSync;
