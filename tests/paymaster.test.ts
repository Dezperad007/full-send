import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.PAYMASTER_URL = "https://paymaster.example/rpc?apikey=SECRET";
  process.env.PAYMASTER_PROVIDER = "pimlico";
  process.env.PAYMASTER_CHAIN_IDS = "8453";
});
vi.mock("server-only", () => ({}));

import { buildUpstream } from "@/lib/server/paymaster";
import { gasLabel, resolvePaymasterUrl, GAS_TOKENS } from "@/features/app/lib/gas";
import { isPaymasterError } from "@/features/app/lib/executor";
import { _resetRateLimits } from "@/lib/server/guard";

const EP7 = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const op = { sender: "0x1111111111111111111111111111111111111111", callData: "0x" };
const call = (method = "pm_getPaymasterStubData", chain = "0x2105", ep = EP7, ctx: unknown = { token: "0xdead" }) => ({ jsonrpc: "2.0" as const, id: 1, method, params: [op, ep, chain, ctx] as [Record<string, unknown>, string, string, unknown] });

afterEach(() => { _resetRateLimits(); vi.unstubAllGlobals(); });

describe("paymaster policy", () => {
  it("pins the ERC-20 gas token (client context ignored)", () => {
    const r = buildUpstream(call(), "pimlico", [8453]);
    expect(r).toMatchObject({ ok: true });
    expect((r as { body: { params: unknown[] } }).body.params[3]).toEqual({ token: GAS_TOKENS[8453] });
    expect((buildUpstream(call(), "cdp", [8453]) as { body: { params: unknown[] } }).body.params[3]).toEqual({});
  });
  it("rejects other methods, chains and entrypoints", () => {
    expect(buildUpstream(call("eth_sendUserOperation"), "pimlico", [8453]).ok).toBe(false);
    expect(buildUpstream(call(undefined, "0x1"), "pimlico", [8453]).ok).toBe(false);
    expect(buildUpstream(call(undefined, undefined, "0x2222222222222222222222222222222222222222"), "pimlico", [8453]).ok).toBe(false);
  });
});

describe("paymaster route", async () => {
  const { POST } = await import("@/app/api/paymaster/route");
  const req = (b: unknown) => new Request("https://app.test/api/paymaster", { method: "POST", headers: { "x-real-ip": Math.random().toString() }, body: typeof b === "string" ? b : JSON.stringify(b) });
  it("forwards a pinned request and never leaks the upstream URL", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { paymaster: "0xpm" } })));
    vi.stubGlobal("fetch", f);
    const r = await POST(req(call()));
    expect(r.status).toBe(200);
    const sent = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.params[3]).toEqual({ token: GAS_TOKENS[8453] });
    expect(await r.text()).not.toContain("SECRET");
  });
  it("errors cleanly on bad JSON, disallowed methods, upstream failure", async () => {
    expect((await POST(req("{"))).status).toBe(400);
    expect((await (await POST(req(call("eth_sendRawTransaction")))).json()).error.code).toBe(-32601);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await POST(req(call()))).status).toBe(502);
  });
});

describe("gas display & fallback", () => {
  it("labels fees by mode", () => {
    expect(gasLabel(10n ** 13n, "ETH", 3000, "native")).toBe("Network fee: ≈ 0.0000100 ETH (0.03)".replace("(0.03)", "($0.03)"));
    expect(gasLabel(10n ** 13n, "ETH", 3000, "erc20")).toContain("in USDC");
    expect(gasLabel(undefined, "ETH", 3000, "sponsored")).toContain("sponsored");
    expect(gasLabel(undefined, "ETH", undefined, "native")).toContain("unavailable");
  });
  it("uses the server proxy, not a public key-bearing URL", () => {
    expect(resolvePaymasterUrl("erc20", "", "https://app.test")).toBe("https://app.test/api/paymaster");
    expect(resolvePaymasterUrl("", "https://legacy", "https://app.test")).toBe("https://legacy");
  });
  it("detects paymaster failures for graceful fallback", () => {
    expect(isPaymasterError(new Error("pm_getPaymasterData failed"))).toBe(true);
    expect(isPaymasterError(new Error("AA33 reverted"))).toBe(true);
    expect(isPaymasterError(new Error("User rejected"))).toBe(false);
  });
});
