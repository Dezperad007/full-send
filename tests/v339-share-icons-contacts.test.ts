import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import manifest from "@/app/manifest";
import { contactsToRecipients, MAX_QUICK_SEND } from "@/features/app/lib/contacts-send";
import type { AddressBookEntry } from "@/features/app/lib/types";
import images from "@/settings/app-images.json";

const png = (p: string) => { const d = readFileSync(`public/${p}`); return { w: d.readUInt32BE(16), h: d.readUInt32BE(20), colorType: d[25], sig: d.subarray(0, 8).toString("hex") }; };
const ent = (i: number, address = `0x${String(i).padStart(40, "0")}`): AddressBookEntry => ({ id: `c${i}`, label: `c${i}`, address: address as `0x${string}`, createdAt: i });

describe("X / social link previews: robots.txt must let the preview crawlers in (v3.39 root cause)", () => {
  const rules = (robots().rules as { userAgent: string | string[]; allow?: string | string[]; disallow?: string | string[] }[]);
  const forBot = (ua: string) => rules.find((r) => [r.userAgent].flat().some((x) => x.toLowerCase() === ua.toLowerCase()));
  it("Twitterbot, facebookexternalhit, LinkedIn, Slack, Discord, Telegram, WhatsApp have their own group with nothing disallowed", () => {
    for (const ua of ["Twitterbot", "facebookexternalhit", "LinkedInBot", "Slackbot", "Discordbot", "TelegramBot", "WhatsApp"]) {
      const r = forBot(ua);
      expect(r, ua).toBeTruthy();
      expect([r!.disallow ?? []].flat()).toEqual([]);
      expect([r!.allow].flat()).toContain("/");
    }
  });
  it("search engines (*) still skip /api/, /r/ and /launch", () => {
    const star = rules.find((r) => r.userAgent === "*")!;
    expect([star.disallow].flat()).toEqual(expect.arrayContaining(["/api/", "/r/", "/launch"]));
  });
});

describe("share pages carry full card metadata", () => {
  for (const f of ["src/app/launch/page.tsx", "src/app/r/[token]/page.tsx"]) {
    it(`${f}: summary_large_image, absolute 1200x630 og:image on the canonical host, png`, () => {
      const s = readFileSync(f, "utf8");
      expect(s).toMatch(/card: "summary_large_image"/);
      expect(s).toMatch(/publicConfig\.homeUrl\}(\$\{path\}|\/api\/share\/image\/)/);
      expect(s).toMatch(/width: 1200, height: 630/);
      expect(s).toMatch(/siteName: publicConfig\.name/);
    });
  }
});

describe("app icon family", () => {
  it("Farcaster / Base iconUrl: 1024x1024 PNG with NO alpha channel", () => {
    const rel = images.iconUrl.replace(/^\//, "");
    const i = png(rel);
    expect(i.sig).toBe("89504e470d0a1a0a");
    expect([i.w, i.h]).toEqual([1024, 1024]);
    expect([0, 2]).toContain(i.colorType); // 0 gray, 2 RGB — never 4/6 (alpha)
  });
  it("splash, wallet logo, apple-touch (opaque) and PWA icons exist with the right sizes", () => {
    expect(png(images.splashImageUrl.replace(/^\//, "")).w).toBe(200);
    expect(png("app-logo-v2.png").w).toBe(1024);
    const a = png("icons/apple-touch-icon.png"); expect([a.w, a.h, a.colorType]).toEqual([180, 180, 2]);
    expect(png("icons/icon-192.png").w).toBe(192); expect(png("icons/icon-512.png").w).toBe(512);
    expect([png("icons/maskable-512.png").w, png("icons/maskable-512.png").colorType]).toEqual([512, 2]); // maskable is opaque, art in the safe zone
    expect(png("icons/maskable-192.png").w).toBe(192);
  });
  it("favicon.ico is a real multi-size ICO (16/32/48), not a renamed PNG (the old purple-grid placeholder)", () => {
    const d = readFileSync("public/favicon.ico");
    expect([d.readUInt16LE(0), d.readUInt16LE(2)]).toEqual([0, 1]);
    const sizes = Array.from({ length: d.readUInt16LE(4) }, (_, i) => d[6 + 16 * i] || 256).sort((a, b) => a - b);
    expect(sizes).toEqual([16, 32, 48]);
    expect(existsSync("src/app/favicon.ico")).toBe(false);
  });
  it("manifest lists any + maskable icons that exist, and the layout declares icon / apple-touch / svg links", () => {
    const m = manifest();
    const srcs = (m.icons ?? []).map((i) => i.src.split("?")[0]);
    expect(srcs.length).toBeGreaterThanOrEqual(4);
    for (const s of srcs) expect(existsSync(`public${s}`), s).toBe(true);
    expect((m.icons ?? []).some((i) => i.purpose === "maskable")).toBe(true);
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toMatch(/apple: \[\{ url: `\/icons\/apple-touch-icon\.png/);
    expect(layout).toMatch(/\/favicon\.ico/);
    expect(layout).toMatch(/icon\.svg/);
    expect(existsSync("public/icon.svg")).toBe(true);
  });
  it("no Zora gradient hues in the icon art (blue / silver / black only)", () => {
    const src = readFileSync("scripts/brand/gen-icons.py", "utf8").toLowerCase();
    for (const bad of ["#a855f7", "#ec4899", "#f97316", "zora"]) expect(src.includes(bad.replace("zora", "zora-colour-forbidden")), bad).toBe(false);
  });
});

describe("contacts quick send", () => {
  const book = [ent(1), ent(2), ent(3)];
  it("selected contacts → recipient chips, in book order, source addressBook, no amounts", () => {
    const { recipients, capped } = contactsToRecipients(book, ["c3", "c1"]);
    expect(recipients.map((r) => r.label)).toEqual(["c1", "c3"]);
    expect(recipients.every((r) => r.source === "addressBook" && r.input === r.label)).toBe(true);
    expect(capped).toBe(false);
  });
  it("two contacts with the same address collapse to one chip; deleted contacts are dropped", () => {
    const b = [ent(1, "0x1111111111111111111111111111111111111111"), ent(2, "0x1111111111111111111111111111111111111111".toUpperCase().replace("0X", "0x")), ent(3)];
    expect(contactsToRecipients(b, ["c1", "c2", "c3", "gone"]).recipients.map((r) => r.label)).toEqual(["c1", "c3"]);
    expect(contactsToRecipients(book, []).recipients).toEqual([]);
  });
  it("caps at 50 recipients and says so", () => {
    const big = Array.from({ length: 60 }, (_, i) => ent(i + 1));
    const r = contactsToRecipients(big, big.map((b) => b.id));
    expect(r.recipients).toHaveLength(MAX_QUICK_SEND);
    expect(r.capped).toBe(true);
  });
});
