import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apexOf, APP_HOSTS, CANONICAL_HOST, hostOf, isAppHost } from "@/config/domains";
import { associationDomain, associationFor, associations, miniappHost } from "@/config/farcaster-associations";
import { manifestFor } from "@/lib/server/farcaster-manifest";
import { castUrl } from "@/features/app/lib/share-url";
import { publicConfig } from "@/config/public-config";
import legacy from "@/config/account-association.json";

const src = (p: string) => readFileSync(p, "utf8");
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeTech = { header: b64({ fid: 901823, type: "custody", key: "0x00" }), payload: b64({ domain: "full-send.tech" }), signature: "0xabc" };

describe("v3.29 domains", () => {
  it("canonical is full-send.tech; www and the vercel.app alias are app hosts", () => {
    expect(CANONICAL_HOST).toBe("full-send.tech");
    expect(APP_HOSTS).toEqual(["full-send.tech", "www.full-send.tech", "full-send.vercel.app"]);
    expect(hostOf("https://Full-Send.tech:443/x?y")).toBe("full-send.tech");
    expect(isAppHost("full-send.vercel.app")).toBe(true);
    expect(isAppHost("send-it-v2-abc-team.vercel.app")).toBe(false);
    expect(apexOf("www.full-send.tech")).toBe("full-send.tech");
  });
  it("publicConfig defaults to https://full-send.tech (not Vercel's deployment URL)", () => {
    expect(["https://full-send.tech", process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/$/, "")]).toContain(publicConfig.homeUrl);
    expect(src("src/config/public-config.ts")).not.toMatch(/NEXT_PUBLIC_VERCEL_PRODUCTION_URL \?\?/);
  });
  it("www redirects to the apex; vercel.app is never redirected", () => {
    const n = src("next.config.ts");
    expect(n).toMatch(/has: \[\{ type: "host", value: WWW_HOST \}\]/);
    expect(n).toMatch(/destination: `https:\/\/\$\{CANONICAL_HOST\}\/:path\*`/);
    expect(n).not.toMatch(/value: "full-send\.vercel\.app"/);
  });
});

describe("v3.29 per-host Farcaster manifest", () => {
  it("the existing signature is for full-send.vercel.app and stays served there", () => {
    expect(associationDomain(legacy)).toBe("full-send.vercel.app");
    const m = manifestFor("full-send.vercel.app", {});
    expect(m.accountAssociation).toEqual(legacy);
    expect(m.miniapp.homeUrl).toBe("https://full-send.vercel.app");
    expect(m.miniapp.canonicalDomain).toBe("full-send.vercel.app");
    expect(m.miniapp.iconUrl.startsWith("https://full-send.vercel.app/")).toBe(true);
    expect(m.miniapp.splashImageUrl.startsWith("https://full-send.vercel.app/")).toBe(true);
  });
  it("full-send.tech never borrows another domain's signature", () => {
    const m = manifestFor("full-send.tech", {});
    expect(m).not.toHaveProperty("accountAssociation");
    expect(m.miniapp.homeUrl).toBe("https://full-send.tech");
    expect(manifestFor("www.full-send.tech", {}).miniapp.homeUrl).toBe("https://full-send.tech");
  });
  it("a signature for full-send.tech (env) is served on full-send.tech only and flips embeds to it", () => {
    const env = { FARCASTER_ASSOCIATION_FULL_SEND_TECH: JSON.stringify({ accountAssociation: fakeTech }) };
    expect(associationFor("full-send.tech", env)).toEqual(fakeTech);
    expect(manifestFor("full-send.tech", env).accountAssociation).toEqual(fakeTech);
    expect(manifestFor("full-send.vercel.app", env).accountAssociation).toEqual(legacy);
    expect(miniappHost("full-send.tech", env)).toBe("full-send.tech");
    expect(miniappHost("full-send.tech", {})).toBe("full-send.vercel.app");
  });
  it("a mislabelled signature is filed under its real domain", () => {
    const env = { FARCASTER_ASSOCIATION_FULL_SEND_TECH: JSON.stringify(legacy) };
    expect(Object.keys(associations(env))).toEqual(["full-send.vercel.app"]);
    expect(associationFor("full-send.tech", { FARCASTER_ASSOCIATION_FULL_SEND_TECH: "not json" })).toBeNull();
  });
  it("previews describe the canonical host", () => {
    expect(manifestFor("send-it-v2-x.vercel.app", {}).miniapp.homeUrl).toBe(publicConfig.homeUrl);
  });
});

describe("v3.29 links and embeds", () => {
  it("casts embed the signed mini app host; other URLs pass through", () => {
    expect(castUrl("https://full-send.tech/launch?k=send&v=1", "https://full-send.vercel.app")).toBe("https://full-send.vercel.app/launch?k=send&v=1");
    expect(castUrl("https://www.full-send.tech/r/abc", "https://full-send.vercel.app")).toBe("https://full-send.vercel.app/r/abc");
    expect(castUrl("https://example.com/x", "https://full-send.vercel.app")).toBe("https://example.com/x");
  });
  it("share sheet links use the canonical home, not the current deploy origin", () => {
    const s = src("src/features/app/components/share-sheet.tsx");
    expect(s).toMatch(/shareOrigin\(\)/);
    expect(s).not.toMatch(/window\.location\.origin/);
  });
  it("fc:miniapp launch actions use miniappUrl; OG images use the canonical home", () => {
    for (const f of ["src/app/launch/page.tsx", "src/app/r/[token]/page.tsx", "src/app/(app)/page.tsx"]) expect(src(f), f).toMatch(/miniappUrl/);
    const meta = src("src/neynar-farcaster-sdk/src/nextjs/get-farcaster-page-metadata.ts");
    expect(meta).toMatch(/const pagePath = `\$\{miniappUrl\}/);
    expect(meta).toMatch(/const ogImageUrlValue = `\$\{homeUrl\}/);
    expect(meta).toMatch(/alternates: \{ canonical/);
  });
  it("robots, sitemap and metadataBase point at the canonical home", () => {
    expect(src("src/app/robots.ts")).toMatch(/publicConfig\.homeUrl\}\/sitemap\.xml/);
    expect(src("src/app/sitemap.ts")).toMatch(/\/terms/);
    expect(src("src/app/layout.tsx")).toMatch(/metadataBase: new URL\(publicConfig\.homeUrl\)/);
  });
  it("no source file hard-codes full-send.vercel.app outside the domain config", () => {
    const { execSync } = require("node:child_process") as typeof import("node:child_process");
    const hits = execSync("grep -rl 'full-send.vercel.app' src || true").toString().trim().split("\n").filter(Boolean);
    expect(hits.sort()).toEqual(["src/config/domains.ts"]);
  });
  it("verify-live and smoke take the target host as an argument", () => {
    const v = src("scripts/verify-live.sh");
    expect(v).toMatch(/U=\$\{1:-\$\{U:-https:\/\/full-send\.tech\}\}/);
    expect(v).toMatch(/SMOKE_URL:-\$U/);
    expect(src("scripts/smoke-signin.mjs")).toMatch(/process\.argv\[2\] \|\| process\.env\.SMOKE_URL/);
  });
});
