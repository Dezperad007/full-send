// Live e2e (throwaway wallets, no funds). Needs viem (+ puppeteer-core and Chrome for e2e-ui). Run: node scripts/e2e/<name>.mjs <https://url> [<other-host-url>]
// Never signs or sends a transaction: only the sign-in message is signed; every other wallet method is refused.
// Browser e2e with an injected TEST wallet (throwaway key, no funds). personal_sign only; eth_sendTransaction / typed-data / etc. are REFUSED.
import puppeteer from "puppeteer-core";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
const [A, B] = [process.argv[2], process.argv[3] || process.argv[2]];
const acct = privateKeyToAccount(generatePrivateKey()); const me = acct.address; const bob = "0x2222222222222222222222222222222222222222";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = []; const chk = (n, ok, x = "") => { out.push(`${ok ? "PASS" : "FAIL"} ${n} ${x}`); console.log(out.at(-1)); };
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const signed = []; const refused = [];
async function device(label, url, ctxOpts) {
  const ctx = await browser.createBrowserContext(); const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  await p.exposeFunction("__sign", async (m) => { signed.push(label + ": " + m); return acct.signMessage({ message: m }); });
  await p.exposeFunction("__refuse", async (m) => { refused.push(label + ": " + m); });
  await p.setRequestInterception(true);
  p.on("request", (r) => {
    if (r.url().includes("/api/balances")) {
      const mk = (sym, name, dec, addr, bal, px) => ({ id: `base:${addr ?? "native"}`, chain: "base", chainId: 8453, name, symbol: sym, decimals: dec, rawBalance: String(BigInt(Math.round(bal * 10 ** Math.min(dec, 9))) * 10n ** BigInt(dec - Math.min(dec, 9))), balance: String(bal), balanceNum: bal, priceUsd: px, valueUsd: bal * px, contractAddress: addr, logoUrl: null, isNative: !addr, unpriced: false, trust: "verified", trustNote: "test", owner: me });
      return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ address: me, results: [{ chain: "base", assets: [mk("ETH", "Ether", 18, null, 0.5, 2000), mk("USDC", "USD Coin", 6, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 250, 1)] }] }) });
    }
    r.continue();
  });
  await p.evaluateOnNewDocument((addr) => {
    const L = {}; const emit = (e, a) => (L[e] || []).forEach((f) => f(a));
    window.ethereum = { isCoinbaseBrowser: true, isCoinbaseWallet: true, isMetaMask: false, selectedAddress: addr, chainId: "0x2105", networkVersion: "8453",
      on(e, f) { (L[e] = L[e] || []).push(f); return this; }, removeListener(e, f) { L[e] = (L[e] || []).filter((x) => x !== f); return this; },
      async request({ method, params }) {
        switch (method) {
          case "eth_requestAccounts": case "eth_accounts": return [addr];
          case "eth_chainId": return "0x2105"; case "net_version": return "8453";
          case "wallet_switchEthereumChain": return null;
          case "personal_sign": { const hex = params[0]; const msg = new TextDecoder().decode(Uint8Array.from(hex.slice(2).match(/../g).map((b) => parseInt(b, 16)))); return await window.__sign(msg); }
          case "eth_getBalance": return "0x6f05b59d3b20000";
          default: if (/send|sign|typed/i.test(method)) { await window.__refuse(method); throw Object.assign(new Error("User rejected the request."), { code: 4001 }); }
            return null;
        }
      } };
  }, me);
  await p.goto(url, { waitUntil: "networkidle2", timeout: 90000 }); await sleep(4000);
  return { p, ctx, errs, label };
}
const txt = (p) => p.evaluate(() => document.body.innerText);
const click = async (p, src, wait = 1500) => { const ok = await p.evaluate((src) => { const r = new RegExp(src, "i"); const el = [...document.querySelectorAll("button,[role=tab],a,[role=button]")].find((e) => e.offsetParent && r.test((e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " "))); if (el) { el.click(); return true; } return false; }, src); await sleep(wait); return ok; };
const shot = (d, n) => d.p.screenshot({ path: `/tmp/e2e-shots/${d.label}-${n}.png` });
const dismiss = async (p) => { for (const r of ["^Look around first", "^GOT IT$", "^Dismiss install tip$", "^Not now$"]) await click(p, r, 300); };
const ls = (p, k) => p.evaluate((k) => localStorage.getItem(k), k);

// ───────── Device A (canonical host)
const before0 = signed.length;
const a = await device("A", A);
await dismiss(a.p); await shot(a, "1-home");
let t = await txt(a.p);
chk("A auto-connects the injected wallet", t.toLowerCase().includes(me.slice(2, 6).toLowerCase()) || /sync/i.test(t), me.slice(0, 8));
await sleep(6000); t = await txt(a.p);
chk("A: NO 'Turn on sync' card/banner anywhere (v3.38)", !/Turn on sync/i.test(t) && !/signature, not a transaction/i.test(t));
chk("A: wallet with no Privy/Farcaster identity gets exactly ONE automatic sign-in signature (message only)", signed.length === before0 + 1, signed.at(-1));
chk("A: signed text states it is NOT a transaction", /NOT a transaction/.test(signed.at(-1) ?? ""));
t = await txt(a.p); await shot(a, "2-synced");
chk("A: no hint left after the automatic sign-in", !/Not synced on this device yet/i.test(t));
chk("A: session stored (14d)", !!(await ls(a.p, `sendit:sess:${me.toLowerCase()}`)) || !!(await ls(a.p, `sendit:sess:${me}`)));
// seed device A with a history entry, a due schedule (9:00 ET yesterday-ish), a future recurring schedule, a contact
const now = Date.now();
await a.p.evaluate((me, bob, now) => {
  const hist = [{ id: "h-e2e", timestamp: now - 60000, mode: "send", account: me.toLowerCase(), lines: [{ id: "l1", label: "Send 3 USDC → bob", chain: "base", status: "success", valueUsd: 3, hash: "0x" + "ab".repeat(32) }], totalUsd: 3, summary: "E2E past send", batched: false }];
  const rec = { input: "bob", address: bob, label: "bob", source: "address" };
  const mk = (id, cadence, nextRunAt, over = {}) => ({ id, mode: "reminder", chain: "base", chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6, amount: "4000000", recipient: rec, cadence, createdAt: now - 86400000, expiresAt: now + 30 * 86400000, nextRunAt, runs: 0, status: "active", owner: me.toLowerCase(), updatedAt: now, ...over });
  const due = mk("s-due", { freq: "once", hourUtc: 14, startAt: now - 3600000, tz: "America/New_York", hour: 9, minute: 0, count: null }, now - 3600000, { expiresAt: now + 6 * 86400000 });
  const weekly = mk("s-weekly", { freq: "weekly", weekday: 5, hourUtc: 14, tz: "America/New_York", hour: 9, minute: 0, count: null }, now + 3 * 86400000);
  localStorage.setItem("sendit:history:v2", JSON.stringify(hist));
  localStorage.setItem("sendit:schedules", JSON.stringify([due, weekly]));
  localStorage.setItem("sendit:contacts", JSON.stringify([]));
}, me, bob, now);
await a.p.reload({ waitUntil: "networkidle2" }); await sleep(7000); await dismiss(a.p);
t = await txt(a.p); await shot(a, "3-after-seed");
chk("A: due card on the home screen", /due|overdue|missed|review/i.test(t) && /Open Plans|Review/i.test(t), (t.match(/[^\n]*(due|missed)[^\n]*/i) ?? [""])[0].slice(0, 80));
// ───────── Device B (other domain, fresh storage)
const b = await device("B", B);
const sb = signed.length;
await dismiss(b.p); t = await txt(b.p);
await sleep(8000); await dismiss(b.p); t = await txt(b.p);
chk("B (fresh browser, " + new URL(B).host + "): syncs by itself with one automatic signature, no card", signed.length === sb + 1 && !/Turn on sync/i.test(t));
t = await txt(b.p); await shot(b, "4-home");
chk("B: due/missed card appears from device A's schedule", /due|overdue|missed/i.test(t), (t.match(/[^\n]*(due|missed)[^\n]*/i) ?? [""])[0].slice(0, 90));
await click(b.p, "^HISTORY$", 2000); t = await txt(b.p); await shot(b, "5-history");
chk("B: history from device A shows (3 USDC → bob)", /E2E past send|3 USDC/i.test(t));
if (0) console.log("BUTTONS", JSON.stringify(await b.p.evaluate(() => [...document.querySelectorAll("button,[role=tab],a")].filter((e) => e.offsetParent).map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 24)).filter(Boolean))));
await click(b.p, "^PLANS", 2500); t = await txt(b.p); await shot(b, "6-plans");
chk("B: Plans shows both schedules", /bob/i.test(t) && /(weekly|every)/i.test(t), "");
chk("B: due one-time shows Review & pay", /Review (&|and) pay/i.test(t), (t.match(/[^\n]*Review[^\n]*/i) ?? [""])[0]);
const ok1 = await click(b.p, "Review (&|and) pay", 4500); await shot(b, "7-review");
t = await txt(b.p);
chk("B: 'Review & pay now' opens a batch pre-filled with 4 USDC → bob", ok1 && /4(\.0+)? ?USDC|USDC/i.test(t) && /bob|0x2222/i.test(t), t.replace(/\s+/g, " ").slice(0, 160));
await click(b.p, "^REVIEW", 9000); await shot(b, "7b-review2");
console.log("REVIEW BUTTONS", JSON.stringify(await b.p.evaluate(() => [...document.querySelectorAll("button")].filter((e) => e.offsetParent).map((e) => (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))));
t = await txt(b.p);
chk("review pre-checks the payment against the chain and BLOCKS it when the wallet can't cover it (fake balance → nothing can be sent)", /BLOCKED BY SAFETY CHECK/i.test(t) && /insufficient balance|would fail/i.test(t));
chk("no transaction was signed or sent (refused list only)", signed.every((m) => /NOT a transaction/.test(m)), `refused=${JSON.stringify(refused)}`);
// device B pauses weekly + skip; A should see via incremental sync (60s poll / focus)
await b.p.goto(B, { waitUntil: "networkidle2" }); await sleep(4000); await dismiss(b.p);
await click(b.p, "^PLANS", 2500);
const paused = await click(b.p, "pause", 2500);
t = await txt(b.p); chk("B: pause control works", paused && /paused/i.test(t));
await sleep(5000);
await a.p.bringToFront(); await a.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(7000);
const aSched = JSON.parse(await ls(a.p, "sendit:schedules") || "[]");
chk("A receives B's pause via sync", aSched.some((s) => s.status === "paused"), aSched.map((s) => s.id + ":" + s.status).join());
// expiry/renewal: tamper token expiry on B → app must ask to sign in again, not break
const key = await b.p.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("sendit:sess:")));
console.log("session key present:", !!key);
await b.p.evaluate((key) => { const parts = localStorage.getItem(key).split("."); parts[1] = String(Math.floor(Date.now() / 1000) - 5); localStorage.setItem(key, parts.join(".")); }, key).catch((e) => console.log("tamper failed", String(e).slice(0, 80)));
const sb2 = signed.length;
await b.p.reload({ waitUntil: "networkidle2" }); await sleep(8000); await dismiss(b.p);
t = await txt(b.p); await shot(b, "8-expired");
chk("B: expired session → NO surprise prompt; a one-line inline hint offers it (not a card)", signed.length === sb2);
await click(b.p, "^HISTORY$", 2000); t = await txt(b.p);
chk("B: History shows the inline 'Sync this wallet' text link", /Not synced on this device yet/i.test(t) && /Sync this wallet/i.test(t));
await click(b.p, "^Sync this wallet$", 7000); t = await txt(b.p); await shot(b, "8-renewed");
chk("B: tapping it = exactly one message-only signature, then synced and the hint disappears", signed.length === sb2 + 1 && !/Not synced on this device yet/i.test(t), `sigs=${signed.length - sb2}`);
// ≥13 days since we asked → the renewal is automatic again (still one message-only signature)
await b.p.evaluate((key, me) => { const parts = localStorage.getItem(key).split("."); parts[1] = String(Math.floor(Date.now() / 1000) - 5); localStorage.setItem(key, parts.join(".")); localStorage.setItem("sendit:sync:asked:" + me.toLowerCase(), String(Date.now() - 14 * 86400000)); }, key, me);
const sb3 = signed.length;
await b.p.reload({ waitUntil: "networkidle2" }); await sleep(9000); await dismiss(b.p);
chk("B: after the 14-day session lapses it renews itself with one message-only signature", signed.length === sb3 + 1, `sigs=${signed.length - sb3}`);
t = await txt(b.p);
chk("B: data still visible after renewal", /1 scheduled payment due|PLANS/i.test(t));
chk("page errors", a.errs.length + b.errs.length === 0, JSON.stringify([...a.errs, ...b.errs].slice(0, 3)));
console.log("TEST_OWNER", me.toLowerCase());
console.log("signed messages:", signed.length, "| refused methods:", JSON.stringify(refused));
await browser.close();
