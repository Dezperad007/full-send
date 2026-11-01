import { afterEach, describe, expect, it, vi } from "vitest";
import { _resetRateLimits, rateLimitedMemory as rateLimited, sameOrigin } from "@/lib/server/guard";
import { LIFI_DIAMOND } from "@/features/app/lib/quote-guard";

const ME = "0x1111111111111111111111111111111111111111";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const req = (body: unknown, h: Record<string, string> = {}) =>
  new Request("https://app.test/api/swap/quote", { method: "POST", headers: { host: "app.test", "content-type": "application/json", "x-real-ip": Math.random().toString(), ...h }, body: JSON.stringify(body) });
const body = { fromChainId: 8453, toChainId: 8453, fromToken: USDC, toToken: "0x0000000000000000000000000000000000000000", fromAmount: "1000000", fromAddress: ME };
const lifi = (over: Record<string, unknown> = {}) => ({
  tool: "x", action: { toToken: { symbol: "ETH", decimals: 18 } },
  estimate: { approvalAddress: LIFI_DIAMOND[8453], toAmount: "1", toAmountMin: "1", gasCosts: [], feeCosts: [] },
  transactionRequest: { to: LIFI_DIAMOND[8453], data: "0xdeadbeef" + ME.slice(2).padStart(64, "0"), value: "0", chainId: 8453 },
  ...over,
});

afterEach(() => { vi.unstubAllGlobals(); _resetRateLimits(); });

describe("guards", () => {
  it("rate limits per key", () => {
    for (let i = 0; i < 3; i++) expect(rateLimited("k", 3, 60_000, 1000)).toBe(false);
    expect(rateLimited("k", 3, 60_000, 1000)).toBe(true);
    expect(rateLimited("k", 3, 60_000, 70_000)).toBe(false);
  });
  it("rejects cross-site browser requests", () => {
    expect(sameOrigin(new Request("https://a.test/", { headers: { host: "a.test", origin: "https://evil.test" } }))).toBe(false);
    expect(sameOrigin(new Request("https://a.test/", { headers: { host: "a.test", origin: "https://a.test" } }))).toBe(true);
    expect(sameOrigin(new Request("https://a.test/", { headers: { "sec-fetch-site": "cross-site" } }))).toBe(false);
  });
});

describe("quote route", async () => {
  const { POST } = await import("@/app/api/swap/quote/route");
  it("maps a valid LI.FI quote with expiry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(lifi()))));
    const r = await POST(req(body));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.tx.to).toBe(LIFI_DIAMOND[8453]);
    expect(j.expiresAt).toBeGreaterThan(Date.now());
  });
  it("blocks a quote pointing at an unknown contract", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(lifi({ transactionRequest: { to: "0x000000000000000000000000000000000000dEaD", data: "0xdeadbeef", value: "0" } })))));
    expect((await POST(req(body))).status).toBe(422);
  });
  it("validates input and slippage bounds", async () => {
    expect((await POST(req({ ...body, slippage: 0.5 }))).status).toBe(400);
    expect((await POST(req({ ...body, fromAmount: "0" }))).status).toBe(400);
    expect((await POST(req(body, { origin: "https://evil.test" }))).status).toBe(403);
  });
  it("rate limits", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(lifi()))));
    let last = 200;
    for (let i = 0; i < 62; i++) last = (await POST(req(body, { "x-real-ip": "9.9.9.9" }))).status;
    expect(last).toBe(429);
  });
});
