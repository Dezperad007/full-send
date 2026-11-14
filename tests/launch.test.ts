import { describe, expect, it } from "vitest";
import { embedButton, launchQuery, launchText, parseLaunch, xIntent, SHARE_KINDS } from "@/features/app/lib/launch";
import { copyCount, pickCopy } from "@/features/app/lib/share-copy";

const card = { k: "send" as const, count: 3, chains: ["base", "arbitrum"] as never, target: null, usd: 1234.5 };
describe("launch cards", () => {
  it("omits the amount unless opted in", () => {
    expect(launchQuery(card, false)).not.toMatch(/usd/);
    for (let v = 0; v < 4; v++) expect(launchText({ ...card, v }, false)).not.toMatch(/\$/);
    expect(launchQuery(card, true)).toMatch(/usd=1234\.50/);
    expect(launchText({ ...card, v: 2 }, true)).toMatch(/\$1,235/);
  });
  it("round-trips and rejects junk (no free text)", () => {
    const full = { k: "bridge" as const, count: 2, chains: ["base"] as never, target: "USDC", usd: null, from: ["ETH", "DEGEN"], dest: "arbitrum" as never, cad: null, v: 1, ta: { c: "base" as never, a: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" }, nx: null, sg: null };
    expect(parseLaunch(new URLSearchParams(launchQuery(full, false)))).toEqual(full);
    const bad = parseLaunch(new URLSearchParams("k=evil&c=99999&ch=base,claim-airdrop.com&t=<script>&usd=-5&f=<b>,ETH&d=x.com&cad=hourly&ta=base:0xnope&v=abc"));
    expect(bad).toEqual({ k: "send", count: 999, chains: ["base"], target: null, usd: null, from: ["ETH"], dest: null, cad: null, v: 0, ta: null, nx: null, sg: null });
  });
  it("builds an X intent deep link", () => expect(xIntent("hi", "https://a.b/launch?k=send")).toMatch(/^https:\/\/x\.com\/intent\/post\?text=hi&url=https%3A%2F%2Fa\.b%2Flaunch/));
  it("embed buttons fit Farcaster's 32-char limit", () => SHARE_KINDS.forEach((k) => expect(embedButton(k).length).toBeLessThanOrEqual(32)));
});

describe("share copy", () => {
  const base = { count: 4, chains: ["base", "optimism"] as never, target: "USDC", usd: 42, from: ["ETH", "DEGEN"], dest: "arbitrum" as never, cad: "weekly" };
  it("every template renders clean text for every kind", () => {
    for (const k of SHARE_KINDS) for (let v = 0; v < copyCount(k); v++) {
      const t = pickCopy({ ...base, k }, false, v);
      expect(t.length).toBeGreaterThan(20);
      expect(t.length).toBeLessThan(200);
      expect(t).not.toMatch(/undefined|null|NaN|\{|SEND_IT|\$/);
      expect(t).not.toMatch(/0x[0-9a-f]{6,}/i);
    }
  });
  it("rotates between variants", () => expect(new Set([0, 1, 2].map((v) => pickCopy({ ...base, k: "swap" }, false, v))).size).toBe(3));
  it("handles a single send gracefully", () => expect(pickCopy({ ...base, k: "send", count: 1, chains: ["base"] as never }, false, 0)).toMatch(/^Sent on Base\./));
});
