import { describe, expect, it } from "vitest";
import { addErrorMessage, shouldPrompt } from "@/features/app/components/add-app-prompt";

describe("add app prompt", () => {
  const now = 1_800_000_000_000;
  it("only in a mini app and when not added", () => {
    expect(shouldPrompt({ isMiniApp: false, added: false, dismissedAt: null, now })).toBe(false);
    expect(shouldPrompt({ isMiniApp: true, added: true, dismissedAt: null, now })).toBe(false);
    expect(shouldPrompt({ isMiniApp: true, added: false, dismissedAt: null, now })).toBe(true);
  });
  it("snoozes for 7 days", () => {
    expect(shouldPrompt({ isMiniApp: true, added: false, dismissedAt: now - 6 * 864e5, now })).toBe(false);
    expect(shouldPrompt({ isMiniApp: true, added: false, dismissedAt: now - 8 * 864e5, now })).toBe(true);
  });
  it("maps errors", () => {
    expect(addErrorMessage({ name: "AddMiniApp.RejectedByUser" })).toBeNull();
    expect(addErrorMessage({ name: "AddMiniApp.InvalidDomainManifest" })).toMatch(/manifest/);
    expect(addErrorMessage(new Error("x"))).toMatch(/Couldn't/);
  });
});
