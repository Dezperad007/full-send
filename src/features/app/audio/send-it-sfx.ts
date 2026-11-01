import type { SfxDefinition } from "@/neynar-farcaster-sdk/audio";

// Short low beep — countdown tick (3, 2)
export const countdownBeep: SfxDefinition = [
  {
    instrument: "synth",
    note: "C4",
    duration: "0.12",
    config: {
      oscillator: "square",
      envelope: { attack: 0.005, decay: 0.08, sustain: 0, release: 0.05 },
      volume: -4,
    },
  },
];

// High bright beep — countdown final tick (1 / GO)
export const countdownFinal: SfxDefinition = [
  {
    instrument: "synth",
    note: "G5",
    duration: "0.18",
    config: {
      oscillator: "square",
      envelope: { attack: 0.005, decay: 0.12, sustain: 0, release: 0.06 },
      volume: -2,
    },
  },
];

// Rocket whoosh — one per asset launched
// Low rumble + noise burst + ascending fm tail
export const rocketWhoosh: SfxDefinition = [
  {
    instrument: "noise",
    duration: "0.35",
    config: {
      envelope: { attack: 0.01, decay: 0.25, sustain: 0.05, release: 0.15 },
      volume: -6,
    },
  },
  {
    instrument: "bass",
    note: "A1",
    duration: "0.3",
    config: {
      oscillator: "sawtooth",
      envelope: { attack: 0.005, decay: 0.2, sustain: 0, release: 0.1 },
      volume: -8,
    },
  },
  {
    instrument: "fm",
    note: "G3",
    duration: "0.2",
    delay: 30,
    config: {
      envelope: { attack: 0.01, decay: 0.15, sustain: 0, release: 0.08 },
      volume: -10,
    },
  },
];

// Victory fanfare — plays after all rockets launched
// Ascending major arpeggio + metal shimmer
export const launchSuccess: SfxDefinition = [
  { instrument: "synth", note: "C5", duration: "0.15", config: { oscillator: "square", envelope: { attack: 0.005, decay: 0.1, sustain: 0.2, release: 0.3 }, volume: -3 } },
  { instrument: "synth", note: "E5", duration: "0.15", delay: 100, config: { oscillator: "square", envelope: { attack: 0.005, decay: 0.1, sustain: 0.2, release: 0.3 }, volume: -3 } },
  { instrument: "synth", note: "G5", duration: "0.15", delay: 200, config: { oscillator: "square", envelope: { attack: 0.005, decay: 0.1, sustain: 0.2, release: 0.3 }, volume: -3 } },
  { instrument: "synth", note: "C6", duration: "0.4",  delay: 300, config: { oscillator: "square", envelope: { attack: 0.005, decay: 0.15, sustain: 0.3, release: 0.5 }, volume: -1 } },
  { instrument: "metal", note: "C6", duration: "0.6",  delay: 300, config: { envelope: { attack: 0.01, decay: 0.3, sustain: 0.1, release: 0.4 }, volume: -8 } },
];

// Short scan blip — for the SCAN button
export const scanBlip: SfxDefinition = [
  {
    instrument: "pluck",
    note: "A5",
    duration: "0.15",
    config: {
      envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.05 },
      volume: -6,
    },
  },
  {
    instrument: "pluck",
    note: "C6",
    duration: "0.12",
    delay: 60,
    config: {
      envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.04 },
      volume: -8,
    },
  },
];

// Select token click
export const tokenSelect: SfxDefinition = [
  {
    instrument: "pluck",
    note: "E5",
    duration: "0.08",
    config: {
      envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.03 },
      volume: -8,
    },
  },
];
