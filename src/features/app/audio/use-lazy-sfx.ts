"use client";

import { useCallback } from "react";
import { legacyGate } from "@/features/app/audio/sound-engine";
import type { SfxDefinition } from "@/neynar-farcaster-sdk/src/mini/features/audio/sfx-registry";

/**
 * Same API as the SDK's useSfx, but Tone.js (~250 KB + an AudioContext) is only imported on the
 * first sound — never during first load. Keeps mobile TBT down.
 */
type Player = { play: (sfx: SfxDefinition, volume: number) => void };
let playerP: Promise<Player> | null = null;

async function loadPlayer(): Promise<Player> {
  const Tone = await import("tone");
  await Tone.start();
  const inst = {
    synth: new Tone.Synth().toDestination(),
    noise: new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.005, decay: 0.1, sustain: 0 } }).toDestination(),
    pluck: new Tone.PluckSynth().toDestination(),
    bass: new Tone.MonoSynth({ oscillator: { type: "square" }, envelope: { attack: 0.001, decay: 0.3, sustain: 0.1, release: 0.4 } }).toDestination(),
    fm: new Tone.FMSynth().toDestination(),
    metal: new Tone.MetalSynth({ envelope: { attack: 0.001, decay: 0.4, release: 0.2 }, harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5 }).toDestination(),
    membrane: new Tone.MembraneSynth().toDestination(),
  };
  return {
    play(sfx, volume) {
      const dB = volume * 20 - 22; // softer: ~-15 dB at the default volume
      for (const n of sfx) {
        const fire = () => {
          const i = inst[n.instrument] as unknown as {
            volume: { value: number };
            triggerAttackRelease: (...a: unknown[]) => void;
            oscillator?: { type: string };
          };
          i.volume.value = dB + ((n.config?.volume ?? -6) + 6) * 0.5;
          if (n.config?.oscillator && i.oscillator) i.oscillator.type = n.config.oscillator;
          if (n.note) i.triggerAttackRelease(n.note, n.duration);
          else if (n.instrument === "noise") i.triggerAttackRelease(n.duration);
        };
        if (n.delay) setTimeout(fire, n.delay);
        else fire();
      }
    },
  };
}

export function useSfx() {
  const play = useCallback(
    async (sfx: SfxDefinition) => {
      // follows the central sound settings (mute, volume, first-gesture, reduced motion)
      const volume = legacyGate();
      if (volume === null) return;
      try {
        playerP ??= loadPlayer();
        (await playerP).play(sfx, volume);
      } catch {
        playerP = null; // audio is decorative; never break a flow
      }
    },
    [],
  );
  return { play };
}
