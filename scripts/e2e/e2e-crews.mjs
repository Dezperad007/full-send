// Live e2e (throwaway wallets, no funds). Needs viem (+ puppeteer-core and Chrome for e2e-ui). Run: node scripts/e2e/<name>.mjs <https://url> [<other-host-url>]
// Never signs or sends a transaction: only the sign-in message is signed; every other wallet method is refused.
// Crews e2e (throwaway wallet, personal_sign only).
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
const bobA = "0x2222222222222222222222222222222222222222", aliceA = "0x3333333333333333333333333333333333333333", carolA = "0x4444444444444444444444444444444444444444";
const fill = async (p, label, value) => { const el = await p.$(`[aria-label="${label}"]`); if (!el) return false; await el.click({ clickCount: 3 }); await p.keyboard.press("Backspace"); if (value) await el.type(value, { delay: 20 }); return true; };
const crews = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("sendit:crews") || "[]"));
const overflow = (p) => p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
const sel = async (p, label, textRe) => p.evaluate((label, textRe) => { const s = document.querySelector(`select[aria-label="${label}"]`); if (!s) return false; const o = [...s.options].find((o) => new RegExp(textRe, "i").test(o.text)); if (!o) return false; s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); return true; }, label, textRe);

const toCrews = (p) => p.evaluate(() => { const h = [...document.querySelectorAll("*")].find((e) => e.offsetParent && e.children.length === 0 && /^crews · \d+$/i.test((e.textContent || "").trim())); h?.scrollIntoView({ block: "start" }); window.scrollBy(0, -70); });
const a = await device("A", A); await dismiss(a.p); await sleep(5000); await dismiss(a.p);
// 1. empty states
await click(a.p, "^CONTACTS$", 1500); let t = await txt(a.p); await shot(a, "c1-empty");
chk("empty: Crews panel shows 'No crews' and tells you to save a contact first", /No crews/i.test(t) && /Save a contact first/i.test(t));
chk("empty: no 'New crew' button when there are no contacts", !/New crew/i.test(t));
// seed contacts then reload
await a.p.evaluate((b, al, c) => { const now = Date.now(); localStorage.setItem("sendit_address_book", JSON.stringify([{ id: "c-alice", label: "alice", address: al, createdAt: now }, { id: "c-bob", label: "bob", address: b, createdAt: now }, { id: "c-carol", label: "carol", address: c, createdAt: now }])); }, bobA, aliceA, carolA);
await a.p.reload({ waitUntil: "networkidle2" }); await sleep(7000); await dismiss(a.p); await click(a.p, "^CONTACTS$", 1500);
t = await txt(a.p);
chk("with contacts: empty crews text invites 'New crew' and the button shows", /Tap New crew/i.test(t) && /New crew/i.test(t));
// 2. create
await click(a.p, "^New crew$", 800);
chk("create: form opens with name, token and one amount box per contact", !!(await a.p.$('[aria-label="Crew name"]')) && !!(await a.p.$('[aria-label="Amount for alice"]')) && !!(await a.p.$('[aria-label="Amount for carol"]')));
await click(a.p, "^Save crew$", 600); t = await txt(a.p);
chk("create: saving empty name → 'Name the crew'", /Name the crew/i.test(t));
await fill(a.p, "Crew name", "rent"); await click(a.p, "^Save crew$", 600); t = await txt(a.p);
chk("create: name but no amounts → 'Add at least one member'", /Add at least one member/i.test(t));
const tokOk = await sel(a.p, "Token", "^USDC");
await fill(a.p, "Amount for alice", "10"); await fill(a.p, "Amount for bob", "5");
await toCrews(a.p); await sleep(500); await shot(a, "c2-form");
const ov1 = await overflow(a.p);
chk("mobile: crew form has no horizontal overflow (390px)", ov1.sw <= ov1.iw + 1, JSON.stringify(ov1));
await click(a.p, "^Save crew$", 1200); t = await txt(a.p);
let cs = await crews(a.p);
chk("create: crew saved (rent · 2 people · USDC)", tokOk && cs.length === 1 && cs[0].name === "rent" && cs[0].symbol === "USDC" && cs[0].members.length === 2, JSON.stringify(cs.map((c) => [c.name, c.symbol, c.members.length])));
chk("create: row reads '2 people · USDC' with Edit / Select / Repeat / delete", /2 people · USDC/i.test(t) && !!(await a.p.$('[aria-label="Edit crew rent"]')) && !!(await a.p.$('[aria-label="Delete crew rent"]')));
await toCrews(a.p); await sleep(500); await shot(a, "c3-list");
// 3. edit: rename, add carol, remove bob
await click(a.p, "^Edit crew rent$|^Edit$", 800);
const pre = { alice: await a.p.$eval('[aria-label="Amount for alice"]', (e) => e.value), bob: await a.p.$eval('[aria-label="Amount for bob"]', (e) => e.value), carol: await a.p.$eval('[aria-label="Amount for carol"]', (e) => e.value) };
chk("edit: form opens pre-filled with the saved amounts (alice 10, bob 5, carol blank)", pre.alice === "10" && pre.bob === "5" && pre.carol === "", JSON.stringify(pre));
await fill(a.p, "Crew name", "rent2"); await fill(a.p, "Amount for carol", "7"); await fill(a.p, "Amount for bob", "");
t = await txt(a.p); chk("edit: live count says '2 in crew'", /2 in crew/i.test(t));
await click(a.p, "^Save changes$", 1200);
cs = await crews(a.p);
chk("edit+add/remove members: now rent2 = alice 10 + carol 7 (bob removed), same id", cs.length === 1 && cs[0].name === "rent2" && cs[0].members.map((m) => m.contactId + ":" + m.amount).join() === "c-alice:10,c-carol:7", JSON.stringify(cs[0]?.members));
// edit → cancel leaves it untouched
await click(a.p, "^Edit crew rent2$|^Edit$", 600); await fill(a.p, "Crew name", "zzz"); await click(a.p, "^Cancel$", 600);
cs = await crews(a.p); chk("edit: Cancel discards changes", cs[0].name === "rent2");
// 4. repeat
await click(a.p, "^Repeat$", 3000); t = await txt(a.p); await shot(a, "c4-repeat");
const dr = await a.p.evaluate(() => ({ note: document.body.innerText.includes('Crew "rent2"'), who: [...document.querySelectorAll("li,div")].map((e) => e.innerText || "").filter((x) => /^→/.test(x.trim())).slice(0, 4), vals: [...document.querySelectorAll("input[inputmode=decimal]")].map((e) => e.value) }));
chk("repeat: opens Send with the crew's 2 payments prefilled (alice 10, carol 7, no bob)", dr.note && /alice/.test(t) && dr.vals.join() === "10,7" && !dr.who.join(" ").includes("bob"), JSON.stringify(dr));
cs = await crews(a.p); chk("repeat: records 'last used'", !!cs[0].lastRunAt);
// back to contacts
await a.p.goto(A, { waitUntil: "networkidle2" }); await sleep(5000); await dismiss(a.p); await click(a.p, "^CONTACTS$", 1500);
// 5. select → Send to N
await click(a.p, "^Select$|Select the members of rent2", 1000); t = await txt(a.p); await shot(a, "c5-selected");
chk("select: action bar says '2 contacts selected'", /2 contacts selected/i.test(t));
await click(a.p, "^Send to 2$", 3500); t = await txt(a.p); await shot(a, "c6-sendto");
const rc = await a.p.evaluate(() => [...document.querySelectorAll("span,li,button")].map((e) => (e.innerText || "").trim()).filter((x) => /^(alice|bob|carol) ?×?$/i.test(x.replace(/\s*[×x✕]$/, "").trim()) && x.length < 14));
chk("Send to N: composer opens with alice and carol as recipient chips (you enter amounts)", /who are you sending to/i.test(t) && rc.some((x) => /alice/i.test(x)) && rc.some((x) => /carol/i.test(x)) && !rc.some((x) => /bob/i.test(x)), JSON.stringify(rc));
// 6. sync: device B
await a.p.goto(A, { waitUntil: "networkidle2" }); await sleep(6000); await dismiss(a.p);
const b = await device("B", A); await dismiss(b.p); await sleep(9000); await dismiss(b.p);
await click(b.p, "^CONTACTS$", 1500); t = await txt(b.p); await shot(b, "c7-B");
chk("sync: device B (fresh browser) shows crew rent2 and the 3 contacts", /rent2/i.test(t) && /alice/i.test(t) && /carol/i.test(t) && /bob/i.test(t));
// edit on B, see on A
await click(b.p, "^Edit crew rent2$|^Edit$", 600); await fill(b.p, "Crew name", "rent3"); await click(b.p, "^Save changes$", 1500); await sleep(6000);
await a.p.bringToFront(); await a.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(9000);
cs = await crews(a.p); chk("sync: A receives B's rename (rent3)", cs[0]?.name === "rent3", cs.map((c) => c.name).join());
// 7. delete (on B) with confirm
await b.p.bringToFront(); await click(b.p, "^Delete crew rent3$", 1000); t = await txt(b.p); await shot(b, "c8-confirm");
chk("delete: asks 'Delete crew \"rent3\"?' first and says contacts stay", /Delete crew "rent3"\?/i.test(t) && /contacts stay/i.test(t));
await click(b.p, "^Keep$", 800); chk("delete: Keep leaves the crew", (await crews(b.p)).length === 1);
await click(b.p, "^Delete crew rent3$", 800); await click(b.p, "^Delete$", 1200); t = await txt(b.p);
chk("delete: crew removed, empty state returns, contacts intact", (await crews(b.p)).length === 0 && /No crews/i.test(t) && /alice/i.test(t) && /bob/i.test(t));
await sleep(6000); await a.p.bringToFront(); await a.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await sleep(9000);
chk("sync: A sees the deletion", (await crews(a.p)).length === 0, String((await crews(a.p)).length));
// 8. many members / long name on mobile
await a.p.evaluate(() => { const now = Date.now(); const book = JSON.parse(localStorage.getItem("sendit_address_book")); for (let i = 0; i < 25; i++) book.push({ id: "x" + i, label: "friend-with-a-fairly-long-name-" + i, address: "0x" + (i + 16).toString(16).padStart(2, "0").repeat(20), createdAt: now }); localStorage.setItem("sendit_address_book", JSON.stringify(book)); localStorage.setItem("sendit:crews", JSON.stringify([{ id: "crew-long", name: "A very long crew name that should truncate nicely on a phone", chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bDA02913", symbol: "USDC", members: [{ contactId: "c-alice", amount: "1.5" }, { contactId: "c-bob", amount: "2" }, { contactId: "gone-contact", amount: "3" }], createdAt: now }])); });
await a.p.reload({ waitUntil: "networkidle2" }); await sleep(7000); await dismiss(a.p); await click(a.p, "^CONTACTS$", 1500);
const ov2 = await overflow(a.p); await toCrews(a.p); await sleep(500); await shot(a, "c9-long");
chk("mobile: long crew name + many contacts → no horizontal overflow", ov2.sw <= ov2.iw + 1, JSON.stringify(ov2));
await click(a.p, "^Edit$", 800); t = await txt(a.p); await toCrews(a.p); await sleep(500); await shot(a, "c10-long-edit");
chk("edit: a member whose contact was deleted is flagged and dropped on save", /no longer in your contacts/i.test(t));
const ov3 = await overflow(a.p); chk("mobile: edit form with 28 contacts has no horizontal overflow", ov3.sw <= ov3.iw + 1, JSON.stringify(ov3));
const small = await a.p.evaluate(() => [...document.querySelectorAll("button")].filter((e) => e.offsetParent && /crew|Edit|Select|Repeat/i.test((e.innerText || e.getAttribute("aria-label") || ""))).map((e) => { const r = e.getBoundingClientRect(); return [(e.innerText || e.getAttribute("aria-label")).slice(0, 20), Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => h < 28));
chk("mobile: crew buttons are at least 28px tall", small.length === 0, JSON.stringify(small));
await click(a.p, "^Save changes$", 1000); cs = await crews(a.p);
chk("edit: saving dropped the missing member (2 left)", cs[0]?.members.length === 2, JSON.stringify(cs[0]?.members));
chk("no tx signed/sent (only message signatures)", signed.every((m) => /NOT a transaction/i.test(m)), `refused=${JSON.stringify(refused)}`);
chk("page errors", a.errs.length + b.errs.length === 0, JSON.stringify([...a.errs, ...b.errs].slice(0, 3)));
console.log("TEST_OWNER", me.toLowerCase());
await browser.close();
