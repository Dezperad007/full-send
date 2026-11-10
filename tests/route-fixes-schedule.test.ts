import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dockMode } from "@/features/app/lib/send-dock";
import { extractOneTime, parseScheduleStart } from "@/features/app/lib/schedule";
import { intentSchema, localParse, looksScheduled, normalizeScheduleJson } from "@/features/app/lib/intent";
import { isDue, schedulesFromLines } from "@/features/app/lib/schedule-local";
import type { TransferLine } from "@/features/app/lib/types";

const NY = "America/New_York";
// Mon 9 Nov 2026, 7:55 PM EST (UTC-5)
const NOW = Date.UTC(2026, 10, 10, 0, 55);

describe("scheduled send never falls through to send-now", () => {
  it("main button saves the schedule while scheduling, and offers no send-now after saving", () => {
    expect(dockMode({ repeat: true, saved: false })).toBe("schedule");
    expect(dockMode({ repeat: true, saved: true })).toBe("schedule");
    expect(dockMode({ repeat: false, saved: true })).toBe("saved");
    expect(dockMode({ repeat: false, saved: false })).toBe("review");
  });
  it("send screen wires the dock through dockMode and the composer save id", () => {
    const src = readFileSync("src/features/app/components/send-flow.tsx", "utf8");
    expect(src).toMatch(/\[dockMode\(\{ repeat: repeat && composed\.length > 0, saved: !!savedMsg \}\)\]/);
    expect(src).toContain("saveId={SCHED_SAVE_ID}");
    expect(src).not.toMatch(/still send the first one now/i);
    // build.mutate (the send-now path) only appears in the review branch
    expect(src.match(/onClick=\{\(\) => build\.mutate\(\)\}/g)?.length).toBe(1);
    expect(readFileSync("src/features/app/components/schedules.tsx", "utf8")).toContain("id={props.saveId}");
  });
});

describe("one-time times are read in the user's zone", () => {
  it("bare wall-clock ISO uses the user's zone, not the server's UTC", () => {
    expect(parseScheduleStart("2026-11-10T17:00", NY)).toBe(Date.UTC(2026, 10, 10, 22, 0));
    expect(parseScheduleStart("2026-11-10T17:00:00Z", NY)).toBe(Date.UTC(2026, 10, 10, 17, 0));
    expect(parseScheduleStart("2026-11-10T17:00:00-05:00", NY)).toBe(Date.UTC(2026, 10, 10, 22, 0));
    expect(parseScheduleStart("garbage", NY)).toBeNull();
  });
  it("normalizes Grok JSON before validation", () => {
    const raw = { action: "send", transfers: [{ token: "USDC", chain: "base", amount: { type: "exact", value: 5 }, recipient: "bob.eth" }], schedule: { freq: "once", startAt: "2026-11-10T17:00", weekday: null, dayOfMonth: null, every: null, unit: null, count: null }, summary: "x" };
    const i = intentSchema.parse(normalizeScheduleJson(raw, NY));
    expect(i.schedule).toMatchObject({ freq: "once", tz: NY, hour: 17, minute: 0, startAt: Date.UTC(2026, 10, 10, 22, 0) });
  });
});

describe("offline parser understands one-time sends", () => {
  it("tomorrow at 5pm", () => {
    const r = extractOneTime("send 5 usdc to bob.eth tomorrow at 5pm", NOW, NY);
    expect(r.cadence).toMatchObject({ freq: "once", tz: NY, hour: 17, startAt: Date.UTC(2026, 10, 10, 22, 0) });
    expect(r.rest).toBe("send 5 usdc to bob.eth");
  });
  it("on dec 1, on friday, tonight", () => {
    expect(extractOneTime("pay bob 5 usdc on dec 1 at 9am", NOW, NY).cadence?.startAt).toBe(Date.UTC(2026, 11, 1, 14, 0));
    expect(extractOneTime("pay bob 5 usdc on friday at 9am", NOW, NY).cadence?.startAt).toBe(Date.UTC(2026, 10, 13, 14, 0));
    expect(extractOneTime("pay bob 5 usdc tonight", NOW, NY).cadence?.startAt).toBe(Date.UTC(2026, 10, 10, 1, 0));
    expect(extractOneTime("send 5 usdc to bob.eth", NOW, NY).cadence).toBeNull();
  });
  it("localParse turns it into a scheduled draft that is NOT due now", () => {
    const i = localParse("send 5 usdc to bob.eth on base tomorrow at 5pm", { tz: NY, now: NOW });
    expect(i.action).toBe("send");
    expect(i.schedule?.freq).toBe("once");
    const line = { id: "l", asset: { id: "a", chain: "base", chainId: 8453, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6 }, recipient: { address: "0x000000000000000000000000000000000000bEEF", label: "bob.eth" }, amount: "5" } as unknown as TransferLine;
    const { schedules, errors } = schedulesFromLines([line], i.schedule!, { kind: "count", count: 1 }, NOW);
    expect(errors).toEqual([]);
    expect(schedules[0].nextRunAt).toBe(Date.UTC(2026, 10, 10, 22, 0));
    expect(isDue(schedules[0], NOW)).toBe(false);
    expect(isDue(schedules[0], Date.UTC(2026, 10, 10, 22, 0))).toBe(true);
  });
  it("recurring phrases still win; plain sends are untouched", () => {
    expect(localParse("send 10 usdc to bob.eth every friday on base", { tz: NY, now: NOW }).schedule?.freq).toBe("weekly");
    expect(localParse("send 10 usdc to bob.eth", { tz: NY, now: NOW }).schedule).toBeUndefined();
  });
  it("flags 'later' wording so a missing schedule can't silently become send-now", () => {
    expect(looksScheduled("send 5 usdc to bob tomorrow")).toBe(true);
    expect(looksScheduled("send 5 usdc to bob at 5pm")).toBe(true);
    expect(looksScheduled("send 5 usdc to bob.eth on base")).toBe(false);
  });
});
