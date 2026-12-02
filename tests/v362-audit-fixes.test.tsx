import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { scanEarnFlows } from "@/features/app/lib/earn";
import NotFound from "@/app/not-found";

const OWNER = "0x0000000000000000000000000000000000000001";
const VAULT = "0x0000000000000000000000000000000000000002";

describe("v3.62 audit fixes", () => {
  it("scanEarnFlows gives up within its time budget instead of running into the function limit", async () => {
    // A fetch that never answers until its abort signal fires (what a hung public RPC looks like).
    const hang = (_u: string, init?: RequestInit) => new Promise<Response>((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    const t0 = Date.now();
    const r = await scanEarnFlows({ vault: VAULT, owner: OWNER, fromBlock: 1, fetch: hang as never, rpcs: [{ url: "https://a.invalid", span: 1000 }, { url: "https://b.invalid", span: 1000 }], timeoutMs: 5000, retryMs: 10, budgetMs: 400 });
    expect(r).toBeNull();
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("scanEarnFlows still works when the RPC answers", async () => {
    const ok = async (_u: string, init?: RequestInit) => {
      const m = JSON.parse(String(init?.body)).method;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: m === "eth_blockNumber" ? "0x10" : [] }), { status: 200 });
    };
    const r = await scanEarnFlows({ vault: VAULT, owner: OWNER, fromBlock: 1, fetch: ok as never, rpcs: [{ url: "https://a.invalid", span: 1000 }] });
    expect(r).toEqual({ flows: [], head: 16 });
  });

  it("the 404 page is on-brand (dark theme classes, a way home) and says nothing was sent", () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html).toContain("404");
    expect(html).toContain('href="/"');
    expect(html).toContain("Nothing was sent");
    expect(readFileSync("src/app/not-found.tsx", "utf8")).not.toMatch(/dialog|privy/i);
  });
});
