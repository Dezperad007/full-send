import { afterEach, describe, expect, it, vi } from "vitest";

const SECRET = vi.hoisted(() => {
  const s = "test-link-secret-0123456789abcdef-xyz";
  process.env.LINK_SECRET = s;
  return s;
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/chain-client", async () => {
  const { verifyMessage } = await import("viem");
  return { serverClient: () => ({ verifyMessage }) };
});

import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildLinkPayload, payLinkLine } from "@/features/app/components/request-links";
import { linkMessage, sanitizeMemo, type LinkPayload } from "@/features/app/lib/links";
import { signLink, verifyLink } from "@/lib/server/links";
import { _resetRateLimits } from "@/lib/server/guard";
import type { TokenAsset } from "@/features/app/lib/types";

afterEach(() => _resetRateLimits());

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const opt = { key: "k", chainId: 8453, token: USDC as `0x${string}`, sym: "USDC", dec: 6 };
const acct = privateKeyToAccount(generatePrivateKey()); // throwaway, never funded
type In = Parameters<typeof buildLinkPayload>[0];
const payload = (o: Partial<In> = {}) => buildLinkPayload({ kind: "request", to: acct.address, opt, amount: "25", people: 2, memo: "pizza", days: 7, ...o }) as LinkPayload;

describe("link tokens", () => {
  it("round-trips and rejects tampering/expiry/wrong key", () => {
    const p = payload();
    const t = signLink(SECRET, p);
    expect(verifyLink(SECRET, t)).toEqual({ ok: true, payload: p });
    const [body, mac] = t.split(".");
    const evil = Buffer.from(JSON.stringify({ ...p, to: "0x000000000000000000000000000000000000dEaD" })).toString("base64url");
    expect(verifyLink(SECRET, `${evil}.${mac}`)).toMatchObject({ ok: false, reason: "tampered" });
    expect(verifyLink(SECRET, `${body}.${"A".repeat(43)}`)).toMatchObject({ ok: false, reason: "tampered" });
    expect(verifyLink("another-secret-0123456789abcdef-xyz", t)).toMatchObject({ ok: false, reason: "tampered" });
    expect(verifyLink(SECRET, t, p.exp + 1)).toMatchObject({ ok: false, reason: "expired" });
    expect(verifyLink(SECRET, "garbage")).toMatchObject({ ok: false, reason: "malformed" });
    expect(verifyLink("short", t)).toMatchObject({ ok: false, reason: "disabled" });
  });
  it("splits evenly in base units and caps head count", () => {
    expect(payload({ kind: "split", amount: "90", people: 3 }).amt).toBe("30000000");
    expect(payload({ kind: "split", amount: "10", people: 3 }).amt).toBe("3333333");
    expect(buildLinkPayload({ kind: "split", to: acct.address, opt, amount: "10", people: 51, memo: "", days: 7 })).toBeTypeOf("string");
    expect(buildLinkPayload({ kind: "request", to: acct.address, opt, amount: "0", people: 2, memo: "", days: 7 })).toBeTypeOf("string");
  });
  it("strips links and hidden characters from memos", () => {
    expect(sanitizeMemo("claim at https://evil.xyz/x now")).toBe("claim at [link removed] now");
    expect(sanitizeMemo("visit evil.com")).toBe("visit [link removed]");
    expect(sanitizeMemo("abc\u202Edef\u200b")).toBe("abcdef");
  });
  it("prefills a reviewed line only for an asset the payer holds; never to self", () => {
    const a: TokenAsset = { id: "base:usdc", chain: "base", chainId: 8453, name: "USD Coin", symbol: "USDC", decimals: 6, rawBalance: "1", balance: "1", balanceNum: 1, priceUsd: 1, valueUsd: 1, contractAddress: USDC, logoUrl: null, isNative: false };
    const me = "0x1111111111111111111111111111111111111111" as const;
    const l = payLinkLine(payload(), me, [a]);
    expect(l).toMatchObject({ amount: "25", recipient: { address: acct.address } });
    expect(payLinkLine(payload(), acct.address, [a])).toBeTypeOf("string");
    expect(payLinkLine(payload(), me, [])).toBeTypeOf("string");
  });
});

describe("links API", async () => {
  const { POST } = await import("@/app/api/links/route");
  const { GET } = await import("@/app/api/links/verify/route");
  const req = (body: unknown) => new Request("https://app.test/api/links", { method: "POST", headers: { host: "app.test", "content-type": "application/json", "x-real-ip": Math.random().toString() }, body: JSON.stringify(body) });

  it("mints only with the payee's signature, then verifies", async () => {
    const p = payload();
    const signature = await acct.signMessage({ message: linkMessage(p) });
    const r = await POST(req({ payload: p, signature }));
    expect(r.status).toBe(200);
    const { token, url } = await r.json();
    expect(url).toContain(`/r/${token}`);
    const v = await GET(new Request(`https://app.test/api/links/verify?t=${token}`, { headers: { host: "app.test" } }));
    expect((await v.json()).payload).toEqual(p);
  });
  it("rejects a signature from someone else (payee spoofing)", async () => {
    const other = privateKeyToAccount(generatePrivateKey());
    const p = payload();
    expect((await POST(req({ payload: p, signature: await other.signMessage({ message: linkMessage(p) }) }))).status).toBe(401);
  });
  it("rejects memos with links, bad expiry, split without count", async () => {
    const sign = async (p: LinkPayload) => POST(req({ payload: p, signature: await acct.signMessage({ message: linkMessage(p) }) }));
    expect((await sign({ ...payload(), memo: "go to evil.com" })).status).toBe(400);
    expect((await sign({ ...payload(), exp: payload().iat + 90 * 86400 })).status).toBe(400);
    expect((await sign({ ...payload(), k: "split", n: null })).status).toBe(400);
  });
});
