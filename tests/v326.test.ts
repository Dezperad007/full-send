import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyFlow, costBasis, DEFAULT_VAULT_PIN, DEPOSIT_TOPIC, earned, earnedView, earnLogsUrl, parseEarnLogs, WITHDRAW_TOPIC, type Flow } from "@/features/app/lib/earn";
import { blinkScale, gazeToward, idleTarget } from "@/features/app/lib/orb-eyes";

const ME = "0x659393e9bfc4c1bf723573604dae1a744073c700";
const pad = (h: bigint) => h.toString(16).padStart(64, "0");
const topic = (a: string) => "0x" + a.slice(2).padStart(64, "0");
const log = (t0: string, owner: string, slot: 2 | 3, assets: bigint, shares: bigint, block: number, idx = 0) => {
  const topics: (string | null)[] = [t0, topic(ME), topic(owner), null];
  if (slot === 3) topics[3] = topic(owner);
  return { topics, data: "0x" + pad(assets) + pad(shares), blockNumber: "0x" + block.toString(16), logIndex: "0x" + idx.toString(16) };
};

// The user's real history on the pinned vault (Base): 0.75 + 0.25 USDC in, then a full redeem of 1.001142 USDC.
const D1: Flow = { kind: "deposit", assets: BigInt(750000), shares: BigInt("0x0a686e6cb76afdb1"), block: 53342 * 1000 + 1, index: 54 };
const D2: Flow = { kind: "deposit", assets: BigInt(250000), shares: BigInt("0x0377eec649dfc0a8"), block: 53424418, index: 827 };
const W: Flow = { kind: "withdraw", assets: BigInt(1001142), shares: BigInt("0x0de05d33014abe59"), block: 55404807, index: 4 };
const SHARES = D1.shares + D2.shares;

describe("v3.26 Earn — root cause reproduction", () => {
  it("old ledger math showed phantom +0.7511 when the 0.75 deposit wasn't recorded on this device", () => {
    // only the 0.25 deposit was in the device ledger; value 1.0011 → 0.7511 "earned"
    expect(earned(BigInt(1001100), BigInt(250000), BigInt(0))).toBe(BigInt(751100));
    // after the full withdraw, deposits−withdrawals went negative and Earned stayed +0.7511 with 0 in the vault
    expect(earned(BigInt(0), BigInt(250000), BigInt(1001100))).toBe(BigInt(751100));
  });
  it("onchain cost basis gives the real yield (~0.0011 USDC) before withdrawing", () => {
    const b = costBasis([D1, D2]);
    expect(b.shares).toBe(SHARES);
    expect(b.principal).toBe(BigInt(1000000));
    const v = earnedView(SHARES, BigInt(1001100), b);
    expect(v).toEqual({ kind: "ok", earned: BigInt(1100) });
  });
  it("a full withdrawal resets principal and Earned to zero", () => {
    const b = costBasis([D1, D2, W]);
    expect(b).toEqual({ principal: BigInt(0), shares: BigInt(0) });
    expect(earnedView(BigInt(0), BigInt(0), b)).toEqual({ kind: "zero" });
    expect(earnedView(BigInt(0), BigInt(0), null)).toEqual({ kind: "zero" });
  });
  it("partial withdrawal removes principal pro rata, so withdrawn yield never becomes phantom Earned", () => {
    const half = { kind: "withdraw" as const, assets: BigInt(600000), shares: SHARES / BigInt(2), block: 55000000, index: 1 };
    const b = costBasis([D1, D2, half]);
    expect(Number(b.principal - BigInt(500000))).toBeLessThanOrEqual(1); // pro-rata, rounded by integer division
    expect(earnedView(b.shares, b.principal + BigInt(400), b)).toEqual({ kind: "ok", earned: BigInt(400) });
    expect(earnedView(b.shares, BigInt(499000), b)).toEqual({ kind: "ok", earned: BigInt(0) }); // never negative
  });
  it("shows unknown (—) when history doesn't explain the shares or looks absurd", () => {
    expect(earnedView(SHARES, BigInt(1001100), costBasis([D2]))).toEqual({ kind: "unknown" }); // missing deposit
    expect(earnedView(SHARES, BigInt(1001100), null)).toEqual({ kind: "unknown" });
    const tiny = { principal: BigInt(10), shares: SHARES };
    expect(earnedView(SHARES, BigInt(1001100), tiny)).toEqual({ kind: "unknown" });
  });
  it("events are applied in block/log order regardless of input order", () => {
    expect(costBasis([W, D2, D1])).toEqual({ principal: BigInt(0), shares: BigInt(0) });
  });
  it("local receipt ledger uses the same basis", () => {
    let b = { principal: BigInt(0), shares: BigInt(0) };
    b = applyFlow(b, D1); b = applyFlow(b, D2);
    expect(b).toEqual({ principal: BigInt(1000000), shares: SHARES });
    b = applyFlow(b, W);
    expect(b).toEqual({ principal: BigInt(0), shares: BigInt(0) });
  });
});

describe("v3.26 Earn — explorer logs", () => {
  it("builds owner-filtered getLogs URLs for Deposit (topic2) and Withdraw (topic3)", () => {
    const d = new URL(earnLogsUrl(DEFAULT_VAULT_PIN.address, ME, "deposit"));
    expect(d.host).toBe("base.blockscout.com");
    expect(d.searchParams.get("topic0")).toBe(DEPOSIT_TOPIC);
    expect(d.searchParams.get("topic2")).toBe(topic(ME));
    expect(d.searchParams.get("topic0_2_opr")).toBe("and");
    const w = new URL(earnLogsUrl(DEFAULT_VAULT_PIN.address, ME, "withdraw"));
    expect(w.searchParams.get("topic0")).toBe(WITHDRAW_TOPIC);
    expect(w.searchParams.get("topic3")).toBe(topic(ME));
    expect(() => earnLogsUrl("0x123", ME, "deposit")).toThrow();
  });
  it("parses logs, ignores other owners, and treats bad responses as unknown", () => {
    const other = "0x" + "a".repeat(40);
    const j = { status: "1", message: "OK", result: [log(DEPOSIT_TOPIC, ME, 2, D1.assets, D1.shares, 100, 1), log(DEPOSIT_TOPIC, other, 2, BigInt(5), BigInt(5), 101)] };
    const f = parseEarnLogs(j, "deposit", ME)!;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ assets: D1.assets, shares: D1.shares, block: 100, index: 1 });
    const wj = { status: "1", result: [log(WITHDRAW_TOPIC, ME, 3, W.assets, W.shares, 200)] };
    expect(parseEarnLogs(wj, "withdraw", ME)![0]).toMatchObject({ kind: "withdraw", assets: W.assets });
    expect(parseEarnLogs({ status: "0", message: "No logs found", result: [] }, "deposit", ME)).toEqual([]);
    expect(parseEarnLogs({ status: "0", message: "Max rate limit reached" }, "deposit", ME)).toBeNull();
    expect(parseEarnLogs("<html>", "deposit", ME)).toBeNull();
  });
  it("history route validates the address and uses the pinned vault", () => {
    const src = readFileSync("src/app/api/earn/history/route.ts", "utf8");
    expect(src).toMatch(/guard\(req, "earn-history"/);
    expect(src).toMatch(/ADDR\.test\(owner\)/);
    expect(src).toMatch(/earnLogsUrl\(p\.address/);
  });
  it("Earn panel no longer uses the old device-only ledger and shows — when unverifiable", () => {
    const src = readFileSync("src/features/app/components/earn-panel.tsx", "utf8");
    expect(src).not.toMatch(/`si-earn:/);
    expect(src).not.toMatch(/bump\(/);
    expect(src).toMatch(/earnedView\(/);
    expect(src).toMatch(/—/);
    expect(src).not.toMatch(/deposits made from this device/);
  });
});

describe("v3.26 orb eyes", () => {
  it("gaze points toward the interaction and saturates inside the unit circle", () => {
    const [x, y] = gazeToward(0, 0, 1000, 0);
    expect(x).toBeGreaterThan(0.9); expect(Math.abs(y)).toBeLessThan(1e-9);
    const [a, b] = gazeToward(0, 0, -30, -40);
    expect(a).toBeLessThan(0); expect(b).toBeLessThan(0); expect(Math.hypot(a, b)).toBeLessThan(0.3);
    expect(gazeToward(5, 5, 5, 5)).toEqual([0, 0]);
  });
  it("idle targets stay inside the unit circle and blinks close then reopen", () => {
    for (let i = 0; i < 200; i++) { const [x, y] = idleTarget(); expect(Math.hypot(x, y)).toBeLessThanOrEqual(0.81); }
    expect(blinkScale(0, 0)).toBe(1);
    expect(blinkScale(85, 0)).toBeLessThan(0.3);
    expect(blinkScale(500, 0)).toBe(1);
  });
  it("controller is transform-only, single listener set, pauses when hidden, respects reduced motion, skips Privy", () => {
    const src = readFileSync("src/features/app/lib/orb-eyes.ts", "utf8");
    expect(src).toMatch(/prefers-reduced-motion: reduce/);
    expect(src).toMatch(/visibilitychange/);
    expect(src).toMatch(/requestAnimationFrame/);
    expect(src).toMatch(/privy-dialog/);
    expect(src.match(/addEventListener\("pointermove"/g)).toHaveLength(1);
    expect(src).not.toMatch(/\.style\.(left|top|width|height|margin)/);
  });
  it("radar core only idles; card orbs follow", () => {
    expect(readFileSync("src/features/app/components/hud.tsx", "utf8")).toMatch(/useOrbEye<SVGGElement>\("idle"\)/);
    const ui = readFileSync("src/features/app/components/ui.tsx", "utf8");
    expect(ui).toMatch(/useOrbEye<HTMLSpanElement>\("follow"\)/);
    expect(readFileSync("src/features/app/mini-app.tsx", "utf8")).toMatch(/<PlanetEye /);
  });
  it("eye CSS never targets dialogs or Privy and uses transforms only", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const eyeRules = css.split("\n").filter((l) => /var\(--ex/.test(l));
    expect(eyeRules.length).toBeGreaterThanOrEqual(3);
    for (const l of eyeRules) expect(l).toMatch(/transform/);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\[role=["']?dialog|#privy|privy-/i);
  });
});

describe("v3.26 official Zora logo", () => {
  it("is a local PNG from the official chain icon, small and crisp", () => {
    expect(existsSync("public/chains/zora.png")).toBe(true);
    expect(existsSync("public/chains/zora.svg")).toBe(false);
    const buf = readFileSync("public/chains/zora.png");
    expect(buf.subarray(1, 4).toString()).toBe("PNG");
    expect(buf.readUInt32BE(16)).toBeGreaterThanOrEqual(128); // width
    expect(statSync("public/chains/zora.png").size).toBeLessThan(40_000);
    expect(readFileSync("src/features/app/lib/radar.ts", "utf8")).toMatch(/ZORA_ICON = "\/chains\/zora\.png"/);
  });
});
