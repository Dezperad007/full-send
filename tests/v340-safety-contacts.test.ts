import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assessRecipient, buildSafetyContext, isDustTransfer, recipientWarnings } from "@/features/app/lib/recipient-safety";
import { whatWillHappen } from "@/features/app/lib/what-happens";
import { allTags, contactsToDraft, parseLineLabel, parseTags, recentRecipients, sendAgainLines } from "@/features/app/lib/contacts-smart";
import { dataSchema, cleanRecord } from "@/features/app/lib/wallet-sync-schema";
import type { ActivityItem } from "@/features/app/lib/activity";
import type { AddressBookEntry, HistoryEntry, TokenAsset } from "@/features/app/lib/types";

const ME = "0x1111111111111111111111111111111111111111";
const MOM = "0xabcd1234567890abcdef1234567890abcdef9a8b";
const FAKE = "0xabcd00000000000000000000000000000000" + "9a8b";
const NEW = "0x9999999999999999999999999999999999999999";
const book: AddressBookEntry[] = [{ id: "m", label: "mom", address: MOM as `0x${string}`, createdAt: 1 }];
const act = (o: Partial<ActivityItem>): ActivityItem => ({ chainId: 8453, hash: "0xh", block: 1, ts: Date.now() - 86_400_000, dir: "in", token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", symbol: "USDC", decimals: 6, amount: "0", counterparty: FAKE, source: "rpc", ...o });
const hist = (to: string, label = "5 USDC → bob", extra: Partial<HistoryEntry["lines"][0]> = {}): HistoryEntry => ({ id: `h${to}${label}`, timestamp: 1000, mode: "send", account: ME as `0x${string}`, totalUsd: 5, summary: "x", batched: false, lines: [{ id: "l", label, chain: "base", status: "success", to: to as `0x${string}`, valueUsd: 5, ...extra }] });

describe("recipient safety (v3.40)", () => {
  it("first-time recipient is flagged; a recipient seen only ONCHAIN (outgoing) is not", () => {
    const none = buildSafetyContext({ history: [], book: [], activity: [] });
    expect(assessRecipient(NEW, none, ME).flags).toContain("new");
    const withChain = buildSafetyContext({ history: [], book: [], activity: [act({ dir: "out", counterparty: NEW, amount: "5000000" })] });
    const a = assessRecipient(NEW, withChain, ME);
    expect(a.flags).not.toContain("new");
    expect(withChain.origin.get(NEW)?.kind).toBe("onchain");
  });
  it("dust helper: zero and sub-$1 stable / tiny non-stable are dust, real amounts are not", () => {
    expect(isDustTransfer({ amount: "0", decimals: 6, symbol: "USDC" })).toBe(true);
    expect(isDustTransfer({ amount: "10000", decimals: 6, symbol: "USDC" })).toBe(true);
    expect(isDustTransfer({ amount: "5000000", decimals: 6, symbol: "USDC" })).toBe(false);
    expect(isDustTransfer({ amount: "1000", decimals: 18, symbol: "WETH" })).toBe(true);
    expect(isDustTransfer({ amount: "garbage", decimals: 6, symbol: "USDC" })).toBe(false);
  });
  it("look-alike of a CONTACT that also sent you dust = poisoning (alert, names the contact)", () => {
    const ctx = buildSafetyContext({ history: [], book, activity: [act({ counterparty: FAKE, amount: "0" })] });
    const a = assessRecipient(FAKE, ctx, ME);
    expect(a.flags).toContain("lookalike");
    expect(a.poisoning).toBe(true);
    const w = recipientWarnings(a, "0xAbCd…9a8b");
    expect(w.some((x) => x.level === "alert" && /poison/i.test(x.text) && /mom/.test(x.text))).toBe(true);
  });
  it("look-alike of an ONCHAIN-only or HISTORY address is caught too; dust older than the window is ignored", () => {
    const ctx = buildSafetyContext({ history: [hist(MOM)], book: [], activity: [act({ ts: Date.now() - 400 * 86_400_000 })] });
    const a = assessRecipient(FAKE, ctx, ME);
    expect(a.flags).toContain("lookalike");
    expect(a.poisoning).toBe(false);
    const c2 = buildSafetyContext({ history: [], book: [], activity: [act({ dir: "out", counterparty: MOM, amount: "7000000" })] });
    expect(assessRecipient(FAKE, c2, ME).flags).toContain("lookalike");
  });
  it("unknown address that sent dust gets a softer warn; real incoming payment is not dust", () => {
    const ctx = buildSafetyContext({ history: [], book, activity: [act({ counterparty: NEW, amount: "0" }), act({ counterparty: "0x2222222222222222222222222222222222222222", amount: "25000000" })] });
    expect(recipientWarnings(assessRecipient(NEW, ctx, ME), "x").some((w) => w.level === "warn")).toBe(true);
    expect(assessRecipient("0x2222222222222222222222222222222222222222", ctx, ME).sentYouDust).toBeFalsy();
  });
  it("warnings carry stable per-address keys (dismissible per send) and never gate: sending to yourself is silent", () => {
    const ctx = buildSafetyContext({ history: [], book, activity: [] });
    const w = recipientWarnings(assessRecipient(NEW, ctx, ME), "x");
    expect(w.every((x) => x.key.startsWith(NEW.toLowerCase()))).toBe(true);
    expect(recipientWarnings(assessRecipient(ME, ctx, ME), "me")).toEqual([]);
  });
  it("review no longer hard-gates on look-alikes: no okRisky checkbox, dismiss buttons present", () => {
    const s = readFileSync("src/features/app/components/flow.tsx", "utf8");
    expect(s).not.toMatch(/okRisky/);
    expect(s).toMatch(/Dismiss this warning/);
    expect(s).toMatch(/whatWillHappen/);
  });
});

const call = (kind: string, label: string, extra: object = {}) => ({ id: label, to: ME, label, kind, valueUsd: 5, ...extra }) as never;
describe("what will happen (send / batch / swap / bridge)", () => {
  const base = { chain: "base" as const, chainId: 8453 };
  it("single send", () => {
    const t = whatWillHappen({ mode: "send", batches: [{ ...base, calls: [call("transfer", "5 USDC → mom")] }], totalUsd: 5, signatures: 1 });
    expect(t).toMatch(/sending 5 USDC to mom/);
    expect(t).toMatch(/on Base/);
    expect(t).toMatch(/approve once/);
    expect(t).toMatch(/can't be undone/);
  });
  it("batch lists up to three then 'N more'", () => {
    const calls = ["a", "b", "c", "d", "e"].map((n) => call("transfer", `1 USDC → ${n}`));
    const t = whatWillHappen({ mode: "send", batches: [{ ...base, calls }], totalUsd: 5, signatures: 2 });
    expect(t).toMatch(/2 more/);
    expect(t).toMatch(/batch of 5/);
    expect(t).toMatch(/2 times/);
  });
  it("swap says what lands where; approvals are not described as payments", () => {
    const t = whatWillHappen({ mode: "swap", batches: [{ ...base, calls: [call("approve", "Approve exactly 5 USDC"), call("swap", "5 USDC → ETH")] }], totalUsd: 5 });
    expect(t).toMatch(/swapping 5 USDC into ETH/);
    expect(t).toMatch(/your own wallet/);
    expect(t).not.toMatch(/Approve exactly/);
  });
  it("bridge", () => {
    const t = whatWillHappen({ mode: "swap", batches: [{ ...base, calls: [call("bridge", "5 USDC → USDC on Arbitrum", { bridge: { fromChainId: 8453, toChainId: 42161, bridge: "x" } })] }], totalUsd: 5 });
    expect(t).toMatch(/moving 5 USDC/);
    expect(t).toMatch(/Arbitrum/);
  });
  it("cross-chain send mentions the bridge hop", () => {
    const t = whatWillHappen({ mode: "send", batches: [{ ...base, calls: [call("bridge", "5 USDC → mom on Arbitrum (USDC)")] }], totalUsd: 5 });
    expect(t).toMatch(/bridged/);
  });
});

const asset = (o: Partial<TokenAsset>): TokenAsset => ({ id: "base:usdc", chain: "base", chainId: 8453, symbol: "USDC", name: "USD Coin", decimals: 6, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", isNative: false, priceUsd: 1, balanceNum: 100, rawBalance: "100000000", valueUsd: 100, logoUrl: null, ...o }) as TokenAsset;
describe("smarter contacts", () => {
  it("tags parse to short unique lowercase", () => {
    expect(parseTags("Family, rent #Work, family")).toEqual(["family", "rent", "work"]);
    expect(parseTags("a".repeat(40))[0]).toHaveLength(24);
    expect(parseTags(Array.from({ length: 20 }, (_, i) => `t${i}`).join(","))).toHaveLength(8);
    expect(allTags([{ ...book[0], tags: ["z", "a"] }, { ...book[0], id: "x", tags: ["a"] }])).toEqual(["a", "z"]);
  });
  it("defaults prefill a draft only when EVERY selected contact has a held default; otherwise recipients only", () => {
    const usdc = asset({});
    const c1: AddressBookEntry = { ...book[0], defaultChainId: 8453, defaultToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", defaultSymbol: "USDC", defaultAmount: "10" };
    const c2: AddressBookEntry = { id: "b", label: "bob", address: NEW as `0x${string}`, createdAt: 2 };
    const one = contactsToDraft([c1, c2], ["m"], [usdc]);
    expect(one.lines?.[0]).toMatchObject({ amount: "10", recipient: { label: "mom" } });
    const both = contactsToDraft([c1, c2], ["m", "b"], [usdc]);
    expect(both.lines).toBeNull();
    expect(both.recipients).toHaveLength(2);
    expect(contactsToDraft([c1], ["m"], []).lines).toBeNull(); // coin not held anymore
  });
  it("recent recipients: newest first, successful sends only, contact names win, self and demo excluded", () => {
    const h = [hist(MOM, "5 USDC → whoever"), { ...hist(NEW, "2 USDC → bob"), timestamp: 5000 }, { ...hist(ME, "1 USDC → me"), timestamp: 9000 }, { ...hist("0x3333333333333333333333333333333333333333"), demo: true, timestamp: 9999 }];
    const r = recentRecipients(h as HistoryEntry[], book, ME);
    expect(r.map((x) => x.label)).toEqual(["bob", "mom"]);
    expect(r[1].contactId).toBe("m");
  });
  it("send again rebuilds same-coin same-amount lines, skips bridged / unknown coins", () => {
    expect(parseLineLabel("5.5 USDC → mom")).toEqual({ amount: "5.5", symbol: "USDC", who: "mom" });
    expect(parseLineLabel("5 USDC → mom on Arbitrum (USDC)")?.who).toBe("mom");
    const h = hist(MOM, "5 USDC → mom");
    const ok = sendAgainLines(h, [asset({})], book);
    expect(ok.lines[0]).toMatchObject({ amount: "5", recipient: { address: MOM, label: "mom", source: "addressBook" } });
    expect(sendAgainLines(h, [], book)).toMatchObject({ lines: [], skipped: 1 });
    expect(sendAgainLines(hist(MOM, "5 USDC → mom", { bridge: { fromChainId: 1, toChainId: 2, bridge: null } }), [asset({})], book).lines).toEqual([]);
    expect(sendAgainLines({ ...h, mode: "swap" }, [asset({})], book).lines).toEqual([]);
  });
  it("new contact fields survive the sync schema (and junk is rejected)", () => {
    const c = { id: "m", label: "mom", address: MOM, createdAt: 1, tags: ["family"], defaultChainId: 8453, defaultToken: null, defaultSymbol: "ETH", defaultAmount: "0.01", fid: 3 };
    const r = cleanRecord({ kind: "contact", id: "m", u: 5, data: c }, ME, 10);
    expect(typeof r).toBe("object");
    expect((r as { data: Record<string, unknown> }).data).toMatchObject({ tags: ["family"], defaultAmount: "0.01", fid: 3 });
    expect(typeof cleanRecord({ kind: "contact", id: "m", u: 5, data: { ...c, defaultAmount: "1e9" } }, ME, 10)).toBe("string");
    expect(dataSchema("contact", ME).safeParse({ ...c, tags: Array(9).fill("x") }).success).toBe(false);
  });
});

describe("farcaster follows import is keyless and guarded", () => {
  it("route is rate limited, uses the public API, never a key", () => {
    const route = readFileSync("src/app/api/fc/following/route.ts", "utf8");
    const lib = readFileSync("src/lib/server/farcaster-following.ts", "utf8");
    expect(route).toMatch(/guard\(req, "fc-following"/);
    expect(lib).toMatch(/api\.farcaster\.xyz/);
    expect(lib).not.toMatch(/neynar|api[-_]?key/i);
  });
});
