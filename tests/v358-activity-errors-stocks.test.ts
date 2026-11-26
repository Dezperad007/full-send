import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { explainTxError } from "@/features/app/lib/tx-errors";
import { errFix, errMsg } from "@/features/app/lib/format";
import { CSV_HEADER, historyToCsv } from "@/features/app/lib/history-export";
import { STOCKS, nextStockHealth, stockKey, visibleStocks } from "@/features/app/lib/stocks";
import type { HistoryEntry } from "@/features/app/lib/types";

describe("v3.58 plain-English tx errors", () => {
  const cases: [unknown, string][] = [
    [{ shortMessage: "User rejected the request." }, "rejected"],
    [{ code: 4001, message: "x" }, "rejected"],
    [new Error("insufficient funds for gas * price + value"), "gas"],
    ["execution reverted: Return amount is not enough", "slippage"],
    ["ERC20: transfer amount exceeds allowance", "allowance"],
    ["ERC20: transfer amount exceeds balance", "balance"],
    ["Transaction too old", "expired"],
    ["nonce too low", "nonce"],
    ["The current chain of the wallet (id: 1) does not match the target chain", "chain"],
    ["No available quotes for the requested transfer", "no-route"],
    ["execution reverted", "reverted"],
    ["Failed to fetch", "network"],
  ];
  it.each(cases)("%s → %s", (e, kind) => expect(explainTxError(e).kind).toBe(kind));
  it("every explanation has a fix; unknown keeps its own text", () => {
    for (const [e] of cases) expect(explainTxError(e).fix.length).toBeGreaterThan(10);
    expect(errMsg(new Error("weird thing"))).toBe("weird thing");
    expect(errFix(new Error("weird thing"))).toBeNull();
  });
  it("flows and receipts use it", () => {
    expect(readFileSync("src/features/app/hooks/use-run-batch.ts", "utf8")).toMatch(/errorHint: u\.error \? explainTxError/);
    expect(readFileSync("src/features/app/components/flow.tsx", "utf8")).toMatch(/What to do:/);
    expect(readFileSync("src/features/app/components/earn-panel.tsx", "utf8")).toMatch(/explainLine\(e\)/);
    expect(readFileSync("src/features/app/lib/receipts.ts", "utf8")).toMatch(/errorHint/);
  });
});

describe("v3.58 activity CSV", () => {
  const h: HistoryEntry[] = [
    { id: "a", timestamp: Date.UTC(2026, 10, 1), mode: "swap", account: "0x1111111111111111111111111111111111111111", totalUsd: 10, summary: "", batched: true,
      lines: [{ id: "l1", label: "10 USDC → ETH", chain: "base", status: "success", valueUsd: 10, kind: "swap", hash: "0xabc", trade: { inSymbol: "USDC", inAmount: "10", outSymbol: "ETH", outAmount: "0.003", feeUsd: 0.05 } }] },
    { id: "b", timestamp: Date.UTC(2026, 10, 2), mode: "earn", account: "0x1111111111111111111111111111111111111111", totalUsd: 5, summary: "", batched: false,
      lines: [{ id: "l2", label: "Earn deposit 5 USDC · Aave", chain: "base", status: "success", valueUsd: 5, kind: "deposit", trade: { inSymbol: "USDC", inAmount: "5" } }] },
    { id: "c", timestamp: Date.UTC(2026, 10, 3), mode: "send", account: "0x1111111111111111111111111111111111111111", totalUsd: 0, summary: "", batched: false,
      lines: [{ id: "l3", label: "1 USDC → bob", chain: "base", status: "error", valueUsd: 1, error: "User rejected the request" }] },
  ];
  const csv = historyToCsv(h).trim().split("\r\n");
  it("has type, tokens, fee, cost basis, fix and a not-tax-advice note", () => {
    expect(csv[0]).toBe(CSV_HEADER.join(","));
    const col = (row: string[], name: string) => row[CSV_HEADER.indexOf(name)];
    const swap = csv[1].split(","), dep = csv[2].split(","), err = csv[3].split(",");
    expect(col(swap, "type")).toBe("swap");
    expect(col(swap, "token_out")).toBe("ETH");
    expect(col(swap, "fee_usd")).toBe("0.05");
    expect(col(swap, "cost_basis_usd")).toBe("10.05");
    expect(col(dep, "type")).toBe("earn_deposit");
    expect(col(err, "type")).toBe("send");
    expect(csv[3]).toMatch(/Tap review again/);
    expect(csv.at(-1)).toMatch(/Not tax advice/);
  });
});

describe("v3.58 nightly stock check", () => {
  it("hides after 2 failed nights, unhides on pass", () => {
    let s = nextStockHealth(null, false);
    expect(s).toEqual({ fails: 1, hidden: false });
    s = nextStockHealth(s, false);
    expect(s.hidden).toBe(true);
    expect(nextStockHealth(s, true)).toEqual({ fails: 0, hidden: false });
  });
  it("visibleStocks drops hidden deployments", () => {
    const d = STOCKS[0]!.deployments[0]!;
    const v = visibleStocks([stockKey(d)]);
    expect(v.some((s) => s.symbol === STOCKS[0]!.symbol && s.deployments.some((x) => stockKey(x) === stockKey(d)))).toBe(false);
    expect(visibleStocks([])).toBe(STOCKS);
  });
  it("cron is protected and scheduled once a day", () => {
    expect(readFileSync("src/app/api/cron/stocks/route.ts", "utf8")).toMatch(/cronAuthorized\(req, privateConfig\.cronSecret\)/);
    const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(v.crons.find((c) => c.path === "/api/cron/stocks")?.schedule).toMatch(/^\d+ \d+ \* \* \*$/);
  });
  it("Zora handle search is wired", () => {
    expect(readFileSync("src/app/api/tokens/search/route.ts", "utf8")).toMatch(/api-sdk\.zora\.engineering\/profile\?identifier=/);
  });
});
