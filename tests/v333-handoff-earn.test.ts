import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collectHandoff, handoffSchema, handoffSummary, isHandoffKey, mergeHandoff } from "@/features/app/lib/handoff";
import { costBasis, DEPOSIT_TOPIC, earnedView, flowsFromRpcLogs, scanEarnFlows, WITHDRAW_TOPIC } from "@/features/app/lib/earn";

class Mem implements Storage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}
const OWNER = "0x659393e9bfc4c1bf723573604dae1a744073c700";
const VAULT = "0xca81f84bcb764b41f97e336061c36fd7e1d91f70";

describe("v3.33 handoff (vercel.app → full-send.tech)", () => {
  it("collects only allowlisted keys, never session tokens or prefs", () => {
    const s = new Mem();
    s.setItem("sendit:history:v2", JSON.stringify([{ id: "h1", timestamp: 1 }]));
    s.setItem("sendit:schedules", JSON.stringify([{ id: "s1" }]));
    s.setItem(`si-earn2:${VAULT}:${OWNER}`, '{"p":"1","s":"1"}');
    s.setItem("sendit:sess:0xabc", "secret-token");
    s.setItem("privy:token", "x");
    s.setItem("sendit:hideDust:v2", "true");
    const h = collectHandoff(s)!;
    expect(Object.keys(h.items).sort()).toEqual(["sendit:history:v2", "sendit:schedules", `si-earn2:${VAULT}:${OWNER}`].sort());
    expect(handoffSchema.safeParse(h).success).toBe(true);
    expect(isHandoffKey("privy:token")).toBe(false);
  });
  it("nothing worth moving → null", () => {
    const s = new Mem(); s.setItem("sendit:onboarded", "true"); s.setItem("sendit:history:v2", "[]");
    expect(collectHandoff(s)).toBeNull();
  });
  it("schema rejects unexpected keys (can't plant arbitrary storage)", () => {
    expect(handoffSchema.safeParse({ v: 1, at: 1, items: { "privy:token": "x" } }).success).toBe(false);
    expect(handoffSchema.safeParse({ v: 1, at: 1, items: { "sendit:sess:0xabc": "x" } }).success).toBe(false);
  });
  it("merges as a union where existing entries win, newest history first, ledgers only when missing", () => {
    const s = new Mem();
    s.setItem("sendit:history:v2", JSON.stringify([{ id: "h2", timestamp: 5, summary: "mine" }]));
    s.setItem("sendit_address_book", JSON.stringify([{ id: "a", address: "0xAA", label: "Mine" }]));
    s.setItem(`si-earn2:${VAULT}:${OWNER}`, '{"p":"9","s":"9"}');
    const added = mergeHandoff(s, { v: 1, at: 1, items: {
      "sendit:history:v2": JSON.stringify([{ id: "h1", timestamp: 1 }, { id: "h2", timestamp: 5, summary: "theirs" }, { id: "h3", timestamp: 9 }]),
      "sendit_address_book": JSON.stringify([{ id: "b", address: "0xaa", label: "Other" }, { id: "c", address: "0xbb", label: "Bob" }]),
      "sendit:schedules": JSON.stringify([{ id: "s1" }]),
      [`si-earn2:${VAULT}:${OWNER}`]: '{"p":"1","s":"1"}',
    } });
    expect(added).toEqual({ "sendit:history:v2": 2, "sendit_address_book": 1, "sendit:schedules": 1 });
    expect(JSON.parse(s.getItem("sendit:history:v2")!).map((x: { id: string }) => x.id)).toEqual(["h3", "h2", "h1"]);
    expect(JSON.parse(s.getItem("sendit:history:v2")!)[1].summary).toBe("mine");
    expect(JSON.parse(s.getItem("sendit_address_book")!).map((x: { label: string }) => x.label)).toEqual(["Mine", "Bob"]);
    expect(s.getItem(`si-earn2:${VAULT}:${OWNER}`)).toBe('{"p":"9","s":"9"}');
    expect(handoffSummary(added)).toBe("Brought over 2 history items, 1 scheduled send, 1 contact.");
  });
  it("API is wallet-session bound for upload, download and delete", () => {
    const r = readFileSync("src/app/api/handoff/route.ts", "utf8");
    expect(r.match(/sessionAddress\(req/g)?.length).toBe(3);
    expect(r).toMatch(/handoffSchema\.safeParse/);
    expect(readFileSync("drizzle/0008_si_handoff.sql", "utf8")).toMatch(/ENABLE ROW LEVEL SECURITY/);
  });
});

describe("v3.33 Earned from public RPC logs", () => {
  const T = "0x" + OWNER.slice(2).padStart(64, "0");
  const word = (n: bigint) => n.toString(16).padStart(64, "0");
  const log = (topic: string, slot: number, assets: bigint, shares: bigint, block: number) => {
    const topics = [topic, "0x" + "11".repeat(32), "0x" + "22".repeat(32), "0x" + "33".repeat(32)].slice(0, slot === 2 ? 3 : 4);
    topics[slot] = T;
    return { topics, data: "0x" + word(assets) + word(shares), blockNumber: "0x" + block.toString(16), logIndex: "0x0" };
  };
  // The user's real Steakhouse Prime USDC history (Base): 0.75 + 0.25 in, all out, 1.001142 back in.
  const real = [
    log(DEPOSIT_TOPIC, 2, 750000n, 749970751169953201n, 53343020),
    log(DEPOSIT_TOPIC, 2, 250000n, 249930839752687784n, 53424418),
    log(WITHDRAW_TOPIC, 3, 1001142n, 999901590922640985n, 55404807),
    log(DEPOSIT_TOPIC, 2, 1001142n, 999894189241850656n, 55423598),
  ];
  it("after a full withdrawal and re-deposit, Earned is the yield since the re-deposit", () => {
    const flows = flowsFromRpcLogs(real, OWNER)!;
    expect(flows).toHaveLength(4);
    const b = costBasis(flows);
    expect(b).toEqual({ principal: 1001142n, shares: 999894189241850656n });
    expect(earnedView(999894189241850656n, 1001261n, b)).toEqual({ kind: "ok", earned: 119n });
  });
  it("ignores other owners' logs and rejects malformed data", () => {
    const other = { ...real[0], topics: [DEPOSIT_TOPIC, "0x0", "0x" + "ab".repeat(32)] };
    expect(flowsFromRpcLogs([other], OWNER)).toEqual([]);
    expect(flowsFromRpcLogs([{ ...real[0], data: "0x12" }], OWNER)).toBeNull();
  });
  it("scans in chunks, falls back to the next RPC, and gives up with null", async () => {
    const calls: string[] = [];
    const fetchMock = async (url: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as { method: string; params: Array<{ fromBlock: string; topics: string[] }> };
      calls.push(`${url}:${b.method}`);
      if (url.includes("bad")) return { ok: false, json: async () => ({}) };
      if (b.method === "eth_blockNumber") return { ok: true, json: async () => ({ result: "0x" + (1000 + 249).toString(16) }) };
      const from = Number(b.params[0].fromBlock);
      const mine = real.filter((l) => l.topics[0] === b.params[0].topics[0] && Number(l.blockNumber) - 53342000 >= from - 1000 && Number(l.blockNumber) - 53342000 < from - 1000 + 100);
      return { ok: true, json: async () => ({ result: mine }) };
    };
    const r = await scanEarnFlows({ vault: VAULT, owner: OWNER, fromBlock: 1000, fetch: fetchMock, rpcs: [{ url: "https://bad", span: 100 }, { url: "https://good", span: 100 }], retryMs: 1 });
    expect(r?.head).toBe(1249);
    expect(calls.filter((c) => c.startsWith("https://good") && c.endsWith("eth_getLogs"))).toHaveLength(6); // 3 chunks × deposit+withdraw
    const none = await scanEarnFlows({ vault: VAULT, owner: OWNER, fromBlock: 1000, fetch: fetchMock, rpcs: [{ url: "https://bad", span: 100 }], retryMs: 1 });
    expect(none).toBeNull();
  });
  it("the history route reads RPC logs first and Blockscout only as a fallback", () => {
    const r = readFileSync("src/app/api/earn/history/route.ts", "utf8");
    expect(r.indexOf("scanEarnFlows(")).toBeGreaterThan(0);
    expect(r.indexOf("scanEarnFlows(")).toBeLessThan(r.indexOf("earnLogsUrl("));
  });
});
