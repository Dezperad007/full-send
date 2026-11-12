import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = vi.hoisted(() => {
  const s = "test-session-secret-0123456789abcdef";
  process.env.SESSION_SECRET = s;
  return s;
});

import { exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import { _setLinkVerifiers, authorizeLink, verifyPrivyJwt, verifyQuickAuthJwt, walletsFromPrivyUser, type LinkVerifiers } from "@/lib/server/link-auth";
import { _resetRateLimits } from "@/lib/server/guard";
import { readSession } from "@/lib/server/session";
import { memoryWalletDataStore, _setWalletDataStore } from "@/lib/server/wallet-data-store";
import { POST as link } from "@/app/api/auth/link/route";
import { GET as syncGet, POST as syncPost } from "@/app/api/sync/route";

const W1 = "0x659393e9bfc4c1bf723573604dae1a744073c700"; // Alice's embedded wallet
const W2 = "0x2222222222222222222222222222222222222222"; // Alice's linked external wallet
const BOB = "0x1111111111111111111111111111111111111111";
const FC_A = "0x3333333333333333333333333333333333333333";
const APP = "app_test_123";
const now = 1_800_000_000_000;

// A fake Privy: tokens "alice-token" / "bob-token" resolve to users with linked wallets; anything else is invalid.
const fake: LinkVerifiers = {
  async privy(t) {
    if (t === "alice-token-aaaaaaaaaaaaaaaaaaaa") return { subject: "did:privy:alice", wallets: [W1, W2] };
    if (t === "bob-token-bbbbbbbbbbbbbbbbbbbbbb") return { subject: "did:privy:bob", wallets: [BOB] };
    return null;
  },
  async farcaster(t, domain) {
    return t === "fc-token-for-fid-1-xxxxxxxxxxxx" && domain === "full-send.tech" ? { subject: "fid:1", wallets: [FC_A] } : null;
  },
};

const req = (url: string, init: RequestInit & { token?: string } = {}) => new Request(url, { ...init, headers: { "content-type": "application/json", "x-forwarded-host": "full-send.tech", origin: "https://full-send.tech", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...init.headers } });
const postLink = (b: unknown) => link(req("https://full-send.tech/api/auth/link", { method: "POST", body: JSON.stringify(b) }));

beforeEach(() => { _resetRateLimits(); _setLinkVerifiers(fake); _setWalletDataStore(memoryWalletDataStore()); });

describe("silent sign-in: the proof decides which wallets you can open", () => {
  it("a verified Privy user gets a session for their own linked wallets (embedded and external) — no signature", async () => {
    for (const w of [W1, W2.toUpperCase().replace("0X", "0x")]) {
      const r = await postLink({ kind: "privy", token: "alice-token-aaaaaaaaaaaaaaaaaaaa", address: w });
      expect(r.status).toBe(200);
      const j = await r.json();
      expect(j.address).toBe(w.toLowerCase());
      expect(readSession(SECRET, j.token)).toBe(w.toLowerCase());
    }
  });
  it("NEGATIVE: another user's wallet is refused (403) and no token is issued", async () => {
    const r = await postLink({ kind: "privy", token: "alice-token-aaaaaaaaaaaaaaaaaaaa", address: BOB });
    expect(r.status).toBe(403);
    expect((await r.json()).token).toBeUndefined();
    const r2 = await postLink({ kind: "privy", token: "bob-token-bbbbbbbbbbbbbbbbbbbbbb", address: W1 });
    expect(r2.status).toBe(403);
  });
  it("NEGATIVE: a forged / unknown / empty token is refused (401)", async () => {
    expect((await postLink({ kind: "privy", token: "forged-token-cccccccccccccccccc", address: W1 })).status).toBe(401);
    expect((await postLink({ kind: "farcaster", token: "alice-token-aaaaaaaaaaaaaaaaaaaa", address: W1 })).status).toBe(401);
    expect((await postLink({ kind: "privy", token: "", address: W1 })).status).toBe(400);
    expect((await postLink({ kind: "privy", token: "alice-token-aaaaaaaaaaaaaaaaaaaa", address: "nope" })).status).toBe(400);
    expect((await postLink({})).status).toBe(400);
  });
  it("Farcaster Quick Auth: the FID's verified wallet gets a session, others don't, and the token is bound to THIS host", async () => {
    expect((await postLink({ kind: "farcaster", token: "fc-token-for-fid-1-xxxxxxxxxxxx", address: FC_A })).status).toBe(200);
    expect((await postLink({ kind: "farcaster", token: "fc-token-for-fid-1-xxxxxxxxxxxx", address: W1 })).status).toBe(403);
    const other = link(req("https://full-send.tech/api/auth/link", { method: "POST", headers: { "x-forwarded-host": "evil.example", origin: "https://evil.example" }, body: JSON.stringify({ kind: "farcaster", token: "fc-token-for-fid-1-xxxxxxxxxxxx", address: FC_A }) }));
    expect((await other).status).toBe(401);
  });
  it("NEGATIVE end to end: Alice's silent session reads/writes only Alice's rows; Bob's rows stay out of reach both ways", async () => {
    const tok = async (t: string, a: string) => (await (await postLink({ kind: "privy", token: t, address: a })).json()).token as string;
    const alice = await tok("alice-token-aaaaaaaaaaaaaaaaaaaa", W1);
    const bob = await tok("bob-token-bbbbbbbbbbbbbbbbbbbbbb", BOB);
    const rec = (id: string, label: string) => ({ kind: "contact", id, u: Date.now(), data: { id, label, address: BOB, createdAt: Date.now() } });
    const put = (token: string, records: unknown[]) => syncPost(req("https://full-send.tech/api/sync", { method: "POST", token, body: JSON.stringify({ records }) }));
    expect((await put(alice, [rec("c1", "alice-contact")])).status).toBe(200);
    expect((await put(bob, [rec("c1", "bob-contact")])).status).toBe(200);
    const a = await (await syncGet(req("https://full-send.tech/api/sync", { token: alice }))).json();
    const b = await (await syncGet(req("https://full-send.tech/api/sync", { token: bob }))).json();
    expect(a.records.map((r: { data: { label: string } }) => r.data.label)).toEqual(["alice-contact"]);
    expect(b.records.map((r: { data: { label: string } }) => r.data.label)).toEqual(["bob-contact"]);
    // a body-supplied owner is ignored; Alice can't plant history naming Bob
    const evil = await (await put(alice, [{ kind: "history", id: "h9", u: Date.now(), data: { id: "h9", timestamp: Date.now() - 1, mode: "send", account: BOB, lines: [], totalUsd: 0, summary: "x", batched: false } }])).json();
    expect(evil.rejectedCount).toBe(1);
    expect((await syncGet(req("https://full-send.tech/api/sync"))).status).toBe(401);
  });
  it("authorizeLink never trusts the requested address on its own", async () => {
    expect((await authorizeLink({ kind: "privy", token: "alice-token-aaaaaaaaaaaaaaaaaaaa", address: BOB, domain: "x" })).ok).toBe(false);
    const ok = await authorizeLink({ kind: "privy", token: "alice-token-aaaaaaaaaaaaaaaaaaaa", address: W2, domain: "x" });
    expect(ok).toMatchObject({ ok: true, address: W2, wallets: 2 });
  });
});

describe("real JWT verification (local ES256 key standing in for Privy's JWKS)", () => {
  let keys: JWTVerifyGetKey, signer: CryptoKey, wrong: CryptoKey;
  beforeEach(async () => {
    const a = await generateKeyPair("ES256"), b = await generateKeyPair("ES256");
    signer = a.privateKey as CryptoKey; wrong = b.privateKey as CryptoKey;
    const jwk = { ...(await exportJWK(a.publicKey)), alg: "ES256", use: "sig" };
    keys = (async () => (await import("jose")).importJWK(jwk, "ES256")) as unknown as JWTVerifyGetKey;
  });
  const mint = (o: { key?: CryptoKey; iss?: string; aud?: string; sub?: string; exp?: number; alg?: string }) =>
    new SignJWT({}).setProtectedHeader({ alg: o.alg ?? "ES256", typ: "JWT" }).setIssuer(o.iss ?? "privy.io").setAudience(o.aud ?? APP).setSubject(o.sub ?? "did:privy:alice")
      .setIssuedAt().setExpirationTime(o.exp ?? Math.floor(Date.now() / 1000) + 3600).sign(o.key ?? signer);
  it("accepts a good token and returns the Privy user id", async () => {
    expect(await verifyPrivyJwt(await mint({}), APP, keys)).toEqual({ userId: "did:privy:alice" });
  });
  it("rejects wrong app, wrong issuer, expired, wrong signing key, tampered, and non-Privy subjects", async () => {
    expect(await verifyPrivyJwt(await mint({ aud: "other_app" }), APP, keys)).toBeNull();
    expect(await verifyPrivyJwt(await mint({ iss: "evil.io" }), APP, keys)).toBeNull();
    expect(await verifyPrivyJwt(await mint({ exp: Math.floor(Date.now() / 1000) - 10 }), APP, keys)).toBeNull();
    expect(await verifyPrivyJwt(await mint({ key: wrong }), APP, keys)).toBeNull();
    expect(await verifyPrivyJwt(await mint({ sub: "alice" }), APP, keys)).toBeNull();
    const good = await mint({});
    const [h, p, s] = good.split(".");
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: "did:privy:bob" })).toString("base64url")}.${s}`;
    expect(await verifyPrivyJwt(forged, APP, keys)).toBeNull();
    expect(await verifyPrivyJwt("not.a.jwt", APP, keys)).toBeNull();
    expect(await verifyPrivyJwt(good, "", keys)).toBeNull();
  });
  it("Quick Auth: audience must be the host, subject must be a FID", async () => {
    const qa = (o: { aud?: string; sub?: string }) => new SignJWT({}).setProtectedHeader({ alg: "ES256" }).setIssuer("https://auth.farcaster.xyz").setAudience(o.aud ?? "full-send.tech").setSubject(o.sub ?? "12345").setIssuedAt().setExpirationTime("1h").sign(signer);
    expect(await verifyQuickAuthJwt(await qa({}), "full-send.tech", keys)).toEqual({ fid: 12345 });
    expect(await verifyQuickAuthJwt(await qa({}), "evil.example", keys)).toBeNull();
    expect(await verifyQuickAuthJwt(await qa({ sub: "abc" }), "full-send.tech", keys)).toBeNull();
  });
});

describe("wallets on a Privy user", () => {
  it("collects EVM embedded/linked/smart wallets, ignores Solana, emails and frozen users", () => {
    const u = { linked_accounts: [
      { type: "wallet", address: W1, chain_type: "ethereum" }, { type: "wallet", address: W2.toUpperCase().replace("0X", "0x"), chain_type: "ethereum" },
      { type: "smart_wallet", address: BOB }, { type: "wallet", address: "So11111111111111111111111111111111111111112", chain_type: "solana" },
      { type: "email", address: "a@b.co" }, { type: "wallet", address: "0xnothex", chain_type: "ethereum" } ] };
    expect(walletsFromPrivyUser(u).sort()).toEqual([W1, W2, BOB].sort());
    expect(walletsFromPrivyUser({ ...u, frozen_at: 1700000000 })).toEqual([]);
    expect(walletsFromPrivyUser(null)).toEqual([]);
    expect(walletsFromPrivyUser({})).toEqual([]);
  });
});
