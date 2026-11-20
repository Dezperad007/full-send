import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PITCH_LINES, xPostLength } from "@/features/app/lib/share-copy";

const src = (f: string) => readFileSync(f, "utf8");

describe("v3.50: on-demand app-pitch share", () => {
  it("has 2–3 pithy captions that fit an X post plus the link, and stay honest", () => {
    expect(PITCH_LINES.length).toBeGreaterThanOrEqual(2);
    expect(PITCH_LINES.length).toBeLessThanOrEqual(3);
    const all = PITCH_LINES.join("\n");
    expect(all).not.toMatch(/one signature/i);
    expect(all).not.toMatch(/farcaster|solana/i);
    expect(all).not.toMatch(/points|score/i);
    expect(all).not.toMatch(/yield isn.?t guaranteed|yield can change/i);
    expect(all).toMatch(/review/i);
    expect(all).toMatch(/batch-pay|many wallets|pay a group|send to many/i);
    expect(all).toMatch(/swap/i);
    expect(all).toMatch(/bridge/i);
    expect(all).toMatch(/schedule/i);
    expect(all).toMatch(/Morpho/);
    expect(all).toMatch(/Aave/);
    expect(all).toMatch(/receipt/i);
    expect(all).toMatch(/contact/i);
    for (const line of PITCH_LINES) {
      expect(xPostLength(line, "https://full-send.tech/?ref=AbCdeFghi1")).toBeLessThanOrEqual(280);
    }
  });

  it("puts a compact always-on button in the header that opens the share sheet on the pitch preset", () => {
    const header = src("src/features/app/components/header.tsx");
    expect(header).toMatch(/function PitchShareButton/);
    expect(header).toMatch(/aria-label="Share Full Send"/);
    expect(header).toMatch(/target=\{\{ kind: "pitch" \}\}/);
    expect(header).toMatch(/<PitchShareButton \/>/);
    expect(header).not.toMatch(/next\/dynamic[^\n]*[Pp]rivy/);
    const sheet = src("src/features/app/components/share-sheet.tsx");
    expect(sheet).toMatch(/kind: "pitch"/);
    expect(sheet).toMatch(/PITCH_LINES/);
    expect(sheet).toMatch(/code \? `\$\{origin\}\/\?ref=\$\{code\}` : origin/);
    expect(sheet).toMatch(/t\.kind === "pitch" \? `\$\{text\} \$\{url\}` : text/);
    expect(sheet).toMatch(/Post on X/);
    expect(sheet).toMatch(/Copy link/);
    expect(sheet).toMatch(/Copy post text/);
    expect(sheet).toMatch(/canNativeShare\(\)/);
    const rules = src("src/app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/\[role=["']dialog["']\]/);
    expect(rules).not.toMatch(/#privy-dialog/);
  });
});
