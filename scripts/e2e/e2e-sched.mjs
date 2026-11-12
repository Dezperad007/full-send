// Live e2e (throwaway wallets, no funds). Needs viem (+ puppeteer-core and Chrome for e2e-ui). Run: node scripts/e2e/<name>.mjs <https://url> [<other-host-url>]
// Never signs or sends a transaction: only the sign-in message is signed; every other wallet method is refused.
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { readFileSync } from "node:fs";
const P = process.argv[2]; const host = new URL(P).host;
const j = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
async function login(acc) {
  const { nonce } = await (await fetch(P + "/api/auth/nonce")).json();
  const message = [`${host} wants you to sign in to Full Send with your wallet.`, `Address: ${acc.address}`, `Purpose: sign in to sync your history, scheduled sends and contacts across your devices. This is NOT a transaction and costs no gas.`, `Chain ID: 8453`, `Nonce: ${nonce}`].join("\n");
  const signature = await acc.signMessage({ message });
  const r = await j(await fetch(P + "/api/auth/session", { method: "POST", headers: { "content-type": "application/json", origin: P }, body: JSON.stringify({ address: acc.address, chainId: 8453, nonce, signature }) }));
  return r.body.token;
}
const k = privateKeyToAccount(generatePrivateKey()); const other = privateKeyToAccount(generatePrivateKey());
const t = await login(k), t2 = await login(other);
const api = (tok, path, init = {}) => fetch(P + path, { ...init, headers: { "content-type": "application/json", origin: P, ...(tok ? { authorization: "Bearer " + tok } : {}) } }).then(j);
const out = []; const chk = (n, ok, x = "") => out.push(`${ok ? "PASS" : "FAIL"} ${n} ${x}`);
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const now = Date.now();
const base = { mode: "reminder", label: "", chainId: 8453, token: USDC, tokenSymbol: "USDC", decimals: 6, amount: "1000000", recipient: other.address, recipientLabel: "bob" };
const NY = "America/New_York";
const g0 = await api(t, "/api/schedules");
chk("auto-pay config visible", g0.status === 200, `executor=${g0.body.executor} spender=${g0.body.spender ? "set" : "none"}`);
const once = await api(t, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, cadence: { freq: "once", hourUtc: 15, startAt: now + 70_000, tz: NY, hour: 9, minute: 0, count: null }, expiresAt: Math.floor(now / 1000) + 7 * 86400 }) });
chk("create one-time", once.status === 201, JSON.stringify(once.body));
const weekly = await api(t, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, cadence: { freq: "weekly", weekday: 5, hourUtc: 15, tz: NY, hour: 9, minute: 0, count: 3 }, expiresAt: Math.floor(now / 1000) + 60 * 86400 }) });
chk("create weekly Fri 9:00 NY x3", weekly.status === 201);
const list = async () => (await api(t, "/api/schedules")).body.schedules;
let rows = await list();
const w = rows.find((r) => r.id === weekly.body.id);
const nxt = new Date(w.nextRunAt);
const nyParts = new Intl.DateTimeFormat("en-US", { timeZone: NY, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(nxt);
chk("weekly next run is a Friday 09:00 New York", /^Fri, 09:00/.test(nyParts), nyParts);
chk("create permission w/o valid signature refused", [400, 503].includes((await api(t, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, mode: "permission", cadence: { freq: "weekly", weekday: 5, hourUtc: 15, tz: NY, hour: 9, minute: 0, count: 3 }, expiresAt: Math.floor(now / 1000) + 60 * 86400, permission: { signature: "0x00", data: { account: k.address, spender: other.address, token: USDC, allowance: "1000000", period: 604800, start: Math.floor(now / 1000), end: Math.floor(now / 1000) + 3600, salt: "1", extraData: "0x" } } }) })).status));
chk("pause", (await api(t, `/api/schedules/${weekly.body.id}`, { method: "PATCH", body: JSON.stringify({ action: "pause" }) })).status === 200 && (await list()).find((r) => r.id === weekly.body.id).status === "paused");
chk("resume", (await api(t, `/api/schedules/${weekly.body.id}`, { method: "PATCH", body: JSON.stringify({ action: "resume" }) })).status === 200 && (await list()).find((r) => r.id === weekly.body.id).status === "active");
const before = (await list()).find((r) => r.id === weekly.body.id).nextRunAt;
await api(t, `/api/schedules/${weekly.body.id}`, { method: "PATCH", body: JSON.stringify({ action: "skip" }) });
const after = (await list()).find((r) => r.id === weekly.body.id).nextRunAt;
chk("skip moves next run a week later", after - before >= 6.9 * 86400_000 && after - before <= 7.1 * 86400_000, `${(after - before) / 86400_000}d`);
chk("edit amount", (await api(t, `/api/schedules/${weekly.body.id}`, { method: "PATCH", body: JSON.stringify({ action: "edit", amount: "2500000" }) })).status === 200 && (await list()).find((r) => r.id === weekly.body.id).amount === "2500000");
chk("another wallet can't touch it (404)", (await api(t2, `/api/schedules/${weekly.body.id}`, { method: "PATCH", body: JSON.stringify({ action: "revoke" }) })).status === 404);
chk("another wallet sees none of mine", (await api(t2, "/api/schedules")).body.schedules.length === 0);
chk("cancel weekly", (await api(t, `/api/schedules/${weekly.body.id}`, { method: "PATCH", body: JSON.stringify({ action: "revoke" }) })).status === 200 && !(await list()).some((r) => r.id === weekly.body.id));
// wait for the real cron (Supabase pg_cron every 5 min) to fire the one-time reminder
const id = once.body.id; const t0 = Date.now(); let fired = null;
console.log("waiting for pg_cron to remind", id, "…");
while (Date.now() - t0 < 420_000) {
  const r = (await list()).find((x) => x.id === id);
  if (r && r.dueSince) { fired = r; break; }
  await new Promise((r) => setTimeout(r, 15_000));
}
chk("pg_cron reminded the due one-time schedule within 7 min", !!fired, fired ? `dueSince-startAt=${Math.round((fired.dueSince - (now + 70000)) / 1000)}s nextRunAt=${fired.nextRunAt === Number.MAX_SAFE_INTEGER ? "NEVER" : fired.nextRunAt} status=${fired.status}` : "");
const done = await api(t, `/api/schedules/${id}`, { method: "PATCH", body: JSON.stringify({ action: "done", tx: "0x" + "ab".repeat(32) }) });
const fin = (await api(t, "/api/schedules")).body.schedules.find((x) => x.id === id);
chk("mark done after the user's confirmed tx → finished, no more nags", done.status === 200 && fin.status === "done" && fin.runs === 1 && !fin.dueSince, `status=${fin?.status} runs=${fin?.runs}`);
await api(t, `/api/schedules/${id}`, { method: "PATCH", body: JSON.stringify({ action: "revoke" }) });
console.log(out.join("\n")); console.log("TEST_OWNERS", k.address.toLowerCase(), other.address.toLowerCase());
