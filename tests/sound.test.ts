import { describe, expect, it } from "vitest";
import { createThrottle, readSettings, DEFAULT_VOLUME } from "@/features/app/audio/sound-engine";
import { vary, SOUND_IDS } from "@/features/app/audio/asmr-synth";

const store = (v: string | null) => ({ getItem: () => v });

describe("sound settings", () => {
  it("defaults on at low volume, ambient off", () => {
    expect(readSettings(store(null), false)).toEqual({ on: true, volume: DEFAULT_VOLUME, ambient: false });
    expect(DEFAULT_VOLUME).toBeLessThanOrEqual(0.4);
  });
  it("defaults off under reduced motion", () => {
    expect(readSettings(store(null), true).on).toBe(false);
  });
  it("persists and validates", () => {
    expect(readSettings(store('{"on":false,"volume":0.8,"ambient":true}'), false)).toEqual({ on: false, volume: 0.8, ambient: true });
    expect(readSettings(store('{"volume":7}'), false).volume).toBe(DEFAULT_VOLUME);
    expect(readSettings(store("garbage"), false).on).toBe(true);
  });
});

describe("sound throttle + variation", () => {
  it("drops rapid repeats", () => {
    let t = 0;
    const allow = createThrottle(() => t);
    expect(allow("tap")).toBe(true);
    t = 30; expect(allow("tap")).toBe(false);
    t = 100; expect(allow("tap")).toBe(true);
    t = 110; expect(allow("nav")).toBe(false); // global gap
    t = 140; expect(allow("nav")).toBe(true);
  });
  it("varies pitch only slightly", () => {
    expect(vary(1000, () => 0, 35)).toBeCloseTo(1000 * 2 ** (-35 / 1200));
    expect(vary(1000, () => 1, 35)).toBeLessThan(1021);
    expect(SOUND_IDS.length).toBe(12);
  });
});
