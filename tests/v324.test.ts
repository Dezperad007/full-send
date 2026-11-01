import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("v3.24 sign-in guard", () => {
  it("globals.css never targets third-party dialogs (Privy) globally", () => {
    const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/(^|[\s,}])\[role=["']?dialog/m);
    expect(css).not.toMatch(/#privy|\[id\^=["']?privy/);
  });
});
