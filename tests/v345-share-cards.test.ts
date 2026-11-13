import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { launchQuery, nextDay, parseLaunch, validDay } from "@/features/app/lib/launch";

const png = (b: Buffer) => ({ sig: b.subarray(0, 8).toString("hex"), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

describe("v3.45 share cards: plan next-run date", () => {
  const plan = { k: "plan" as const, count: 2, chains: ["base"] as never, target: null, usd: null, cad: "weekly" as const, nx: "2026-11-19" };
  it("is only encoded on its own opt-in (not the amount opt-in), and only for plans", () => {
    expect(launchQuery(plan, false)).not.toMatch(/nx=/);
    expect(launchQuery(plan, true)).not.toMatch(/nx=/); // amount opt-in alone never leaks the date
    expect(launchQuery(plan, false, true)).toMatch(/nx=2026-11-19/);
    expect(launchQuery({ ...plan, k: "send" }, false, true)).not.toMatch(/nx=/);
  });
  it("nextDay: calendar day in the plan's own timezone; null when there is no upcoming run", () => {
    const t = Date.UTC(2026, 10, 20, 3, 30); // Nov 20 03:30 UTC = Nov 19 22:30 in New York
    expect(nextDay(t, "America/New_York")).toBe("2026-11-19");
    expect(nextDay(t, "UTC")).toBe("2026-11-20");
    expect(nextDay(t, "Not/AZone")).toBe("2026-11-20"); // bad tz falls back to UTC
    expect(nextDay(Number.MAX_SAFE_INTEGER, "UTC")).toBeNull();
    expect(nextDay(NaN, "UTC")).toBeNull();
    expect(validDay(nextDay(t, "America/New_York"))).toBe(true);
  });
  it("is strictly a real calendar date (no free text)", () => {
    expect(validDay("2026-02-30")).toBe(false);
    expect(validDay("2026-11-19<script>")).toBe(false);
    expect(validDay("2026-11-19")).toBe(true);
    expect(parseLaunch(new URLSearchParams("k=plan&c=2&nx=2026-13-40")).nx).toBeNull();
    expect(parseLaunch(new URLSearchParams("k=send&c=2&nx=2026-11-19")).nx).toBeNull();
    expect(parseLaunch(new URLSearchParams("k=plan&c=2&nx=2026-11-19")).nx).toBe("2026-11-19");
  });
});

describe("v3.45 share cards: renderer", async () => {
  const { ImageResponse } = await import("next/og");
  const { cardFonts, cardText, fmtNext, localAsset, ShareCard } = await import("@/lib/server/share-card");
  const base = { count: 3, chains: ["base", "ethereum"] as never, target: null, from: [], dest: null, cad: null, usd: null, logos: { chain: {}, from: {} }, host: "full-send.tech" };

  it("bundled assets exist: fonts, brand + Zora orb, a backdrop per kind and size", () => {
    expect(cardFonts().map((f) => f.name + f.weight).sort()).toEqual(["Body500", "Body700", "Mono500", "Mono700", "Orbitron800"]);
    expect(localAsset("logos", "orb-brand")).toMatch(/^data:image\/png/);
    expect(localAsset("logos", "orb-zora")).toMatch(/^data:image\/png/);
    for (const k of ["send", "swap", "trade", "bridge", "plan", "milestone", "request", "brand"]) for (const h of [630, 800]) expect(localAsset("bg", `bg-${k}-${h}`, "jpeg")).toMatch(/^data:image\/jpeg/);
  });
  it("copy: readouts never leak more than the card data (no address beyond the truncated payee, amounts only when given)", () => {
    const t = cardText({ ...base, kind: "send" } as never);
    expect(JSON.stringify(t)).not.toMatch(/\$|0x/);
    expect(JSON.stringify(cardText({ ...base, kind: "send", usd: 40 } as never))).toMatch(/\$40\.00/);
    expect(JSON.stringify(cardText({ ...base, kind: "request", amount: "5", sym: "USDC", payee: "0x6593…c700", chains: ["base"] } as never))).toMatch(/0x6593…c700/);
    expect(cardText({ ...base, kind: "plan", cad: "weekly", nx: "2026-11-19" } as never).stats.map((s) => s[1])).toContain("NOV 19");
    expect(cardText({ ...base, kind: "plan", cad: "weekly", nx: "junk" } as never).stats.map((s) => s[0])).not.toContain("NEXT RUN");
    expect(fmtNext("2026-02-30")).toBeNull();
    expect(JSON.stringify(cardText({ ...base, kind: "brand" } as never))).not.toMatch(/farcaster|solana/i);
  });
  it("renders every kind at 1200x630 (X/OG) and 1200x800 (Farcaster embed)", async () => {
    const kinds = ["brand", "send", "swap", "trade", "bridge", "plan", "milestone", "request", "invite"] as const;
    for (const kind of kinds) for (const h of [630, 800]) {
      const d = { ...base, kind, from: kind === "swap" ? ["USDC", "DAI"] : [], target: kind === "swap" ? "ETH" : null, dest: kind === "bridge" ? "arbitrum" : null, cad: kind === "plan" ? "weekly" : null, nx: kind === "plan" ? "2026-11-19" : null, amount: "5", sym: "USDC", payee: "0x6593…c700" } as never;
      const buf = Buffer.from(await new ImageResponse(ShareCard({ d, w: 1200, h }), { width: 1200, height: h, fonts: cardFonts() }).arrayBuffer());
      const p = png(buf);
      expect(p).toEqual({ sig: "89504e470d0a1a0a", w: 1200, h });
      expect(buf.length).toBeGreaterThan(20_000);
    }
  }, 60_000);
  it("layout contract: X's bottom-left label area carries no content (chips + host are bottom-right)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/server/share-card.tsx", "utf8");
    expect(src).toMatch(/bottom-left stays clear/);
    expect(src).toMatch(/alignItems: "flex-end", right: padX, bottom:/);
  });
});

describe("v3.45: referral links use the invite card", async () => {
  const { getFarcasterPageMetadata, isReferralCode } = await import("@/neynar-farcaster-sdk/src/nextjs/get-farcaster-page-metadata");
  const meta = (sp: Record<string, string>) => getFarcasterPageMetadata({ title: "Full Send", description: "d", homeUrl: "https://full-send.tech", miniappUrl: "https://full-send.tech", path: "", splashImageUrl: "https://x/s.png", splashBackgroundColor: "#000", buttonTitle: "Go", searchParams: Promise.resolve(sp) });
  const imgs = (m: Awaited<ReturnType<typeof meta>>) => ({ og: (m.openGraph!.images as { url: string }[])[0].url, fc: JSON.parse(String(m.other!["fc:miniapp"])) as { imageUrl: string; button: { action: { url: string } } } });

  it("valid ref -> invite OG (1.91:1) + invite Farcaster embed; the code is not in any image URL", async () => {
    const { og, fc } = imgs(await meta({ ref: "aB3dE5gH7j" }));
    expect(og).toBe("https://full-send.tech/api/share/image/invite?ar=og");
    expect(fc.imageUrl).toBe("https://full-send.tech/api/share/image/invite");
    expect(og + fc.imageUrl).not.toMatch(/aB3dE5gH7j/);
    expect(fc.button.action.url).toBe("https://full-send.tech?ref=aB3dE5gH7j"); // attribution survives the launch
  });
  it("no ref / malformed ref -> the normal brand card, ref never echoed", async () => {
    for (const sp of [{} as Record<string, string>, { ref: "short" }, { ref: "aB3dE5gH7j<script>" }, { ref: "aB3dE5gH7j1" }]) {
      const { og, fc } = imgs(await meta(sp));
      expect(og).toBe("https://full-send.tech/api/share/image/og");
      expect(fc.imageUrl).toBe("https://full-send.tech/api/share/image/farcaster");
      expect(fc.button.action.url).toBe("https://full-send.tech");
    }
  });
  it("isReferralCode matches referralCode()'s shape", async () => {
    const { referralCode, isCode } = await import("@/lib/server/referrals");
    const c = referralCode("s", "0x0000000000000000000000000000000000000001");
    expect(isReferralCode(c)).toBe(true);
    expect(isCode(c)).toBe(true);
    expect(isReferralCode("a-b_c")).toBe(false);
  });
  it("invite card copy never mentions Farcaster/Solana and shows no address/amount", async () => {
    const { cardText } = await import("@/lib/server/share-card");
    const t = JSON.stringify(cardText({ kind: "invite", count: 1, chains: ["base"], target: null, from: [], dest: null, cad: null, usd: null, logos: { chain: {}, from: {} }, host: "full-send.tech" } as never));
    expect(t).not.toMatch(/farcaster|solana|0x|\$/i);
  });
});

describe("v3.45: static manifest art", async () => {
  const { readFileSync } = await import("node:fs");
  const imgs = (await import("@/settings/app-images.json")).default;
  it("hero 1200x630 and Farcaster image 1200x800, on versioned (cache-busted) names", () => {
    expect(imgs.heroImageUrl).toMatch(/-v3\.png$/);
    expect(imgs.imageUrl).toMatch(/-v3\.png$/);
    for (const [u, h] of [[imgs.heroImageUrl, 630], [imgs.imageUrl, 800]] as const) {
      for (const f of [`public${u}`, `public${u.replace("-v3", "")}`]) {
        const b = readFileSync(f);
        expect(png(b)).toEqual({ sig: "89504e470d0a1a0a", w: 1200, h });
      }
    }
  });
  it("the share sheet exposes the next-run toggle only for plans that carry a date", () => {
    const src = readFileSync("src/features/app/components/share-sheet.tsx", "utf8");
    expect(src).toMatch(/card\.k === "plan" && card\.nx/);
    expect(src).toMatch(/launchQuery\(c, showAmt, showNext\)/);
    const sch = readFileSync("src/features/app/components/schedules.tsx", "utf8");
    expect(sch).toMatch(/nx: g\.status === "active" \? nextDay\(g\.nextRunAt, tz\) : null/);
  });
});
