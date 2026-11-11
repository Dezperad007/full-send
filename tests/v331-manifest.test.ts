import { createRequire } from "node:module";
import { generateKeyPairSync, sign } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CAST_SHARE_PATH, MINIAPP_SCREENSHOTS, manifestFor } from "@/lib/server/farcaster-manifest";
import { applyEvent, memoryFcNotifyStore, verifyJfs } from "@/lib/server/fc-webhook";
import { parseCastShare, pickTipAsset, shareTarget, tipLine } from "@/features/app/lib/cast-share";
import type { TokenAsset } from "@/features/app/lib/types";
import legacy from "@/config/account-association.json";
import tech from "@/config/account-association.full-send.tech.json";

// The official schema (transitive dep via the Farcaster SDK; not a direct dependency).
const pnpm = path.resolve("node_modules/.pnpm");
const coreDir = readdirSync(pnpm).find((d) => d.startsWith("@farcaster+miniapp-core@"));
const core = coreDir ? createRequire(import.meta.url)(path.join(pnpm, coreDir, "node_modules/@farcaster/miniapp-core")) : null;

/** PNG width/height/colour type straight from the IHDR chunk. */
function png(p: string) {
  const b = readFileSync(path.join("public", p));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] };
}
const pathOf = (u: string) => new URL(u).pathname;

describe("v3.31 manifest fields", () => {
  for (const host of ["full-send.tech", "full-send.vercel.app"]) {
    const m = manifestFor(host, { FARCASTER_ASSOCIATION_FULL_SEND_TECH: undefined });
    it(`${host}: passes the official domainManifestSchema`, () => {
      expect(core).toBeTruthy();
      const r = core.domainManifestSchema.safeParse(m);
      expect(r.success ? "ok" : JSON.stringify(r.error.issues)).toBe("ok");
    });
    it(`${host}: every field is filled and on this host`, () => {
      const a = m.miniapp;
      for (const k of ["imageUrl", "buttonTitle", "webhookUrl", "screenshotUrls", "castShareUrl", "ogTitle", "tagline", "subtitle", "description", "ogDescription"]) expect(a).toHaveProperty(k);
      expect(a.castShareUrl).toBe(`https://${host}${CAST_SHARE_PATH}`);
      expect(a.webhookUrl).toBe(`https://${host}/api/farcaster/webhook`);
      for (const u of [a.iconUrl, a.imageUrl, a.splashImageUrl, a.heroImageUrl, a.ogImageUrl, ...a.screenshotUrls]) expect(new URL(u).host).toBe(host);
      expect(a.tagline).toBe("One tap. Every chain."); // no longer truncated
      expect(a.primaryCategory).toBe("finance");
      expect(a.tags).toEqual(["multichain", "swap", "bridge", "payments", "wallet"]);
      expect(a.requiredChains).toEqual(["eip155:1", "eip155:8453"]);
      expect(a).not.toHaveProperty("requiredCapabilities");
    });
  }
  it("both signatures are unchanged", () => {
    expect(manifestFor("full-send.vercel.app", {}).accountAssociation).toEqual(legacy);
    expect(manifestFor("full-send.tech", {}).accountAssociation).toEqual(tech);
  });
  it("marketing copy doesn't lead with Farcaster or Solana", () => {
    const a = manifestFor("full-send.tech", {}).miniapp;
    expect([a.subtitle, a.description, a.tagline, a.ogTitle, a.ogDescription, ...a.tags].join(" ")).not.toMatch(/farcaster|solana/i);
  });
});

describe("v3.31 images meet the spec", () => {
  const m = manifestFor("full-send.tech", {}).miniapp;
  it("icon is 1024x1024 PNG with no alpha", () => expect(png(pathOf(m.iconUrl))).toEqual({ w: 1024, h: 1024, colorType: 2 }));
  it("splash is 200x200", () => expect(png(pathOf(m.splashImageUrl))).toMatchObject({ w: 200, h: 200 }));
  it("hero / og image is 1200x630", () => { expect(png(pathOf(m.heroImageUrl))).toMatchObject({ w: 1200, h: 630 }); expect(png(pathOf(m.ogImageUrl))).toMatchObject({ w: 1200, h: 630 }); });
  it("imageUrl is 3:2", () => { const i = png(pathOf(m.imageUrl)); expect(i.w * 2).toBe(i.h * 3); });
  it("3 portrait 1284x2778 screenshots", () => {
    expect(MINIAPP_SCREENSHOTS).toHaveLength(3);
    for (const s of MINIAPP_SCREENSHOTS) expect(png(s)).toMatchObject({ w: 1284, h: 2778 });
  });
});

describe("v3.31 webhook", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const rawPub = publicKey.export({ format: "der", type: "spki" }).subarray(12);
  const key = `0x${rawPub.toString("hex")}`;
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const signed = (payload: object, fid = 42, k = key) => {
    const header = enc({ fid, type: "app_key", key: k });
    const p = enc(payload);
    return { header, payload: p, signature: sign(null, Buffer.from(`${header}.${p}`), privateKey).toString("base64url") };
  };
  const details = { url: "https://api.farcaster.xyz/v1/frame-notifications", token: "tok-1" };

  it("accepts a correctly signed event", () => {
    const v = verifyJfs(signed({ event: "miniapp_added", notificationDetails: details }));
    expect(v).toMatchObject({ fid: 42, appKey: key, event: { event: "miniapp_added" } });
  });
  it("matches the official server event schema", () => {
    expect(core.serverEventSchema.safeParse({ event: "notifications_enabled", notificationDetails: details }).success).toBe(true);
  });
  it("rejects a tampered payload, a wrong key, junk and unknown events", () => {
    const s = signed({ event: "miniapp_added", notificationDetails: details });
    expect(verifyJfs({ ...s, payload: enc({ event: "miniapp_added", notificationDetails: { ...details, token: "evil" } }) })).toEqual({ error: "Bad signature" });
    const other = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("hex");
    expect(verifyJfs({ ...s, header: enc({ fid: 42, type: "app_key", key: `0x${other}` }) })).toEqual({ error: "Bad signature" });
    expect(verifyJfs({ nope: 1 })).toHaveProperty("error");
    expect(verifyJfs(signed({ event: "drop_tables" }))).toEqual({ error: "Unknown event" });
    expect(verifyJfs(signed({ event: "notifications_enabled", notificationDetails: { url: "http://x.test", token: "t" } }))).toEqual({ error: "Unknown event" });
  });
  it("stores tokens on add / enable and drops them on remove / disable", async () => {
    const store = memoryFcNotifyStore();
    const ok = (p: object) => { const v = verifyJfs(signed(p)); if ("error" in v) throw new Error(v.error); return v; };
    expect(await applyEvent(store, ok({ event: "miniapp_added", notificationDetails: details }))).toBe("saved");
    expect(await store.list(42)).toEqual([details]);
    expect(await applyEvent(store, ok({ event: "notifications_disabled" }))).toBe("removed");
    expect(await store.list(42)).toEqual([]);
    expect(await applyEvent(store, ok({ event: "notifications_enabled", notificationDetails: { ...details, token: "tok-2" } }))).toBe("saved");
    expect(await applyEvent(store, ok({ event: "miniapp_added" }))).toBe("ignored");
    expect(await store.list(42)).toEqual([{ ...details, token: "tok-2" }]);
    expect(await applyEvent(store, ok({ event: "miniapp_removed" }))).toBe("removed");
    expect(await store.list(42)).toEqual([]);
  });
  it("route checks the key onchain and is wired to the manifest", () => {
    const r = readFileSync("src/app/api/farcaster/webhook/route.ts", "utf8");
    expect(r).toMatch(/isActiveAppKey/);
    expect(r).toMatch(/status: 401/);
    expect(readFileSync("drizzle/0007_si_fc_notify.sql", "utf8")).toMatch(/ENABLE ROW LEVEL SECURITY/);
  });
});

describe("v3.31 cast share", () => {
  const hash = "0x" + "ab".repeat(20);
  it("redirects a shared cast to a tip prefill", () => {
    expect(shareTarget(new URLSearchParams({ castHash: hash, castFid: "3", viewerFid: "9" }))).toBe(`/?tip=3&cast=${hash}`);
    expect(shareTarget({ castFid: "3" })).toBe("/?tip=3");
    expect(shareTarget({ castFid: "-1", castHash: hash })).toBe("/");
    expect(shareTarget({})).toBe("/");
    expect(parseCastShare({ castFid: "3", castHash: "javascript:alert(1)" })).toEqual({ castFid: 3, castHash: null });
  });
  it("picks a sensible asset and leaves the amount empty (never sends)", () => {
    const a = (o: Partial<TokenAsset>): TokenAsset => ({ id: "x", chain: "base", chainId: 8453, name: "", symbol: "", decimals: 18, rawBalance: "1", balance: "1", balanceNum: 1, priceUsd: 1, valueUsd: 1, contractAddress: null, logoUrl: null, isNative: false, ...o });
    const usdcOp = a({ symbol: "USDC", chainId: 10, chain: "optimism" });
    const usdcBase = a({ symbol: "USDC" });
    expect(pickTipAsset([usdcOp, usdcBase])).toBe(usdcBase);
    expect(pickTipAsset([a({ symbol: "USDC", viewOnly: true }), a({ symbol: "ETH", isNative: true })])?.symbol).toBe("ETH");
    expect(pickTipAsset([])).toBeNull();
    const line = tipLine(3, "0x1111111111111111111111111111111111111111", usdcBase, "t1");
    expect(line.amount).toBe("");
    expect(line.recipient).toMatchObject({ source: "farcaster", fid: 3 });
  });
});
