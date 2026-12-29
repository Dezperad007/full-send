import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
vi.mock("server-only", () => ({}));

import { allPushCopySamples, notificationHasSensitiveText, PUSH_COPY } from "@/features/app/lib/push-messages";
import { formatReceivedBody } from "@/features/app/lib/alerts";
import { absoluteTargetUrl, parseFcNotifyResponse, notifyFid, tokensOf } from "@/lib/server/fc-notify";
import { memoryFcNotifyStore, _setFcNotifyStore } from "@/lib/server/fc-webhook";
import { dcaMessageFor, autoSendMessageFor, matchCowOrder, tickCowPlans } from "@/lib/server/dca-notify";
import { memoryDcaStore } from "@/lib/server/dca-store";
import { memoryMarkStore, takeMark, takeOnce, _setMarkStore } from "@/lib/server/alert-marks";
import { memoryAlertStore, _setAlertStore } from "@/lib/server/alerts";
import { memoryPushStore, _setPushStore } from "@/lib/server/push";
import type { ActivityItem } from "@/features/app/lib/activity";

const OWNER = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("notification text never leaks amounts or addresses", () => {
  it("every built-in title and body is clean", () => {
    for (const m of allPushCopySamples()) {
      expect(notificationHasSensitiveText(m.title), m.title).toBe(false);
      expect(notificationHasSensitiveText(m.body), m.body).toBe(false);
      expect(m.title + m.body).not.toMatch(/0x[0-9a-fA-F]{6,}/);
    }
  });
  it("flags digits-with-token-symbols, dollar amounts, and addresses", () => {
    expect(notificationHasSensitiveText("You received 12.5 USDC")).toBe(true);
    expect(notificationHasSensitiveText("Paid $20")).toBe(true);
    expect(notificationHasSensitiveText("From 0x833589fcd6edb6e08f4c7c32d4f71b54bda02913")).toBe(true);
    expect(notificationHasSensitiveText("3 scheduled payments are ready.")).toBe(false);
  });
  it("received-funds copy stays generic", () => {
    const act = { chainId: 8453, hash: "0x1", block: 1, ts: 2, dir: "in" as const, token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", symbol: "USDC", decimals: 6, amount: "12500000", counterparty: OWNER, source: "rpc" as const } satisfies ActivityItem;
    expect(formatReceivedBody([act])).not.toMatch(/12\.5|USDC|0x|\$/);
  });
});

describe("fc-notify absolute URL and per-token results", () => {
  it("builds an absolute canonical target URL", () => {
    expect(absoluteTargetUrl("/?tab=scheduled")).toMatch(/^https:\/\/full-send\.tech\/\?tab=scheduled$/);
    expect(absoluteTargetUrl("https://evil.example/x")).toBe("https://full-send.tech/");
  });
  it("does not count a bare 200 as a send", () => {
    expect(parseFcNotifyResponse(true, {})).toEqual({ successful: 0, invalid: 0, rateLimited: 0 });
    expect(parseFcNotifyResponse(true, { successfulTokens: ["a"], invalidTokens: ["b"], rateLimitedTokens: [] }).successful).toBe(1);
    expect(tokensOf({ invalidTokens: ["tok"] }, "invalidTokens")).toEqual(["tok"]);
  });
  it("posts an absolute URL, counts real successes, and deletes invalid tokens", async () => {
    const store = memoryFcNotifyStore();
    await store.save(9, "0x" + "11".repeat(32), "https://client.example/notify", "good");
    await store.save(9, "0x" + "22".repeat(32), "https://client.example/notify", "bad");
    _setFcNotifyStore(store);
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      const token = body.tokens[0];
      return { ok: true, json: async () => token === "good" ? { successfulTokens: ["good"], invalidTokens: [], rateLimitedTokens: [] } : { successfulTokens: [], invalidTokens: ["bad"], rateLimitedTokens: [] } };
    });
    const n = await notifyFid(9, "Payment due", "A scheduled payment is ready.", "/?tab=scheduled");
    expect(n).toBe(1);
    expect((bodies[0] as { targetUrl: string }).targetUrl).toBe("https://full-send.tech/?tab=scheduled");
    expect((await store.list(9)).map((t) => t.token)).toEqual(["good"]);
    _setFcNotifyStore(null);
    vi.unstubAllGlobals();
  });
});

describe("service worker visible-window behaviour", () => {
  async function runPush(opts: { visible: boolean; kind?: string }) {
    const shown: unknown[] = [];
    const posted: unknown[] = [];
    const listeners: Record<string, (e: unknown) => void> = {};
    const client = {
      focused: opts.visible, visibilityState: opts.visible ? "visible" : "hidden",
      postMessage: (m: unknown) => posted.push(m),
    };
    const selfObj: Record<string, unknown> = {
      location: { origin: "https://full-send.tech" },
      clients: { matchAll: async () => [client], claim: async () => undefined },
      registration: { showNotification: async (...a: unknown[]) => { shown.push(a); } },
      addEventListener: (n: string, f: (e: unknown) => void) => { listeners[n] = f; },
      skipWaiting: async () => undefined,
    };
    const ctx = { self: selfObj, caches: { open: async () => ({ addAll: async () => undefined }), keys: async () => [], match: async () => undefined, delete: async () => undefined }, URL, Promise, console };
    vm.runInNewContext(readFileSync("public/sw.js", "utf8"), ctx);
    let waited: Promise<unknown> = Promise.resolve();
    listeners.push!({ data: { json: () => ({ title: "Full Send · alerts are on", body: "Sample", url: "/", tag: opts.kind === "test" ? "fs-test" : "fs-due", kind: opts.kind ?? "due" }) }, waitUntil: (p: Promise<unknown>) => { waited = p; } });
    await waited;
    return { shown, posted };
  }
  it("posts an in-app banner when a tab is visible, and still shows the sample", async () => {
    const vis = await runPush({ visible: true, kind: "due" });
    expect(vis.posted).toHaveLength(1);
    expect(vis.shown).toHaveLength(0);
    const test = await runPush({ visible: true, kind: "test" });
    expect(test.shown).toHaveLength(1);
    const hidden = await runPush({ visible: false, kind: "due" });
    expect(hidden.shown).toHaveLength(1);
  });
});

describe("new trigger mapping and rate limits", () => {
  it("maps Fast DCA and Auto-send outcomes to generic copy", () => {
    expect(dcaMessageFor({ id: "1", owner: OWNER, outcome: "failed", error: "Quote failed" })?.title).toMatch(/failed/);
    expect(dcaMessageFor({ id: "1", owner: OWNER, outcome: "done", error: "Plan spend cap reached" })?.title).toMatch(/cap/);
    expect(dcaMessageFor({ id: "1", owner: OWNER, outcome: "executed" })?.body).toMatch(/new buys/);
    expect(autoSendMessageFor({ id: "1", owner: OWNER, outcome: "failed", error: "Send failed" })?.title).toMatch(/failed/);
    expect(autoSendMessageFor({ id: "1", owner: OWNER, outcome: "done", error: "Total spending cap reached." })?.title).toMatch(/cap/);
  });
  it("rate-limits DCA digests to once per hour and waiting nudges to once", async () => {
    const m = memoryMarkStore();
    expect(await takeMark(m, OWNER, "dca-digest", "p1", 1_000, 3_600_000)).toBe(true);
    expect(await takeMark(m, OWNER, "dca-digest", "p1", 1_000 + 10_000, 3_600_000)).toBe(false);
    expect(await takeMark(m, OWNER, "dca-digest", "p1", 1_000 + 3_600_000, 3_600_000)).toBe(true);
    expect(await takeOnce(m, OWNER, "wait", "s1", 5)).toBe(true);
    expect(await takeOnce(m, OWNER, "wait", "s1", 6)).toBe(false);
  });
  it("matches a CoW order by hash and notifies on completion", async () => {
    expect(matchCowOrder({ cowOrderHash: "0xabc", owner: OWNER }, [{ hash: "0xabc", status: "Active", executedParts: 1 }])?.hash).toBe("0xabc");
    const store = memoryDcaStore();
    await store.insert({
      id: "11111111-1111-4111-8111-111111111111", owner: OWNER, engine: "cow", label: "", chainId: 8453,
      sellToken: "0x1", sellSymbol: "USDC", sellDecimals: 6, buyToken: "0x2", buySymbol: "WETH", buyDecimals: 18,
      amount: "1", freq: "1h", maxRuns: 2, capAmount: "2", slippageBps: 50, expiresAt: Date.now() + 86400_000, nextRunAt: Date.now(),
      cowOrderHash: "0xabc",
    });
    _setAlertStore(memoryAlertStore());
    _setPushStore(memoryPushStore());
    _setMarkStore(memoryMarkStore());
    const r = await tickCowPlans(store, Date.now(), async () => [{ hash: "0xabc", status: "Completed", executedParts: 2, totalParts: 2 }]);
    expect(r.checked).toBe(1);
    expect((await store.get("11111111-1111-4111-8111-111111111111"))?.status).toBe("done");
    _setAlertStore(null); _setPushStore(null); _setMarkStore(null);
  });
});

describe("wiring", () => {
  it("alerts UI reads the test result and settings expose a test button", () => {
    const ui = readFileSync("src/features/app/components/push-toggle.tsx", "utf8");
    expect(ui).toMatch(/Sample sent/);
    expect(ui).toMatch(/Send a test alert/);
    expect(ui).toMatch(/DENIED_HELP/);
    expect(readFileSync("src/features/app/components/alert-prefs.tsx", "utf8")).toMatch(/Payments/);
    expect(readFileSync("src/lib/server/fc-notify.ts", "utf8")).toMatch(/absoluteTargetUrl/);
    expect(readFileSync("drizzle/0022_si_notify.sql", "utf8")).toMatch(/FORCE ROW LEVEL SECURITY/);
  });
  it("service worker precaches category icons and the planet badge", () => {
    const sw = readFileSync("public/sw.js", "utf8");
    for (const f of ["badge-96.png", "notify-dca.png", "notify-autosend.png", "notify-reminder.png", "notify-received.png", "notify-bridge.png", "notify-problem.png", "notify-success.png"]) {
      expect(sw).toContain(f);
    }
  });
});
void PUSH_COPY;
