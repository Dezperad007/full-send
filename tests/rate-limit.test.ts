import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { upstashIncr } from "@/lib/server/guard";

describe("upstash rate limiter", () => {
  it("sends INCR + PEXPIRE NX on a fixed-window key with bearer auth", async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => new Response(JSON.stringify([{ result: 4 }, { result: 1 }]), { status: 200, headers: { "x-init": String(init.body) } }));
    const n = await upstashIncr("https://x.upstash.io/", "tok", "quote:1.2.3.4", 60_000, f as unknown as typeof fetch, 120_500);
    expect(n).toBe(4);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://x.upstash.io/pipeline");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(JSON.parse(String(init.body))).toEqual([["INCR", "rl:quote:1.2.3.4:2"], ["PEXPIRE", "rl:quote:1.2.3.4:2", "60000", "NX"]]);
  });
  it("returns null (→ memory fallback) on HTTP error, bad JSON or network failure", async () => {
    expect(await upstashIncr("https://x", "t", "k", 1000, (async () => new Response("no", { status: 500 })) as unknown as typeof fetch)).toBeNull();
    expect(await upstashIncr("https://x", "t", "k", 1000, (async () => new Response("[{}]")) as unknown as typeof fetch)).toBeNull();
    expect(await upstashIncr("https://x", "t", "k", 1000, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).toBeNull();
  });
});
