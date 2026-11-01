import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isCode, memoryReferralStore, referralCode } from "@/lib/server/referrals";

describe("referrals", () => {
  it("derives a stable 10-char code per address (case-insensitive) and secret", () => {
    const a = referralCode("s3cret", "0xAbC0000000000000000000000000000000000001");
    expect(a).toBe(referralCode("s3cret", "0xabc0000000000000000000000000000000000001"));
    expect(isCode(a)).toBe(true);
    expect(a).not.toBe(referralCode("other", "0xabc0000000000000000000000000000000000001"));
  });
  it("counts clicks only for known codes", async () => {
    const s = memoryReferralStore();
    expect(await s.click("AAAAAAAAAA")).toBe(false);
    await s.upsert("AAAAAAAAAA", "0xo");
    await s.click("AAAAAAAAAA");
    expect(await s.stats("0xo")).toEqual({ code: "AAAAAAAAAA", clicks: 1 });
  });
});
