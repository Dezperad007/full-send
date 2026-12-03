import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";

describe("v3.15 legal pages", () => {
  const terms = renderToStaticMarkup(createElement(TermsPage));
  const privacy = renderToStaticMarkup(createElement(PrivacyPage));
  it("show the update date and contact", () => {
    for (const h of [terms, privacy]) {
      expect(h).toMatch(/Last updated: [A-Z][a-z]+ \d{1,2}, 2026/);
      expect(h).toContain("bushid0toadz777@gmail.com");
    }
  });
  it("cover key disclosures", () => {
    for (const s of ["non‑custodial", "18 years", "irreversible", "performance fee", "not guaranteed", "financial", "“as is”"]) expect(terms).toContain(s);
    for (const s of ["don’t sell", "Privy", "Supabase", "LI.FI", "Jupiter", "MoonPay", "Neynar", "under 18", "local storage"]) expect(privacy).toContain(s);
  });
});
