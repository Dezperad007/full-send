import { describe, expect, it } from "vitest";
import { chainStatuses, csvCell, historyToCsv } from "@/features/app/lib/history-export";
import type { HistoryEntry } from "@/features/app/lib/types";
const h: HistoryEntry = { id: "h1", timestamp: Date.UTC(2026, 0, 2), mode: "send", account: "0x1111111111111111111111111111111111111111", totalUsd: 3, summary: "x", batched: true, lines: [
  { id: "1", label: "1 USDC → mom", chain: "base", status: "success", valueUsd: 1, hash: "0xab" },
  { id: "2", label: "=HYPERLINK(\"evil\")", chain: "base", status: "error", valueUsd: 1, error: "reverted, out of gas" },
  { id: "3", label: "bridge", chain: "arbitrum", status: "success", valueUsd: 1, bridge: { fromChainId: 42161, toChainId: 8453, bridge: "across" } as never, bridgeStatus: "PENDING" },
] };
describe("history timeline + CSV", () => {
  it("per-chain status", () => expect(chainStatuses(h).map((c) => [c.chain, c.state])).toEqual([["base", "partial"], ["arbitrum", "pending"]]));
  it("csv escapes + blocks formula injection", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    const csv = historyToCsv([h]).trim().split("\r\n");
    expect(csv).toHaveLength(5);
    expect(csv[0]).toMatch(/^timestamp_utc,batch_id/);
    expect(csv[2]).toContain(`"'=HYPERLINK(""evil"")"`);
    expect(csv[2]).toContain('"reverted, out of gas"');
  });
});
