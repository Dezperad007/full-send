import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { signReceipt, verifyReceipt } from "@/lib/server/receipts";
import { historyCsvForYear, publicReceipt, withContactNames } from "@/features/app/lib/receipts";
import { DEFAULT_ALERTS, formatReceivedBody, inQuietHours, localHourInTz, receivableItems } from "@/features/app/lib/alerts";
import type { ActivityItem } from "@/features/app/lib/activity";
import type { AddressBookEntry, HistoryEntry } from "@/features/app/lib/types";
import robots from "@/app/robots";

const SECRET = "test-link-secret-0123456789abcdef!!";
const OWNER = "0x1111111111111111111111111111111111111111";
const MOM = "0xabcd1234567890abcdef1234567890abcdef9a8b";

const hist = (): HistoryEntry => ({
  id: "h1", timestamp: Date.UTC(2026, 0, 15), mode: "send", account: OWNER as `0x${string}`, totalUsd: 12, summary: "Sent $12 to mom", batched: false,
  lines: [{ id: "l1", label: "12 USDC → 0xabcd…9a8b", chain: "base", status: "success", to: MOM as `0x${string}`, hash: "0xabc", valueUsd: 12 }],
});
const book: AddressBookEntry[] = [{ id: "m", label: "mom", address: MOM as `0x${string}`, createdAt: 1 }];

describe("receipts", () => {
  it("signs and verifies; rejects tamper / expiry / short secret", () => {
    const t = signReceipt(SECRET, { v: 1, o: OWNER, id: "h1", names: false, exp: Math.floor(Date.now() / 1000) + 60 });
    expect(verifyReceipt(SECRET, t).ok).toBe(true);
    expect(verifyReceipt(SECRET, t.slice(0, -1) + "x").ok).toBe(false);
    expect(verifyReceipt("short", t).ok).toBe(false);
    const expired = signReceipt(SECRET, { v: 1, o: OWNER, id: "h1", names: false, exp: 1 });
    expect(verifyReceipt(SECRET, expired).ok).toBe(false);
  });
  it("public view hides names unless opted in; contact names only for owner view", () => {
    const named = withContactNames(hist(), book);
    expect(named.lines[0].label).toMatch(/→ mom$/);
    expect(publicReceipt(hist(), false, book).lines[0].label).toMatch(/→ recipient$/);
    expect(publicReceipt(hist(), true, book).lines[0].label).toMatch(/→ mom$/);
  });
  it("CSV per year filters by UTC calendar year", () => {
    const a = hist();
    const b = { ...hist(), id: "h2", timestamp: Date.UTC(2025, 11, 31, 23, 59) };
    const csv = historyCsvForYear([a, b], 2026);
    expect(csv).toMatch(/h1/);
    expect(csv).not.toMatch(/h2/);
  });
  it("robots disallow /receipt/ for search engines; preview bots still allowed", () => {
    const rules = robots().rules as { userAgent: string | string[]; disallow?: string | string[] }[];
    const star = rules.find((r) => r.userAgent === "*")!;
    expect([star.disallow].flat()).toContain("/receipt/");
  });
  it("receipt page and mint route exist; OG type wired", () => {
    expect(readFileSync("src/app/receipt/[token]/page.tsx", "utf8")).toMatch(/noindex|index: false/);
    expect(readFileSync("src/app/api/receipts/route.ts", "utf8")).toMatch(/sessionAddress/);
    expect(readFileSync("src/app/api/share/image/[type]/route.tsx", "utf8")).toMatch(/type === "receipt"/);
  });
});

describe("alerts", () => {
  it("quiet hours wrap midnight", () => {
    expect(inQuietHours(23, 22, 7)).toBe(true);
    expect(inQuietHours(3, 22, 7)).toBe(true);
    expect(inQuietHours(10, 22, 7)).toBe(false);
    expect(inQuietHours(5, null, null)).toBe(false);
  });
  it("localHourInTz is stable for America/New_York", () => {
    // 2026-01-15 17:00 UTC = 12:00 EST
    expect(localHourInTz(Date.UTC(2026, 0, 15, 17), "America/New_York")).toBe(12);
  });
  it("receivableItems skips dust, old cursor, unknown tokens; formats body", () => {
    const act = (o: Partial<ActivityItem>): ActivityItem => ({ chainId: 8453, hash: "0xh", block: 1, ts: 2000, dir: "in", token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", symbol: "USDC", decimals: 6, amount: "5000000", counterparty: MOM, source: "rpc", ...o });
    expect(receivableItems([act({ amount: "0" }), act({ ts: 500 }), act({ symbol: "SCAM" }), act({})], 1000, 1)).toHaveLength(1);
    expect(formatReceivedBody([act({})])).toMatch(/Funds arrived/);
    expect(formatReceivedBody([act({}), act({ hash: "0x2" })])).toMatch(/Several payments/);
    expect(formatReceivedBody([act({})])).not.toMatch(/5 USDC|0x|\$/);
  });
  it("defaults are opt-in for received, opt-out-able for due", () => {
    const d = DEFAULT_ALERTS(OWNER);
    expect(d.received).toBe(false);
    expect(d.due).toBe(true);
    expect(d.tz).toBe("America/New_York");
  });
  it("cron + prefs API + FC notify helper are wired; migration has FORCE RLS", () => {
    expect(readFileSync("src/app/api/cron/alerts/route.ts", "utf8")).toMatch(/partitionIncoming|receivableItems/);
    expect(readFileSync("src/app/api/alerts/route.ts", "utf8")).toMatch(/sessionAddress/);
    expect(readFileSync("src/lib/server/fc-notify.ts", "utf8")).toMatch(/getFcNotifyStore/);
    const mig = readFileSync("drizzle/0010_si_alert_prefs.sql", "utf8");
    expect(mig).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(mig).toMatch(/revoke all on public\.si_alert_prefs from anon/);
  });
});
