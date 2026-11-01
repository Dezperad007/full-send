/**
 * "Space age ASMR" interaction sounds, synthesized with plain Web Audio (no files, no Tone.js).
 * Pure: takes any BaseAudioContext, so the same graph renders live or in an OfflineAudioContext
 * (used for screens/sound-demo.wav). Each voice is short (40–260 ms), soft and airy.
 */
export const SOUND_IDS = ["tap", "tapSoft", "nav", "toggleOn", "toggleOff", "select", "deselect", "open", "close", "lockIn", "success", "error"] as const;
export type SoundId = (typeof SOUND_IDS)[number];

type Rnd = () => number;
/** ±cents of pitch drift so repeats never sound identical. */
export const vary = (hz: number, rnd: Rnd, cents = 35) => hz * 2 ** (((rnd() * 2 - 1) * cents) / 1200);

function env(g: GainNode, t: number, peak: number, a: number, d: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function tone(ctx: BaseAudioContext, out: AudioNode, t: number, o: { type?: OscillatorType; f: number; f2?: number; peak: number; a: number; d: number; pan?: number }) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.a + o.d);
  env(g, t, o.peak, o.a, o.d);
  let node: AudioNode = g;
  if (o.pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = o.pan;
    g.connect(p);
    node = p;
  }
  osc.connect(g);
  node.connect(out);
  osc.start(t);
  osc.stop(t + o.a + o.d + 0.02);
}

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
  const d = b.getChannelData(0);
  let s = 1;
  for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
  return (noiseBuf = b);
}

/** Band-passed noise with a moving centre frequency: the "whoosh"/"air" layer. */
function air(ctx: BaseAudioContext, out: AudioNode, t: number, o: { f1: number; f2: number; q: number; peak: number; a: number; d: number }) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = o.q;
  bp.frequency.setValueAtTime(o.f1, t);
  bp.frequency.exponentialRampToValueAtTime(o.f2, t + o.a + o.d);
  const g = ctx.createGain();
  env(g, t, o.peak, o.a, o.d);
  src.connect(bp).connect(g).connect(out);
  src.start(t);
  src.stop(t + o.a + o.d + 0.02);
}

/** Schedules one sound at time t into `out`. Returns its length in seconds. */
export function renderSound(ctx: BaseAudioContext, out: AudioNode, id: SoundId, t: number, rnd: Rnd = Math.random): number {
  const v = (hz: number, c?: number) => vary(hz, rnd, c);
  switch (id) {
    case "tap": // glassy tick + tiny bubble
      tone(ctx, out, t, { type: "sine", f: v(2600), f2: v(1900), peak: 0.22, a: 0.002, d: 0.045 });
      tone(ctx, out, t + 0.004, { type: "triangle", f: v(880), f2: v(1320), peak: 0.1, a: 0.004, d: 0.05 });
      return 0.06;
    case "tapSoft": // quieter bubbly blip for secondary controls
      tone(ctx, out, t, { type: "sine", f: v(620), f2: v(980), peak: 0.14, a: 0.004, d: 0.05 });
      return 0.06;
    case "nav": // airy filter sweep
      air(ctx, out, t, { f1: v(500), f2: v(3200), q: 1.4, peak: 0.16, a: 0.05, d: 0.17 });
      tone(ctx, out, t + 0.02, { f: v(330), f2: v(495), peak: 0.05, a: 0.04, d: 0.14 });
      return 0.24;
    case "toggleOn":
      tone(ctx, out, t, { f: v(1318, 15), peak: 0.12, a: 0.003, d: 0.12, pan: 0.15 });
      tone(ctx, out, t + 0.06, { f: v(1975, 15), peak: 0.1, a: 0.003, d: 0.16, pan: 0.15 });
      return 0.24;
    case "toggleOff":
      tone(ctx, out, t, { f: v(1975, 15), peak: 0.09, a: 0.003, d: 0.1, pan: -0.15 });
      tone(ctx, out, t + 0.06, { f: v(1318, 15), peak: 0.08, a: 0.003, d: 0.14, pan: -0.15 });
      return 0.22;
    case "select": // light chime up (major third)
      tone(ctx, out, t, { f: v(1568, 20), peak: 0.11, a: 0.002, d: 0.14 });
      tone(ctx, out, t + 0.035, { f: v(1976, 20), peak: 0.08, a: 0.002, d: 0.16 });
      return 0.2;
    case "deselect":
      tone(ctx, out, t, { f: v(1480, 20), f2: v(1175, 20), peak: 0.08, a: 0.002, d: 0.12 });
      return 0.14;
    case "open": // soft rising tone + breath
      tone(ctx, out, t, { f: v(392), f2: v(784), peak: 0.1, a: 0.04, d: 0.16 });
      air(ctx, out, t, { f1: v(900), f2: v(2400), q: 2, peak: 0.06, a: 0.04, d: 0.14 });
      return 0.22;
    case "close":
      tone(ctx, out, t, { f: v(740), f2: v(392), peak: 0.08, a: 0.02, d: 0.15 });
      air(ctx, out, t, { f1: v(2200), f2: v(800), q: 2, peak: 0.05, a: 0.02, d: 0.12 });
      return 0.19;
    case "lockIn": { // warm hum that settles (confirm / review)
      tone(ctx, out, t, { type: "triangle", f: v(110, 10), f2: v(146.8, 10), peak: 0.16, a: 0.03, d: 0.22 });
      tone(ctx, out, t, { f: v(220, 10), f2: v(293.7, 10), peak: 0.08, a: 0.03, d: 0.2 });
      tone(ctx, out, t + 0.12, { f: v(1175, 10), peak: 0.06, a: 0.004, d: 0.13 });
      return 0.26;
    }
    case "success": // three soft rising chimes
      [1047, 1319, 1568].forEach((f, i) => tone(ctx, out, t + i * 0.06, { f: v(f, 12), peak: 0.1, a: 0.003, d: 0.18 }));
      return 0.32;
    case "error": // gentle low double-thud, not harsh
      tone(ctx, out, t, { type: "triangle", f: v(220, 10), f2: v(180, 10), peak: 0.13, a: 0.005, d: 0.1 });
      tone(ctx, out, t + 0.11, { type: "triangle", f: v(196, 10), f2: v(150, 10), peak: 0.12, a: 0.005, d: 0.13 });
      return 0.25;
  }
}

/** Very quiet ambient bed: detuned low sines + slow filtered air. Returns a stop function. */
export function startAmbient(ctx: BaseAudioContext, out: AudioNode): () => void {
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + 2.5);
  g.connect(out);
  const oscs = [55, 55.4, 82.5].map((f) => {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(g);
    o.start();
    return o;
  });
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 420;
  const lfo = ctx.createOscillator();
  const lfoG = ctx.createGain();
  lfo.frequency.value = 0.07;
  lfoG.gain.value = 180;
  lfo.connect(lfoG).connect(lp.frequency);
  const ng = ctx.createGain();
  ng.gain.value = 0.25;
  src.connect(lp).connect(ng).connect(g);
  src.start();
  lfo.start();
  return () => {
    const n = ctx.currentTime;
    g.gain.cancelScheduledValues(n);
    g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), n);
    g.gain.exponentialRampToValueAtTime(0.0001, n + 0.6);
    for (const s of [...oscs, src, lfo]) s.stop(n + 0.7);
  };
}
