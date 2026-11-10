import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { lifiHeaders, upstreamRateLimit } from "@/lib/server/lifi";

describe("v3.27 LI.FI API key", () => {
  it("sends x-lifi-api-key only when a key is configured", () => {
    expect(lifiHeaders("abc")).toEqual({ "x-lifi-api-key": "abc" });
    expect(lifiHeaders("")).toEqual({});
  });
  it("every server file that calls li.quest uses lifiHeaders()", () => {
    const files = execSync("grep -rl 'li.quest/v1/' src --include=*.ts --include=*.tsx").toString().trim().split("\n")
      .filter((f) => !f.includes("neynar-web-sdk") && !/quote-guard|permit2/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      const calls = s.match(/fetch|await f\(/g)?.length ?? 0;
      expect(calls, f).toBeGreaterThan(0);
      expect(s, f).toMatch(/lifiHeaders\(\)|headers(,| })/);
      expect(s, f).toMatch(/import \{ lifiHeaders(, upstreamRateLimit)? \} from "@\/lib\/server\/lifi"/);
    }
  });
  it("key is server-only and the integrator defaults to full-send", () => {
    const cfg = readFileSync("src/config/private-config.ts", "utf8");
    expect(cfg).toMatch(/LIFI_INTEGRATOR \|\| "full-send"/);
    expect(readFileSync("src/lib/server/lifi.ts", "utf8")).toMatch(/import "server-only"/);
    const pub = execSync("grep -rn 'NEXT_PUBLIC_LIFI' src || true").toString();
    expect(pub).toBe("");
  });
  it("forwards only numeric LI.FI rate-limit headers", () => {
    const h = new Headers({ "ratelimit-limit": "12000", "ratelimit-remaining": "11990", "x-lifi-api-key": "nope", "set-cookie": "a" });
    expect(upstreamRateLimit(h)).toEqual({ "x-lifi-ratelimit-limit": "12000", "x-lifi-ratelimit-remaining": "11990" });
    expect(upstreamRateLimit(new Headers({ "ratelimit-limit": "lots" }))).toEqual({});
  });
});
