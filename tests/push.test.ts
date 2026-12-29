import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { memoryPushStore, notifyDue, subscriptionSchema } from "@/lib/server/push";

describe("push", () => {
  it("only https subscriptions", () => {
    expect(subscriptionSchema.safeParse({ endpoint: "http://x.y/z", keys: { p256dh: "a".repeat(30), auth: "b".repeat(10) } }).success).toBe(false);
    expect(subscriptionSchema.safeParse({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "a".repeat(30), auth: "b".repeat(10) } }).success).toBe(true);
  });
  it("notifies due owners, prunes gone subs, payload has no addresses/amounts", async () => {
    const st = memoryPushStore();
    await st.save({ endpoint: "https://p/1", owner: "0xa", p256dh: "k", auth: "a" });
    await st.save({ endpoint: "https://p/2", owner: "0xa", p256dh: "k", auth: "a" });
    await st.save({ endpoint: "https://p/3", owner: "0xb", p256dh: "k", auth: "a" });
    const payloads: string[] = [];
    const r = await notifyDue(st, async (s, p) => { payloads.push(p); return { gone: s.endpoint.endsWith("2"), ok: !s.endpoint.endsWith("2") }; }, new Map([["0xa", 2]]));
    expect(r).toEqual({ sent: 1, pruned: 1, failed: 0 });
    expect(JSON.parse(payloads[0]!).body).toMatch(/2 scheduled payments/);
    expect(payloads.join()).not.toMatch(/0x/);
    expect(await st.forOwners(["0xa"])).toHaveLength(1);
  });
  it("can't remove someone else's sub", async () => {
    const st = memoryPushStore();
    await st.save({ endpoint: "https://p/1", owner: "0xa", p256dh: "k", auth: "a" });
    await st.remove("https://p/1", "0xb");
    expect(await st.forOwners(["0xa"])).toHaveLength(1);
  });
});
