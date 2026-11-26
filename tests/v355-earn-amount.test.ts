import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(p, "utf8");

describe("v3.55: Earn amount stays typeable after a deposit or vault switch", () => {
  const panel = src("src/features/app/components/earn-panel.tsx");

  it("never hard-disables Deposit/Withdraw from a zero or stale wallet read", () => {
    expect(panel).not.toMatch(/disabled=\{wallet === BigInt\(0\)\}/);
    expect(panel).not.toMatch(/disabled=\{inVault === BigInt\(0\)\}/);
    expect(panel).toMatch(/walletKnown = walletReads\.data\?\.\[0\]\?\.status === "success"/);
  });

  it("keeps the amount field in the document after a successful deposit, a vault switch, and closing share", () => {
    expect(panel).toMatch(/data-testid="earn-amount"/);
    expect(panel).toMatch(/data-testid="earn-max"/);
    expect(panel).toMatch(/aria-label="Amount"/);
    // input itself is never disabled or read-only
    const inputBlock = panel.slice(panel.indexOf('data-testid="earn-amount"'), panel.indexOf("data-testid=\"earn-max\""));
    expect(inputBlock).not.toMatch(/\bdisabled\b/);
    expect(inputBlock).not.toMatch(/readOnly/);
    // success path clears the amount and any share sheet, but does not hide the form
    expect(panel).toMatch(/setAmt\(""\); (setWd\("amount"\); )?setSharing\(false\);/);
    expect(panel).not.toMatch(/setAmt\(""\); setMode\(null\)/);
    // switching vaults leaves deposit mode on and closes a leftover share sheet
    expect(panel).toMatch(/setSharing\(false\);\s*setMode\("deposit"\)/);
    expect(panel).toContain("onClose={() => setSharing(false)}");
  });
});
