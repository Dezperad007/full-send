import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));

import { PUSH_COPY, safeTokenSymbol, txPushTag, withTxTag } from "@/features/app/lib/push-messages";
import {
  EVM_STUCK_MS, evaluateTrack, incomingUsd, parseBigThreshold, partitionIncoming, stuckAfterMs,
  type TxTrack,
} from "@/features/app/lib/tx-track";
import { memoryTrackStore, newTrack, processTracks } from "@/lib/server/tx-track";
import type { ActivityItem } from "@/features/app/lib/activity";

const base = (p: Partial<TxTrack> = {}): TxTrack => ({
  owner: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  hash: "0x" + "ab".repeat(32),
  kind: "send", chainId: 8453, toChainId: null, symbol: "USDC", toSymbol: null, bridge: null, etaMs: null,
  submittedAt: 1_000_000, status: "pending", stuckAt: null, notifiedAt: null, updatedAt: 1_000_000, ...p,
});

const act = (p: Partial<ActivityItem> = {}): ActivityItem => ({
  chainId: 8453, hash: "0x1", block: 1, ts: 2_000, dir: "in", token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  symbol: "USDC", decimals: 6, amount: "5000000", counterparty: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", source: "rpc", ...p,
});

describe("v3.65 track evaluation", () => {
  it("classifies a confirmed EVM send so an optional confirmation alert can fire", () => {
    const ev = evaluateTrack(base(), 1_000_100, "success", null);
    expect(ev.action).toBe("notify");
    if (ev.action === "notify") expect(ev.outcome).toBe("confirmed");
  });
  it("notifies once when an EVM send reverts, with a per-tx tag and no amounts/addresses", () => {
    const ev = evaluateTrack(base(), 1_000_100, "reverted", null);
    expect(ev.action).toBe("notify");
    if (ev.action !== "notify") return;
    expect(ev.outcome).toBe("failed");
    expect(ev.message.title).toBe("Full Send · send didn't go through");
    expect(ev.message.tag).toBe(txPushTag(base().hash));
    expect(ev.message.url).toBe("/?tab=history");
    expect(JSON.stringify(ev.message)).not.toMatch(/0x[0-9a-f]{6}|\$\d|5 USDC/i);
  });
  it("marks a send stuck after 10 minutes, then stays quiet until it resolves", () => {
    const ev = evaluateTrack(base(), 1_000_000 + EVM_STUCK_MS, "pending", null);
    expect(ev.action === "notify" && ev.outcome === "stuck" && ev.markStuck).toBe(true);
    const again = evaluateTrack({ ...base(), stuckAt: 1_000_000 + EVM_STUCK_MS }, 1_000_000 + EVM_STUCK_MS + 60_000, "pending", null);
    expect(again).toEqual({ action: "none" });
  });
  it("notifies 'bridge landed' with destination chain and token only when LI.FI is DONE on that chain", () => {
    const t = base({ kind: "bridge", toChainId: 8453, toSymbol: "USDC" });
    const ev = evaluateTrack(t, 1_001_000, "success", { status: "DONE", substatus: "COMPLETED", receivingChainId: 8453, receivingTx: "0x" + "cd".repeat(32) });
    expect(ev.action).toBe("notify");
    if (ev.action !== "notify") return;
    expect(ev.outcome).toBe("landed");
    expect(ev.message.title).toBe("Full Send · bridge landed");
    expect(ev.message.body).toMatch(/USDC/);
    expect(ev.message.body).toMatch(/Base/);
    expect(ev.message.body).not.toMatch(/0x/);
  });
  it("folds FAILED and REFUNDED bridges into the failed/stuck category", () => {
    const t = base({ kind: "bridge", toChainId: 1, toSymbol: "ETH" });
    const fail = evaluateTrack(t, 1_001_000, "success", { status: "FAILED" });
    const refund = evaluateTrack(t, 1_001_000, "success", { status: "DONE", substatus: "REFUNDED", receivingChainId: 8453 });
    expect(fail.action === "notify" && fail.outcome === "failed").toBe(true);
    expect(refund.action === "notify" && refund.outcome === "refunded").toBe(true);
    if (refund.action === "notify") expect(refund.message.title).toMatch(/refunded/i);
  });
  it("uses 2× the route estimate (floored at 10 min) for bridge stuck", () => {
    expect(stuckAfterMs({ kind: "bridge", toChainId: 1, etaMs: 4 * 60_000 })).toBe(EVM_STUCK_MS);
    expect(stuckAfterMs({ kind: "bridge", toChainId: 1, etaMs: 20 * 60_000 })).toBe(40 * 60_000);
    const t = base({ kind: "bridge", toChainId: 1, etaMs: 20 * 60_000 });
    expect(evaluateTrack(t, t.submittedAt + 39 * 60_000, "success", { status: "PENDING" }).action).toBe("none");
    const ev = evaluateTrack(t, t.submittedAt + 40 * 60_000, "success", { status: "PENDING" });
    expect(ev.action === "notify" && ev.outcome === "stuck").toBe(true);
  });
  it("expires silent after 36h", () => {
    expect(evaluateTrack(base(), 1_000_000 + 36 * 3600_000, "pending", null)).toEqual({ action: "expire" });
  });
  it("rejects addresses posing as symbols", () => {
    expect(safeTokenSymbol("USDC")).toBe("USDC");
    expect(safeTokenSymbol("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913")).toBeNull();
    expect(safeTokenSymbol("hello world")).toBeNull();
  });
});

describe("v3.65 big incoming", () => {
  const prices = { eth: 3000, btc: 100_000 };
  it("prices stables at $1 and ETH/BTC via the market prices", () => {
    expect(incomingUsd(act({ amount: "5000000", decimals: 6, symbol: "USDC" }), prices)).toBe(5);
    expect(incomingUsd(act({ amount: "500000000000000000", decimals: 18, symbol: "WETH" }), prices)).toBe(1500);
    expect(incomingUsd(act({ amount: "1000000", decimals: 8, symbol: "cbBTC" }), prices)).toBe(1000);
    expect(incomingUsd(act({ symbol: "AERO" }), prices)).toBeNull();
    expect(parseBigThreshold("")).toBeNull();
    expect(parseBigThreshold("500")).toBe(500);
  });
  it("routes above-threshold items to the distinct big notification and leaves the rest regular", () => {
    const items = [
      act({ hash: "0xsmall", amount: "20000000", ts: 3000 }), // $20
      act({ hash: "0xbig", amount: "800000000", ts: 4000 }), // $800
    ];
    const { regular, big } = partitionIncoming(items, 1000, 1, 500, prices);
    expect(big.map((i) => i.hash)).toEqual(["0xbig"]);
    expect(regular.map((i) => i.hash)).toEqual(["0xsmall"]);
    expect(partitionIncoming(items, 1000, 1, null, prices).big).toEqual([]);
    expect(PUSH_COPY.big(2).title).toBe("Full Send · big payment");
    expect(PUSH_COPY.big(2).body).not.toMatch(/\$|0x|USDC/);
  });
});

describe("v3.65 processTracks + prefs", () => {
  it("honours category prefs, one notify per tx, and closes confirmed sends unless confirmation alerts are on", async () => {
    const store = memoryTrackStore();
    const now = Date.now();
    await store.upsert(newTrack("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", { hash: "0x" + "11".repeat(32), kind: "send", chainId: 8453, submittedAt: now - 20 * 60_000 }, now));
    await store.upsert(newTrack("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", { hash: "0x" + "22".repeat(32), kind: "send", chainId: 8453, submittedAt: now - 1_000 }, now));
    await store.upsert(newTrack("0xcccccccccccccccccccccccccccccccccccccccc", { hash: "0x" + "33".repeat(32), kind: "bridge", chainId: 1, toChainId: 8453, toSymbol: "USDC", submittedAt: now - 1_000 }, now));
    const notes: string[] = [];
    const r = await processTracks({
      store, now,
      evmStatus: async (_c, h) => h.includes("22") ? "success" : h.includes("11") ? "pending" : "success",
      lifiStatus: async () => ({ status: "DONE", substatus: "COMPLETED", receivingChainId: 8453, receivingTx: "0x" + "dd".repeat(32) }),
      prefsOf: async (o) => ({
        bridgeLanded: !o.startsWith("0xcc"), // c has landing off
        failedStuck: true,
        txConfirmed: false,
      }),
      notify: async (o, m) => { notes.push(`${o.slice(0, 4)}:${m.kind}`); },
    });
    expect(r.closed).toBe(1); // b confirmed, confirmation alerts off
    expect(r.stuck).toBe(1);  // a pending 20m
    expect(r.landed).toBe(1); // c landed but pref off so not notified
    expect(r.notified).toBe(1);
    expect(notes).toEqual(["0xaa:stuck"]);
    expect(withTxTag(PUSH_COPY.stuck("send"), "0x" + "11".repeat(32)).tag.startsWith("fs-tx-")).toBe(true);
  });
});

describe("v3.65 wiring", () => {
  it("service worker never silently drops a push, and never signs", () => {
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).toMatch(/visibilityState === "visible"/);
    expect(sw).toMatch(/postMessage/);
    expect(sw).toContain("fullsend-v2-10");
    expect(sw).not.toMatch(/if \(list\.some\(\(c\) => c\.focused \|\| c\.visibilityState === "visible"\)\) return;/);
    expect(sw).not.toMatch(/sendTransaction|signMessage/);
  });
  it("copy stays themed and generic", () => {
    for (const m of [PUSH_COPY.landed("Base", "USDC"), PUSH_COPY.failed("send", "failed"), PUSH_COPY.stuck("swap"), PUSH_COPY.big(1)]) {
      expect(m.title.startsWith("Full Send · ")).toBe(true);
      expect(JSON.stringify(m)).not.toMatch(/0x[0-9a-f]{6}/);
    }
  });
});
