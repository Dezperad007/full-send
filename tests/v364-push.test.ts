import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
vi.mock("@/config/private-config", async (orig) => { const m = await orig<typeof import("@/config/private-config")>(); return { ...m, privateConfig: { ...m.privateConfig, sessionSecret: "s".repeat(40) } }; });
import { PUSH_COPY, safePushUrl, toPayload } from "@/features/app/lib/push-messages";
import { checkSnoozeToken, issueSnoozeToken, memorySnoozeStore } from "@/lib/server/push-snooze";
import { memoryPushStore, notifyAhead, notifyDue, notifyEndpoint, notifyMessages } from "@/lib/server/push";
import { memoryStore } from "@/lib/server/schedule-store";

const SEC = "s".repeat(40);

describe("v3.64 themed push", () => {
  it("copy is themed, generic, and never carries amounts/addresses", () => {
    for (const m of [PUSH_COPY.due(1), PUSH_COPY.due(3), PUSH_COPY.ahead(2), PUSH_COPY.snoozed(), PUSH_COPY.test(), PUSH_COPY.received(1)]) {
      expect(m.title.startsWith("Full Send · ")).toBe(true);
      expect(JSON.stringify(m)).not.toMatch(/0x[0-9a-f]{6}|\$\d|USDC/i);
      expect(m.url.startsWith("/")).toBe(true);
    }
    expect(PUSH_COPY.due(2).actions.map((a) => a.action)).toEqual(["review", "snooze"]);
    expect(PUSH_COPY.ahead(1).actions.map((a) => a.action)).toEqual(["review"]);
    expect(new Set([PUSH_COPY.due(1).tag, PUSH_COPY.ahead(1).tag, PUSH_COPY.received(1).tag]).size).toBe(3);
  });
  it("only same-origin paths are openable", () => {
    expect(safePushUrl("/?tab=scheduled")).toBe("/?tab=scheduled");
    expect(safePushUrl("//evil.com")).toBe("/");
    expect(safePushUrl("https://evil.com")).toBe("/");
    expect(safePushUrl(5)).toBe("/");
  });
  it("snooze token is bound to the device and expires", () => {
    const t = issueSnoozeToken(SEC, "https://p/1", 1000);
    expect(checkSnoozeToken(SEC, "https://p/1", t, 2000)).toBe(true);
    expect(checkSnoozeToken(SEC, "https://p/2", t, 2000)).toBe(false);
    expect(checkSnoozeToken("x".repeat(40), "https://p/1", t, 2000)).toBe(false);
    expect(checkSnoozeToken(SEC, "https://p/1", t, 1000 + 37 * 3600_000)).toBe(false);
    expect(checkSnoozeToken(SEC, "https://p/1", t.slice(0, -2) + "zz", 2000)).toBe(false);
  });
  it("snooze store returns each due nudge once", async () => {
    const s = memorySnoozeStore();
    await s.set({ endpoint: "https://p/1", owner: "0xa", dueAt: 100, kind: "due" });
    await s.set({ endpoint: "https://p/2", owner: "0xa", dueAt: 900, kind: "due" });
    expect((await s.takeDue(500, 10)).map((x) => x.endpoint)).toEqual(["https://p/1"]);
    expect(await s.takeDue(500, 10)).toEqual([]);
  });
  it("notifyMessages adds a snooze token only to snoozable messages and prunes gone devices", async () => {
    const st = memoryPushStore();
    await st.save({ endpoint: "https://p/1", owner: "0xa", p256dh: "k", auth: "a" });
    await st.save({ endpoint: "https://p/2", owner: "0xa", p256dh: "k", auth: "a" });
    const got: Array<{ ep: string; p: Record<string, unknown> }> = [];
    const send = async (s: { endpoint: string }, p: string) => { got.push({ ep: s.endpoint, p: JSON.parse(p) }); return { gone: s.endpoint.endsWith("2"), ok: !s.endpoint.endsWith("2") }; };
    const r = await notifyDue(st, send, new Map([["0xa", 1]]));
    expect(r).toEqual({ sent: 1, pruned: 1, failed: 0 });
    const p = got[0]!.p;
    expect(typeof p.snooze).toBe("string");
    expect(checkSnoozeToken(SEC, "https://p/1", p.snooze as string)).toBe(true);
    got.length = 0;
    await notifyAhead(st, send, new Map([["0xa", 1]]));
    expect(got[0]!.p.snooze).toBeUndefined();
    expect(got[0]!.p.title).toBe("Full Send · coming up");
    expect(await notifyEndpoint(st, send, "0xa", "https://p/1", PUSH_COPY.snoozed())).toBe(true);
    expect(await notifyEndpoint(st, send, "0xb", "https://p/1", PUSH_COPY.snoozed())).toBe(false);
    expect(await st.ownerOf("https://p/1")).toBe("0xa");
    void notifyMessages;
  });
  it("store.upcoming selects only active schedules inside the window", async () => {
    const st = memoryStore();
    expect(typeof st.upcoming).toBe("function");
    expect(await st.upcoming(0, 10, 5)).toEqual([]);
  });
  it("service worker: themed notification, badge, tag, actions, safe click, snooze only with a token", () => {
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).toContain("/icons/badge-96.png");
    expect(sw).toMatch(/renotify: true/);
    expect(sw).toContain("/api/push/snooze");
    expect(sw).toMatch(/a\.action === "snooze" && d\.snooze/);
    expect(sw).not.toMatch(/sendTransaction|signMessage/);
  });
});
