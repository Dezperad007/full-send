// Mobile (touch) regression: a token picked from search must STICK (chip, warning, "You get", quote), and stock/trade pickers keep their selection.
// Demo mode: nothing is ever signed or sent. Run: node scripts/e2e/e2e-picker.mjs <url>   (needs puppeteer-core + Chrome)
import puppeteer from "puppeteer-core";
const base = process.argv[2] || "http://localhost:3311";
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"], defaultViewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = []; let failed = 0;
const chk = (n, ok, x = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${n} ${x}`); };
async function fresh() {
  const p = await b.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 140)));
  // Local runs have no LI.FI key: read-only token data and quotes come from the live site (still demo mode, nothing is signed).
  if (/localhost|127\.0\.0\.1/.test(base)) {
    await p.setRequestInterception(true);
    p.on("request", (r) => { const u = new URL(r.url()); if (u.host === new URL(base).host && /^\/api\/(tokens|swap|market|stocks|quote)/.test(u.pathname)) r.continue({ url: "https://full-send.tech" + u.pathname + u.search }); else r.continue(); });
  }
  await p.goto(base + "/?demo=1", { waitUntil: "networkidle2", timeout: 60000 }); await sleep(3000);
  const click = async (src, w = 1200) => { const ok = await p.evaluate((src) => { const r = new RegExp(src, "i"); const el = [...document.querySelectorAll("button,[role=tab],a,[role=button]")].find((e) => e.offsetParent && r.test((e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " "))); if (el) { el.click(); return true; } return false; }, src); await sleep(w); return ok; };
  for (const r of ["^Look around first", "^GOT IT$", "^Dismiss install tip$"]) await click(r, 300);
  return { p, click, errs };
}
const tapEl = async (p, el) => { const bx = await el.boundingBox(); await p.touchscreen.tap(bx.x + bx.width / 2, bx.y + bx.height / 2); };
const state = (p) => p.evaluate(() => ({
  opts: [...document.querySelectorAll("[role=option]")].length,
  chip: document.querySelector('[data-testid="picked-token"]')?.innerText.replace(/\s+/g, " ") ?? null,
  youGet: [...document.querySelectorAll("p")].find((e) => /^You get/.test(e.innerText))?.innerText.replace(/\s+/g, " ") ?? null,
  q: document.querySelector('input[aria-label="Search tokens"]')?.value ?? null,
  focused: document.activeElement?.tagName,
}));
// ── 1. Swap → Crypto: search an unverified low-liquidity token and TAP it
{
  const { p, click, errs } = await fresh();
  await click("^DEGEN BASE"); await click("^SWAP$", 2000);
  const input = await p.$('input[aria-label="Search tokens"]'); await input.tap(); await p.keyboard.type("bushido", { delay: 60 }); await sleep(3500);
  const before = await state(p);
  chk("swap: search shows the unverified token", before.opts >= 1, JSON.stringify(before.opts));
  await tapEl(p, await p.$("[role=option]")); await sleep(1500);
  let s = await state(p);
  chk("swap: tap selects it — chip shows token + address + Selected", !!s.chip && /bushido/i.test(s.chip) && /0x2873/i.test(s.chip) && /Selected/.test(s.chip), s.chip ?? "");
  chk("swap: unverified warning stays visible (does not block)", !!s.chip && /Unverified|Low-liquidity|No price|Look-alike/i.test(s.chip), "");
  chk("swap: 'You get' is the chosen token, not USDC", /BUSHIDO/i.test(s.youGet ?? "") && !/USDC/.test(s.youGet ?? ""), s.youGet ?? "");
  chk("swap: result list collapsed, keyboard closed", s.opts === 0 && s.focused !== "INPUT");
  await sleep(2500); s = await state(p);
  chk("swap: selection is still there 2.5s later (nothing resets it)", !!s.chip && /BUSHIDO/i.test(s.youGet ?? ""));
  // type another query then dismiss it — selection must survive
  await input.tap(); await p.keyboard.type("zz", { delay: 40 }); await sleep(800); await p.keyboard.press("Escape"); await p.evaluate(() => document.activeElement?.blur()); await sleep(500);
  s = await state(p);
  chk("swap: starting and abandoning another search keeps the selection", /BUSHIDO/i.test(s.youGet ?? ""), s.youGet ?? "");
  await p.screenshot({ path: "/tmp/e2e-shots/picker-selected.png" });
  // the quote is requested for the NEW token (watch the network), not for USDC
  const quoteUrls = []; p.on("request", (r) => { if (/quote|swap|route/i.test(r.url()) && /api/.test(r.url())) quoteUrls.push(r.url() + (r.postData() ?? "")); });
  const amt = await p.$("[data-swap-amount]"); if (amt) { await amt.focus(); await p.keyboard.down("Control"); await p.keyboard.press("a"); await p.keyboard.up("Control"); await p.keyboard.type("100", { delay: 40 }); }
  await click("^SEE PRICE", 12000);
  chk("swap: See price asks for a quote on the picked token", quoteUrls.some((u) => /0x28736[0-9a-f]*8f3b7/i.test(u)), `${quoteUrls.length} quote call(s)`);
  await p.screenshot({ path: "/tmp/e2e-shots/picker-quote.png" });
  chk("swap: no page errors", errs.length === 0, JSON.stringify(errs.slice(0, 2)));
  await p.close();
}
// ── 2. "Search every chain": pick a hit from another chain; chip + chain stay
{
  const { p, click } = await fresh();
  await click("^DEGEN BASE"); await click("^SWAP$", 2000);
  const input = await p.$('input[aria-label="Search tokens"]'); await input.tap(); await p.keyboard.type("pepe", { delay: 60 }); await sleep(800);
  const cb = await p.$('label input[type=checkbox]'); if (cb) { await tapEl(p, cb); }
  await sleep(3500);
  const opts = await p.$$("[role=option]");
  chk("every-chain: results listed", opts.length > 0, String(opts.length));
  const label = await p.evaluate((i) => document.querySelectorAll("[role=option]")[i]?.innerText.replace(/\s+/g, " "), opts.length > 1 ? 1 : 0);
  await tapEl(p, opts[opts.length > 1 ? 1 : 0]); await sleep(1800);
  const s = await state(p);
  chk("every-chain: picked hit sticks (chip or popular highlight) and 'You get' matches", /^You get/.test(s.youGet ?? "") && !/You get USD USDC/.test(s.youGet ?? "") , `${label.slice(0, 40)} → ${s.youGet}`);
  await sleep(2500);
  chk("every-chain: still selected later", !/You get USD USDC/.test((await state(p)).youGet ?? ""));
  await p.close();
}
// ── 3. Stock tokens tab: tap a chain badge; it stays selected and the search box keeps its text
{
  const { p, click } = await fresh();
  await click("^DEGEN BASE"); await click("^SWAP$", 2000); await click("^Stock tokens$", 1500);
  const input = await p.$('input[aria-label="Search stocks"]'); await input.tap(); await p.keyboard.type("AAPL", { delay: 60 }); await sleep(800);
  const badge = await p.$('button[aria-label^="AAPL"]');
  if (!badge) chk("stocks: result with chain badge", false); else {
    await tapEl(p, badge); await sleep(1200);
    const sel = await p.evaluate(() => [...document.querySelectorAll('button[aria-pressed="true"]')].map((e) => e.getAttribute("aria-label")));
    chk("stocks: tapped deployment stays selected", sel.some((x) => /AAPL/.test(x ?? "")), JSON.stringify(sel));
    await sleep(2000);
    const sel2 = await p.evaluate(() => [...document.querySelectorAll('button[aria-pressed="true"]')].map((e) => e.getAttribute("aria-label")));
    chk("stocks: still selected later + notices shown", sel2.some((x) => /AAPL/.test(x ?? "")) && /issued by/i.test(await p.evaluate(() => document.body.innerText)));
  }
  await p.close();
}
// ── 4. Trade page search → tap result opens the swap with that token chosen
{
  const { p, click } = await fresh();
  await click("^TRADE", 2500);
  const input = await p.$('input[aria-label="Search coins"]'); await input.tap(); await p.keyboard.type("bushido", { delay: 60 });
  await p.waitForFunction(() => /bushidotoadz7/i.test(document.body.innerText), { timeout: 20000 }).catch(() => {});
  const row = await p.evaluateHandle(() => [...document.querySelectorAll("li")].filter((e) => e.offsetParent && /bushidotoadz7/i.test(e.innerText)).sort((a, b) => a.innerText.length - b.innerText.length)[0]);
  const el = row.asElement();
  if (!el) chk("trade: search result row", false); else {
    await tapEl(p, el); await sleep(3000);
    const s = await state(p);
    chk("trade: tap on a result opens Swap with that token chosen + warning", !!s.chip && /bushidotoadz7/i.test(s.chip) && /Unverified|Low-liquidity/i.test(s.chip) && /BUSHIDOTOADZ7/i.test(s.youGet ?? ""), `${s.chip} || ${s.youGet}`);
  }
  await p.close();
}
await b.close(); console.log(failed ? `FAILED ${failed}` : "ALL PASS"); process.exit(failed ? 1 : 0);
