import { describe, expect, it } from "vitest";
import { keyMismatch } from "@/features/app/components/push-toggle";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const sub = (k: Uint8Array) => ({ options: { applicationServerKey: k.buffer } }) as unknown as PushSubscription;

describe("v3.22 VAPID rotation", () => {
  const a = new Uint8Array(65).fill(4), b = new Uint8Array(65).fill(7);
  it("detects subscriptions bound to a rotated key", () => {
    expect(keyMismatch(sub(a), b64u(a))).toBe(false);
    expect(keyMismatch(sub(a), b64u(b))).toBe(true);
    expect(keyMismatch(null, b64u(a))).toBe(false);
  });
});

import { matchesFilter } from "@/features/app/lib/radar";
describe("v3.23 chain filter matches the radar", () => {
  const z = { chain: "base" as const, zora: "creator" }, b = { chain: "base" as const }, e = { chain: "ethereum" as const };
  it("splits Zora coins out of Base only when the radar does", () => {
    expect(matchesFilter(z, "zora-coins", true)).toBe(true);
    expect(matchesFilter(b, "zora-coins", true)).toBe(false);
    expect(matchesFilter(z, "base", true)).toBe(false);
    expect(matchesFilter(z, "base", false)).toBe(true);
    expect(matchesFilter(e, "all", true)).toBe(true);
    expect(matchesFilter(e, "base", true)).toBe(false);
  });
});
