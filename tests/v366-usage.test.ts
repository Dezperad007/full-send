import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));

import { successesFromHistory, usageDay, isClientMetric, isUsageMetric } from "@/features/app/lib/usage";
import {
  isUsageExcluded, memoryUsageStore, recordClientMetric, recordHistoryUsage, recordSigninUsage,
  recordTrackUsage, usageHash, usageReport, _setUsageStore,
} from "@/lib/server/usage";
import { memoryTrackStore, newTrack, processTracks } from "@/lib/server/tx-track";

const SECRET = "s".repeat(48);
const WALLET = "0xa1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const OTHER = "0x9f8e7d6c5b4a3928172635445566778899aabbcc";
const TEST_WALLET = "0xAF3Ef1251132c81decA221561B8E07C78Fe4A146";
const NOW = Date.parse("2026-12-02T20:00:00-05:00"); // Wednesday evening ET

vi.mock("@/config/private-config", () => ({
  privateConfig: { sessionSecret: "s".repeat(48), cronSecret: "c".repeat(32) },
}));

beforeEach(() => { _setUsageStore(memoryUsageStore()); });
afterEach(() => { _setUsageStore(null); });

describe("v3.66 usage day and parse", () => {
  it("buckets dates in America/New_York, including late-evening ET still on that calendar day", () => {
    expect(usageDay(Date.parse("2026-12-03T04:30:00.000Z"))).toBe("2026-12-02");
    expect(usageDay(Date.parse("2026-12-03T05:00:00.000Z"))).toBe("2026-12-03");
  });
  it("only treats pwa_install and app_open_standalone as client metrics", () => {
    expect(isClientMetric("pwa_install")).toBe(true);
    expect(isClientMetric("first_send")).toBe(false);
    expect(isUsageMetric("signins_daily_unique")).toBe(true);
  });
  it("extracts successful non-demo history legs and treats DONE bridges as bridges", () => {
    const recs = [
      { kind: "history", data: { demo: true, lines: [{ hash: "0xdemo", status: "success", kind: "send" }] } },
      { kind: "history", data: { lines: [
        { hash: "0xaaa", status: "success", kind: "send" },
        { hash: "0xbbb", status: "pending", kind: "send" },
        { hash: "0xccc", status: "success", kind: "bridge", bridgeStatus: "DONE" },
        { hash: "0xddd", status: "success", kind: "approve" },
      ] } },
    ];
    expect(successesFromHistory(recs)).toEqual([
      { kind: "send", txHash: "0xaaa" },
      { kind: "bridge", txHash: "0xccc" },
    ]);
  });
});

describe("v3.66 hashed counters", () => {
  it("excludes owner/test wallets by hash compare, including the named test wallet and 0xe5a1 prefix", () => {
    expect(isUsageExcluded(WALLET, SECRET)).toBe(false);
    expect(isUsageExcluded(TEST_WALLET, SECRET)).toBe(true);
    expect(isUsageExcluded("0xe5a1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", SECRET)).toBe(true);
    expect(isUsageExcluded("0x6593aaaaaaaaaaaaaaaaaaaaaaaaaaaaaac700", SECRET)).toBe(true);
    expect(usageHash(SECRET, WALLET)).toMatch(/^[0-9a-f]{64}$/);
    expect(usageHash(SECRET, WALLET)).toBe(usageHash(SECRET, WALLET.toUpperCase()));
  });
  it("counts a unique sign-in once per day, then again the next day", async () => {
    await recordSigninUsage(WALLET, NOW);
    await recordSigninUsage(WALLET, NOW + 1000);
    await recordSigninUsage(OTHER, NOW);
    const r = await usageReport(NOW);
    expect(r.totals.signins_daily_unique).toBe(2);
    await recordSigninUsage(WALLET, NOW + 24 * 3600_000);
    expect((await usageReport(NOW + 24 * 3600_000)).totals.signins_daily_unique).toBe(3);
  });
  it("skips excluded wallets for sign-ins and first sends", async () => {
    await recordSigninUsage(TEST_WALLET, NOW);
    await recordTrackUsage(TEST_WALLET, { outcome: "close", hash: "0x" + "ab".repeat(32) }, NOW);
    const r = await usageReport(NOW);
    expect(r.totals.signins_daily_unique).toBe(0);
    expect(r.totals.sends_success).toBe(0);
    expect(r.totals.first_send).toBe(0);
  });
  it("increments first_send once per wallet, sends_success per unique tx, and does not double-count the same hash from history", async () => {
    const hash = "0x" + "11".repeat(32);
    await recordTrackUsage(WALLET, { outcome: "close", hash }, NOW);
    await recordTrackUsage(WALLET, { outcome: "close", hash }, NOW);
    await recordHistoryUsage(WALLET, [{ kind: "history", id: "1", u: 1, data: { lines: [{ hash, status: "success", kind: "send" }] } }], NOW);
    await recordTrackUsage(WALLET, { outcome: "close", hash: "0x" + "22".repeat(32) }, NOW);
    const r = await usageReport(NOW);
    expect(r.totals.sends_success).toBe(2);
    expect(r.totals.first_send).toBe(1);
    expect(r.totals.bridges_landed).toBe(0);
  });
  it("counts a landed bridge as bridges_landed + first_send, not sends_success", async () => {
    await recordTrackUsage(WALLET, { outcome: "landed", hash: "0x" + "33".repeat(32) }, NOW);
    const r = await usageReport(NOW);
    expect(r.totals.bridges_landed).toBe(1);
    expect(r.totals.first_send).toBe(1);
    expect(r.totals.sends_success).toBe(0);
  });
  it("increments pwa_install and app_open_standalone from the server helper", async () => {
    await recordClientMetric("pwa_install", NOW);
    await recordClientMetric("app_open_standalone", NOW);
    expect((await recordClientMetric("first_send" as "pwa_install", NOW))).toBe(false);
    const r = await usageReport(NOW);
    expect(r.totals.pwa_install).toBe(1);
    expect(r.totals.app_open_standalone).toBe(1);
    expect(r.timezone).toBe("America/New_York");
    expect(r.last30.some((row) => row.day === "2026-12-02" && row.metric === "pwa_install" && row.count === 1)).toBe(true);
  });
  it("hooks processTracks close and landed without counting failures", async () => {
    const store = memoryTrackStore();
    const owner = WALLET;
    await store.upsert(newTrack(owner, { hash: "0x" + "aa".repeat(32), kind: "send", chainId: 8453, submittedAt: NOW - 1000 }, NOW));
    await store.upsert(newTrack(owner, { hash: "0x" + "bb".repeat(32), kind: "send", chainId: 8453, submittedAt: NOW - 1000 }, NOW));
    await store.upsert(newTrack(owner, { hash: "0x" + "cc".repeat(32), kind: "bridge", chainId: 1, toChainId: 8453, submittedAt: NOW - 1000, symbol: "ETH", toSymbol: "USDC" }, NOW));
    const evm = async (_c: number, h: string): Promise<"reverted" | "success"> => (h.startsWith("0xbbbb") ? "reverted" : "success");
    const lifi = async (t: { hash: string }) => t.hash.startsWith("0xcccc") ? { status: "DONE" as const, substatus: "COMPLETED", receivingChainId: 8453, receivingTx: "0xdd" } : null;
    await processTracks({
      store, now: NOW, evmStatus: evm, lifiStatus: lifi,
      prefsOf: async () => ({ bridgeLanded: true, failedStuck: true }),
      notify: async () => {},
    });
    const r = await usageReport(NOW);
    expect(r.totals.sends_success).toBe(1);
    expect(r.totals.bridges_landed).toBe(1);
    expect(r.totals.first_send).toBe(1);
  });
});

describe("v3.66 sources and privacy copy", () => {
  it("adds Analytics and UsageBeacon in the root layout without deferring Privy", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    const extras = readFileSync("src/features/app/components/deferred-extras.tsx", "utf8");
    expect(extras).toMatch(/from "@vercel\/analytics\/react"/);
    expect(extras).toMatch(/<Analytics \/>/);
    expect(extras).toMatch(/<UsageBeacon \/>/);
    expect(layout).toMatch(/<DeferredExtras \/>/);
    expect(layout).toMatch(/auth.privy.io/);
    expect(layout).not.toMatch(/defer.*[Pp]rivy|next\/dynamic/);
  });
  it("keeps /_vercel/insights same-origin under script-src 'self'", () => {
    const cfg = readFileSync("next.config.ts", "utf8");
    expect(cfg).toMatch(/script-src 'self'/);
    expect(cfg).toMatch(/connect-src 'self' https:/);
  });
  it("mentions anonymous visit analytics and anonymous counts on the privacy page", () => {
    const page = readFileSync("src/app/privacy/page.tsx", "utf8");
    expect(page).toMatch(/Anonymous visit analytics/i);
    expect(page).toMatch(/Anonymous usage counts/i);
    expect(page).not.toMatch(/We don’t use advertising trackers or third‑party analytics/);
  });
  it("forces RLS on the usage tables and never stores addresses", () => {
    const sql = readFileSync("drizzle/0018_si_usage.sql", "utf8");
    expect(sql).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/si_usage_daily/);
    expect(sql).toMatch(/si_usage_seen/);
    expect(sql).toMatch(/si_usage_totals/);
    expect(sql).toMatch(/si_usage_last_30/);
    expect(sql.toLowerCase()).not.toMatch(/wallet address|ip address/);
  });
});
