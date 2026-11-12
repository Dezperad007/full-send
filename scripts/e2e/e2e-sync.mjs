// Live e2e (throwaway wallets, no funds). Needs viem (+ puppeteer-core and Chrome for e2e-ui). Run: node scripts/e2e/<name>.mjs <https://url> [<other-host-url>]
// Never signs or sends a transaction: only the sign-in message is signed; every other wallet method is refused.
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
const P = process.argv[2]; const host = new URL(P).host;
const j = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
async function login(acc) {
  const { nonce } = await (await fetch(P + "/api/auth/nonce")).json();
  const message = [`${host} wants you to sign in to Full Send with your wallet.`, `Address: ${acc.address}`, `Purpose: sign in to sync your history, scheduled sends and contacts across your devices. This is NOT a transaction and costs no gas.`, `Chain ID: 8453`, `Nonce: ${nonce}`].join("\n");
  const signature = await acc.signMessage({ message });
  const r = await j(await fetch(P + "/api/auth/session", { method: "POST", headers: { "content-type": "application/json", origin: P }, body: JSON.stringify({ address: acc.address, chainId: 8453, nonce, signature }) }));
  if (!r.body.token) throw new Error("login failed " + JSON.stringify(r));
  return r.body.token;
}
const api = (t, path, init = {}) => fetch(P + path, { ...init, headers: { "content-type": "application/json", origin: P, ...(t ? { authorization: "Bearer " + t } : {}) } }).then(j);
const k1 = privateKeyToAccount(generatePrivateKey()), k2 = privateKeyToAccount(generatePrivateKey());
console.log("K1", k1.address.toLowerCase(), "K2", k2.address.toLowerCase());
const t1 = await login(k1), t2 = await login(k2);
const now = Date.now();
const hist = (id, account) => ({ id, timestamp: now - 1000, mode: "send", account, lines: [{ id: "l1", label: "Send 1 USDC → bob", chain: "base", status: "success", valueUsd: 1, hash: "0x" + "ab".repeat(32) }], totalUsd: 1, summary: "E2E test", batched: false });
const sched = (id, owner) => ({ id, mode: "reminder", chain: "base", chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bDA02913", symbol: "USDC", decimals: 6, amount: "1000000", recipient: { input: "bob", address: k2.address, label: "bob", source: "address" }, cadence: { freq: "once", hourUtc: 15, startAt: now + 86400000, tz: "America/New_York", hour: 9, minute: 0, count: null }, createdAt: now, expiresAt: now + 8 * 86400000, nextRunAt: now + 86400000, runs: 0, status: "active", owner });
const out = [];
const chk = (name, ok, extra = "") => { out.push(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); };
chk("no session → 401", (await api(null, "/api/sync")).status === 401);
chk("junk session → 401", (await api(t1.slice(0, -2) + "xx", "/api/sync")).status === 401);
chk("public handoff pending lookup retired → 401", (await api(null, `/api/handoff?pending=1&address=${k1.address}`)).status === 401);
const put = await api(t1, "/api/sync", { method: "POST", body: JSON.stringify({ records: [
  { kind: "history", id: "h1", u: now, data: hist("h1", k1.address) },
  { kind: "schedule", id: "s1", u: now, data: sched("s1", k1.address) },
  { kind: "contact", id: "c1", u: now, data: { id: "c1", label: "alice", address: k2.address, createdAt: now } } ] }) });
chk("K1 push 3 records", put.body.applied === 3, JSON.stringify(put.body));
const g1 = await api(t1, "/api/sync");
chk("K1 reads them back from Supabase", g1.body.records?.length === 3 && g1.body.full === true, `n=${g1.body.records?.length}`);
const g2 = await api(t2, "/api/sync");
chk("K2 sees nothing of K1's", g2.body.records?.length === 0);
const evil = await api(t2, "/api/sync", { method: "POST", body: JSON.stringify({ owner: k1.address, records: [
  { kind: "contact", id: "c1", u: now + 5000, data: { id: "c1", label: "EVIL", address: k1.address, createdAt: now } },
  { kind: "history", id: "h9", u: now, data: hist("h9", k1.address) },
  { kind: "schedule", id: "s9", u: now, data: sched("s9", k1.address) } ] }) });
chk("K2 can't plant history/schedules naming K1", evil.body.rejectedCount === 2, JSON.stringify({ applied: evil.body.applied, rejected: evil.body.rejectedCount }));
const g1b = await api(t1, "/api/sync");
chk("K1's contact is untouched by K2's same-id write", g1b.body.records.find((r) => r.id === "c1")?.data?.label === "alice");
chk("K2 only has its own contact", (await api(t2, "/api/sync")).body.records.map((r) => r.data?.label).join() === "EVIL");
const stale = await api(t1, "/api/sync", { method: "POST", body: JSON.stringify({ records: [{ kind: "contact", id: "c1", u: now - 99999, data: { id: "c1", label: "stale", address: k2.address, createdAt: now } }] }) });
chk("older write loses (LWW)", stale.body.applied === 0 && stale.body.stale === 1);
const cur = g1.body.cursor;
await api(t1, "/api/sync", { method: "POST", body: JSON.stringify({ records: [{ kind: "schedule", id: "s1", u: now + 10, data: null }] }) });
const delta = await api(t1, `/api/sync?since=${cur}`);
chk("tombstone arrives in incremental pull", delta.body.records.length === 1 && delta.body.records[0].data === null, JSON.stringify(delta.body.records.map((r) => r.id)));
chk("oversize body refused", (await api(t1, "/api/sync", { method: "POST", body: JSON.stringify({ records: [{ kind: "history", id: "x", u: 1, data: { pad: "x".repeat(950000) } }] }) })).status === 413);
const link = (b) => api(null, "/api/auth/link", { method: "POST", body: JSON.stringify(b) });
chk("v3.38 link: forged Privy token → 401 (no session issued)", (await link({ kind: "privy", token: "x".repeat(40), address: k1.address })).status === 401);
chk("v3.38 link: forged Quick Auth token → 401", (await link({ kind: "farcaster", token: "y".repeat(40), address: k1.address })).status === 401);
chk("v3.38 link: a real wallet session is NOT accepted as proof → 401", (await link({ kind: "privy", token: t1, address: k1.address })).status === 401);
chk("v3.38 link: bad body → 400", (await link({ kind: "privy", token: "z", address: "nope" })).status === 400);
const act = await fetch(P + "/api/activity?address=0x659393e9bfc4c1bf723573604dae1a744073c700", { headers: { origin: P } }).then(j);
chk("activity feed responds", act.status === 200 && Array.isArray(act.body.items), `items=${act.body.items?.length} sources=${JSON.stringify(act.body.sources)} newest=${act.body.items?.[0] && new Date(act.body.items[0].ts).toISOString()}`);
console.log(out.join("\n"));
console.log("TEST_ADDRS", k1.address.toLowerCase(), k2.address.toLowerCase());
