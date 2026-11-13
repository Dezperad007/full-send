import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { launchQuery, parseLaunch, validDay } from "@/features/app/lib/launch";

const png = (b: Buffer) => ({ sig: b.subarray(0, 8).toString("hex"), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

describe("v3.45 share cards: plan next-run date", () => {
  const plan = { k: "plan" as const, count: 2, chains: ["base"] as never, target: null, usd: null, cad: "weekly" as const, nx: "2026-11-19" };
  it("is only encoded when details are opted in, and only for plans", () => {
    expect(launchQuery(plan, false)).not.toMatch(/nx=/);
    expect(launchQuery(plan, true)).toMatch(/nx=2026-11-19/);
    expect(launchQuery({ ...plan, k: "send" }, true)).not.toMatch(/nx=/);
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
