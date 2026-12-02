import { describe, expect, it } from "vitest";
import { DEPOSIT_TOPIC, EARN_LOG_RPCS, WITHDRAW_TOPIC, scanVaultEvents, vaultEventsFromRpcLogs } from "@/features/app/lib/earn";
import { durableEarnHistory, memoryEarnStore } from "@/lib/server/earn-store";

const V = "0xca81f84bcb764b41f97e336061c36fd7e1d91f70";
const A = "0x00000000000000000000000000000000000000a1", B = "0x00000000000000000000000000000000000000b2";
const t = (a: string) => "0x" + a.slice(2).padStart(64, "0");
const w = (n: bigint) => n.toString(16).padStart(64, "0");
const dep = (owner: string, block: number, assets: bigint) => ({ topics: [DEPOSIT_TOPIC, t(A), t(owner)], data: "0x" + w(assets) + w(assets * 10n), blockNumber: "0x" + block.toString(16), logIndex: "0x1" });
const wd = (owner: string, block: number, assets: bigint) => ({ topics: [WITHDRAW_TOPIC, t(A), t(A), t(owner)], data: "0x" + w(assets) + w(assets * 10n), blockNumber: "0x" + block.toString(16), logIndex: "0x2" });

/** Fake RPC: head = `head`; logs returned for whichever range contains them. */
function rpc(head: number, logs: ReturnType<typeof dep>[], fail = () => false) {
  return async (_u: string, i: { body: string }) => {
    const j = JSON.parse(i.body) as { method: string; params: Array<{ fromBlock: string; toBlock: string }> };
    if (j.method === "eth_blockNumber") return { ok: true, json: async () => ({ result: "0x" + head.toString(16) }) };
    if (fail()) return { ok: false, json: async () => ({}) };
    const a = Number(j.params[0].fromBlock), b = Number(j.params[0].toBlock);
    return { ok: true, json: async () => ({ result: logs.filter((l) => Number(l.blockNumber) >= a && Number(l.blockNumber) <= b) }) };
  };
}
const R = [{ url: "x", span: 100 }];

describe("v3.63 durable Earn history", () => {
  it("drops the dead drpc RPC (free tier is 100 blocks)", () => {
    expect(EARN_LOG_RPCS.map((r) => r.url).join()).not.toContain("drpc");
  });
  it("parses every owner's events from vault logs", () => {
    const ev = vaultEventsFromRpcLogs([dep(A, 5, 100n), wd(B, 6, 40n)]);
    expect(ev?.map((e) => [e.kind, e.owner, e.assets])).toEqual([["deposit", A, 100n], ["withdraw", B, 40n]]);
    expect(vaultEventsFromRpcLogs([{ ...dep(A, 5, 1n), data: "0x12" }])).toBeNull();
  });
  it("scans in order and reports how far it got", async () => {
    const s = await scanVaultEvents({ vault: V, fromBlock: 0, fetch: rpc(999, [dep(A, 150, 7n), dep(B, 950, 9n)]), rpcs: R, parallel: 3 });
    expect(s?.scannedTo).toBe(999);
    expect(s?.events.length).toBe(2);
  });
  it("keeps finished batches when a later batch fails", async () => {
    let n = 0;
    const s = await scanVaultEvents({ vault: V, fromBlock: 0, fetch: rpc(999, [dep(A, 150, 7n)], () => ++n > 2), rpcs: R, parallel: 2, budgetMs: 3000 });
    expect(s?.scannedTo).toBe(199);
    expect(s?.events.length).toBe(1);
  });
  it("resumes from the cursor, answers per owner, and only rescans new blocks", async () => {
    const store = memoryEarnStore();
    const logs = [dep(A, 150, 7n), dep(B, 400, 9n), wd(A, 420, 3n)];
    const seen: number[] = [];
    const scan = (head: number) => (from: number) => { seen.push(from); return scanVaultEvents({ vault: V, fromBlock: from, fetch: rpc(head, logs), rpcs: R, parallel: 4 }); };
    const one = await durableEarnHistory({ store, vault: V, owner: A, startBlock: 100, now: 1, scan: scan(300) });
    expect(one.ok && one.flows.length).toBe(1);
    const two = await durableEarnHistory({ store, vault: V, owner: A.toUpperCase().replace("0X", "0x"), startBlock: 100, now: 2, scan: scan(500) });
    expect(seen).toEqual([100, 301]);
    expect(two.ok && two.flows.map((f) => f.kind)).toEqual(["deposit", "withdraw"]);
    const b = await durableEarnHistory({ store, vault: V, owner: B, startBlock: 100, now: 3, scan: scan(500) });
    expect(b.ok && b.flows[0].assets).toBe(9n);
  });
  it("says backfilling while far behind the head, and unavailable when the RPC is down", async () => {
    const store = memoryEarnStore();
    const far = await durableEarnHistory({ store, vault: V, owner: A, startBlock: 0, now: 1, scan: async () => ({ events: [], scannedTo: 1000, head: 500_000 }) });
    expect(far).toMatchObject({ ok: false, reason: "backfilling", head: 1000 });
    const down = await durableEarnHistory({ store, vault: V, owner: A, startBlock: 0, now: 1, scan: async () => null });
    expect(down).toMatchObject({ ok: false, reason: "unavailable" });
  });
});
