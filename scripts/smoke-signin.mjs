// Live smoke: Get started -> email / Google / Connect existing wallet must open the Privy modal.
// Usage: node scripts/smoke-signin.mjs [https://full-send.tech | https://full-send.vercel.app | preview URL]   (exit 1 on failure)
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
function loadPuppeteer() {
  try { return require("puppeteer-core"); } catch { /* project install may omit it */ }
  const fallback = "/tmp/pp/node_modules/puppeteer-core";
  if (existsSync(fallback)) return require(fallback);
  const local = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "puppeteer-core");
  if (existsSync(local)) return require(local);
  throw new Error("puppeteer-core not found (install it or use /tmp/pp/node_modules)");
}
const puppeteer = loadPuppeteer();
const URL_ = process.argv[2] || process.env.SMOKE_URL || "https://full-send.tech";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = new URL(URL_);
const previewHost = /(^|\.)vercel\.app$/i.test(target.hostname) && target.hostname !== "full-send.vercel.app";

function isCspMessage(text) {
  return /content security policy|securitypolicyviolation|refused to (evaluate|execute|load|frame)|violates the following content security policy/i.test(text);
}
function isPrivyFrameAncestors(text) {
  return /frame-ancestors/i.test(text) && /privy/i.test(text);
}
function isOwnOrigin(text, source) {
  const hay = `${text} ${source || ""}`;
  return hay.includes(target.origin) || hay.includes(target.hostname) || /\/_next\//.test(hay);
}

const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"], defaultViewport: { width: 430, height: 932, isMobile: true, hasTouch: true } });
const errs = [];
const cspHits = [];
let fail = 0;

function noteCsp(text, source) {
  if (!isCspMessage(text)) return;
  if (previewHost && isPrivyFrameAncestors(text)) return;
  if (!isOwnOrigin(text, source) && !/unsafe-eval|evaluating a string as JavaScript/i.test(text)) return;
  cspHits.push(text.slice(0, 220));
}

const modalOpen = (p) => p.evaluate(() => !!document.querySelector("#privy-modal-content, #privy-dialog, [id^=privy-modal], div[data-privy-dialog], iframe[src*='privy']") && [...document.querySelectorAll("#privy-modal-content, #privy-dialog, [id^=privy-modal]")].some((e) => e.getBoundingClientRect().height > 50));
const clickText = (p, re) => p.evaluate((s) => { const r = new RegExp(s, "i"); const el = [...document.querySelectorAll("button")].find((e) => e.offsetParent && r.test(e.innerText.trim())); if (!el) return "missing"; if (el.disabled) return "disabled"; const { x, y, width, height } = el.getBoundingClientRect(); const top = document.elementFromPoint(x + width / 2, y + height / 2); if (top && !el.contains(top)) return "covered by " + (top.className || top.tagName).toString().slice(0, 60); el.click(); return "ok"; }, re);

for (const [name, re] of [["email", "continue with email"], ["google", "google"], ["wallet", "connect existing wallet"]]) {
  const p = await b.newPage();
  await p.evaluateOnNewDocument(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error("securitypolicyviolation", e.violatedDirective, e.blockedURI, e.sourceFile || "", location.origin);
    });
  });
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => {
    const text = m.text();
    if (m.type() === "error") errs.push(text.slice(0, 160));
    noteCsp(text, m.location()?.url || "");
  });
  await p.goto(URL_, { waitUntil: "networkidle2", timeout: 60000 });
  await sleep(1500);
  let r = await clickText(p, "^get started$");
  if (r !== "ok") { console.log(name, "get started:", r); fail++; await p.close(); continue; }
  let res = "timeout";
  for (let i = 0; i < 40; i++) { await sleep(500); res = await clickText(p, re); if (res === "ok" || res.startsWith("covered")) break; }
  let opened = false; if (res === "ok") for (let i = 0; i < 20 && !opened; i++) { await sleep(500); opened = await modalOpen(p); }
  console.log(`${name}: click=${res} privyModal=${opened}`); if (!opened) fail++;
  await p.close();
}
if (cspHits.length) {
  console.log("CSP violations:", JSON.stringify([...new Set(cspHits)].slice(0, 8)));
  fail += cspHits.length;
}
console.log("console errors:", JSON.stringify([...new Set(errs)].slice(0, 6)));
await b.close(); console.log(fail ? "SMOKE FAIL" : "SMOKE PASS"); process.exit(fail ? 1 : 0);
