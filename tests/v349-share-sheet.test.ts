import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { withReferral } from "@/features/app/lib/share-url";
import { INVITE_LINES, pickCopy, copyCount } from "@/features/app/lib/share-copy";
import { SHARE_KINDS, launchQuery, launchText, parseLaunch, xIntent, type LaunchCard } from "@/features/app/lib/launch";
import { cardText } from "@/lib/server/share-card";

const src = (f: string) => readFileSync(f, "utf8");

describe("v3.49: withReferral", () => {
  it("appends a valid code, keeps other params, and ignores bad or missing codes", () => {
    const home = "https://full-send.tech";
    expect(withReferral(`${home}/launch?k=send&c=3`, "AbCdeFghi1")).toBe(`${home}/launch?k=send&c=3&ref=AbCdeFghi1`);
    expect(withReferral(`${home}/?ref=OldCode12`, "AbCdeFghi1")).toBe(`${home}/?ref=AbCdeFghi1`);
    expect(withReferral(`${home}/launch?k=swap`, null)).toBe(`${home}/launch?k=swap`);
    expect(withReferral(`${home}/launch?k=swap`, "nope")).toBe(`${home}/launch?k=swap`);
    expect(withReferral(`${home}/launch?k=swap`, "toolongcodeX")).toBe(`${home}/launch?k=swap`);
    // relative URLs resolve against the canonical origin, never a preview host
    expect(withReferral("/receipt/abc", "AbCdeFghi1")).toBe(`${home}/receipt/abc?ref=AbCdeFghi1`);
  });
});

describe("v3.49: honest invite + earn copy", () => {
  it("invite lines never guarantee a single signature and never mention points or the code", () => {
    expect(INVITE_LINES.length).toBeGreaterThanOrEqual(2);
    const all = INVITE_LINES.join("\n");
    expect(all).not.toMatch(/one signature/i);
    expect(all).not.toMatch(/points|score|\$FS/i);
    expect(all).toMatch(/review/i);
  });

  it("earn templates exist, mention the asset, and do not promise yield", () => {
    expect(SHARE_KINDS).toContain("earn");
    expect(copyCount("earn")).toBeGreaterThanOrEqual(2);
    const line = pickCopy({ k: "earn", count: 1, chains: ["base"], target: "USDC", usd: null }, false, 0);
    expect(line).toMatch(/USDC/);
    expect(line).not.toMatch(/yield isn.?t guaranteed|yield can change/i);
    const card: LaunchCard = { k: "earn", count: 1, chains: ["base"], target: "USDC", usd: null };
    const q = launchQuery(card, false);
    expect(q).toMatch(/k=earn/);
    expect(q).toMatch(/t=USDC/);
    expect(parseLaunch(new URLSearchParams(q)).k).toBe("earn");
    expect(launchText(card, false)).toMatch(/USDC/);
    const t = JSON.stringify(cardText({ kind: "earn", count: 1, chains: ["base"], target: "USDC", from: [], dest: null, cad: null, usd: null, logos: { chain: {}, from: {} }, host: "full-send.tech" } as never));
    expect(t).not.toMatch(/Yield isn.?t guaranteed|yield can change/i);
    expect(t).toMatch(/I reviewed it first/i);
    expect(t).not.toMatch(/farcaster|solana/i);
  });
});

describe("v3.49: one share sheet, reused", () => {
  const sheet = src("src/features/app/components/share-sheet.tsx");
  const invite = src("src/features/app/components/invite.tsx");
  const earn = src("src/features/app/components/earn-panel.tsx");
  const flow = src("src/features/app/components/flow.tsx");
  const schedules = src("src/features/app/components/schedules.tsx");
  const history = src("src/features/app/components/history-contacts.tsx");
  const request = src("src/features/app/components/request-links.tsx");
  const launch = src("src/app/launch/page.tsx");
  const layout = src("src/app/layout.tsx");
  const css = src("src/app/globals.css");

  it("offers Post on X, Copy link, Copy post text, native share when available, and Cast only when canCast", () => {
    expect(sheet).toMatch(/Post on X/);
    expect(sheet).toMatch(/xIntent\(text, url\)/);
    expect(sheet).toMatch(/Copy link/);
    expect(sheet).toMatch(/Copy post text/);
    expect(sheet).toMatch(/canNativeShare\(\)/);
    expect(sheet).toMatch(/navigator\.share/);
    expect(sheet).toMatch(/env\.canCast &&/);
    expect(sheet).toMatch(/withReferral\(/);
    expect(sheet).toMatch(/useMyReferralCode/);
    // Cast is not the leading control
    expect(sheet.indexOf("Post on X")).toBeLessThan(sheet.indexOf("Cast"));
    expect(sheet).toMatch(/kind: "invite"/);
    expect(sheet).toMatch(/kind: "earn"/);
  });

  it("invite button opens the sheet instead of sharing immediately, and does not claim one signature", () => {
    expect(invite).toMatch(/ShareSheet/);
    expect(invite).toMatch(/target=\{\{ kind: "invite" \}\}/);
    expect(invite).not.toMatch(/useShareResult/);
    expect(invite).not.toMatch(/one signature/i);
  });

  it("is reused after completed sends, scheduled plans, Earn deposits, receipts and payment links", () => {
    expect(flow).toMatch(/<ShareSheet card=\{card\}/);
    expect(schedules).toMatch(/<ShareSheet card=\{sharing\}/);
    expect(earn).toMatch(/target=\{\{ kind: "earn"/);
    expect(earn).toMatch(/setLastEarn/);
    expect(history).toMatch(/ShareSheet/);
    expect(history).toMatch(/shareOrigin\(\)/);
    expect(request).toMatch(/ShareSheet/);
  });

  it("launch pages keep ?ref= on the home CTA and capture inbound refs on every public page", () => {
    expect(launch).toMatch(/const home = ref \? `\/\?ref=\$\{ref\}` : "\/"/);
    expect(launch).toMatch(/ReferralCapture/);
    expect(layout).toMatch(/ReferralCapture/);
    expect(src("src/features/app/components/invite.tsx")).toMatch(/export function ReferralCapture/);
    expect(src("src/features/app/hooks/use-my-referral.ts")).toMatch(/\/api\/referrals/);
    expect(src("src/features/app/hooks/use-my-referral.ts")).not.toMatch(/points/i);
  });

  it("never styles Privy dialogs globally and never defers Privy", () => {
    // v3.24 left a warning comment in globals.css that names these selectors; strip comments first.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/\[role=["']dialog["']\]/);
    expect(rules).not.toMatch(/#privy-dialog/);
    const all = [sheet, invite, earn, flow, layout, launch].join("\n");
    expect(all).not.toMatch(/next\/dynamic[^\n]*privy/i);
    expect(all).not.toMatch(/ssr:\s*false[^\n]*[Pp]rivy/);
  });

  it("X intent still puts text and the share URL in the composer so the card can unfurl", () => {
    const u = xIntent("hello", "https://full-send.tech/launch?k=send&ref=AbCdeFghi1");
    expect(u.startsWith("https://x.com/intent/post?")).toBe(true);
    expect(u).toMatch(/text=hello/);
    expect(u).toMatch(/url=https%3A%2F%2Ffull-send.tech/);
    expect(u).toMatch(/ref%3DAbCdeFghi1/);
  });
});
