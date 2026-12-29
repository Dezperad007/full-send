import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scanEarnFlows } from "@/features/app/lib/earn";
import { sessionMessage } from "@/lib/server/session";

const src = (p: string) => readFileSync(p, "utf8");

describe("v3.34 audit fixes", () => {
  it("Earn log scan survives a dropped request (retries the same RPC)", async () => {
    let n = 0;
    const f = async (_u: string, init: { body: string }) => {
      const m = (JSON.parse(init.body) as { method: string }).method;
      if (m === "eth_getLogs" && n++ === 0) return { ok: false, json: async () => ({}) }; // first getLogs fails once
      return { ok: true, json: async () => ({ result: m === "eth_blockNumber" ? "0x64" : [] }) };
    };
    const r = await scanEarnFlows({ vault: "0xca81f84bcb764b41f97e336061c36fd7e1d91f70", owner: "0x659393e9bfc4c1bf723573604dae1a744073c700", fromBlock: 1, fetch: f, rpcs: [{ url: "https://one", span: 1000 }], retryMs: 1 });
    expect(r).toEqual({ flows: [], head: 100 });
  });
  it("the wallet sign-in text matches on client and server and names the sync use", () => {
    const m = sessionMessage({ domain: "full-send.tech", address: "0x1", chainId: 8453, nonce: "n" });
    expect(m).toMatch(/sync your history, scheduled sends, and contacts across your devices/);
    expect(m).toMatch(/not a transaction/);
    expect(m).toMatch(/Automatic sends and Fast DCA still need a separate approval/);
    expect(src("src/features/app/lib/schedule-api.ts")).toContain("sessionMessage");
    expect(src("src/features/app/lib/session-message.ts")).toContain("This proves you own this wallet. It is not a transaction and costs no gas.");
  });
  it("every state-changing API route is guarded or authenticated", () => {
    const routes: Record<string, RegExp> = {
      "src/app/api/handoff/route.ts": /sessionAddress/,
      "src/app/api/schedules/route.ts": /sessionAddress/,
      "src/app/api/cron/schedules/route.ts": /cronAuthorized/,
      "src/app/api/farcaster/webhook/route.ts": /isActiveAppKey/,
      "src/app/api/paymaster/route.ts": /rateLimited/,
      "src/app/api/swap/quote/route.ts": /guard\(/,
      "src/app/api/ai/command/route.ts": /guard\(/,
    };
    for (const [f, re] of Object.entries(routes)) expect(src(f), f).toMatch(re);
  });
  it("audit report exists and ranks findings", () => {
    const d = src("docs/audit-v334.md");
    for (const s of ["Critical", "High", "Medium", "Low"]) expect(d).toContain(s);
  });
});

describe("v3.34 crypto swap price-impact hold", () => {
  it("crypto swaps over 5% impact need an explicit OK, like stock swaps", async () => {
    const { CRYPTO_IMPACT_WARN, priceImpact } = await import("@/features/app/lib/stocks");
    expect(CRYPTO_IMPACT_WARN).toBe(0.05);
    expect(priceImpact(100, 94) > CRYPTO_IMPACT_WARN).toBe(true);
    expect(priceImpact(100, 99) > CRYPTO_IMPACT_WARN).toBe(false);
    const f = readFileSync("src/features/app/components/swap-flow.tsx", "utf8");
    expect(f).toMatch(/stockMode \? STOCK_IMPACT_WARN : CRYPTO_IMPACT_WARN/);
  });
});
