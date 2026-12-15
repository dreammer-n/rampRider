/**
 * One-shot synthesis helpers. Each call builds a few short-lived nodes (oscillator / noise → filter → envelope gain)
 * that stop themselves; they are created on events, never per frame. `dest` is where the sound goes (a bus, a panner,
 * a voice slot). Times are AudioContext seconds.
 */
export interface Synth { ctx: AudioContext; noise: AudioBuffer; }

const EPS = 0.0001;
export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function env(g: GainNode, t: number, a: number, vol: number, dur: number): void {
  g.gain.setValueAtTime(EPS, t);
  g.gain.linearRampToValueAtTime(Math.max(EPS, vol), t + a);
  g.gain.exponentialRampToValueAtTime(EPS, t + Math.max(a + 0.005, dur));
}

export interface ToneOpts { a?: number; type?: OscillatorType; detune?: number; lp?: number }

/** Oscillator with an exponential pitch glide f0 → f1 and an attack / exponential-decay envelope. */
export function tone(s: Synth, dest: AudioNode, t: number, f0: number, f1: number, dur: number, vol: number, o: ToneOpts = {}): void {
  const { ctx } = s;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  if (o.detune) osc.detune.value = o.detune;
  env(g, t, o.a ?? 0.002, vol, dur);
  let n: AudioNode = osc;
  if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; n.connect(f); n = f; }
  n.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export interface NoiseOpts { type?: BiquadFilterType; f: number; f1?: number; q?: number; dur: number; vol: number; a?: number; rate?: number }

/** Filtered noise burst (filter frequency may glide f → f1). */
export function noise(s: Synth, dest: AudioNode, t: number, o: NoiseOpts): void {
  const { ctx } = s;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = s.noise;
  if (o.rate) src.playbackRate.value = o.rate;
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.f, t);
  if (o.f1 && o.f1 !== o.f) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  f.Q.value = o.q ?? 1;
  env(g, t, o.a ?? 0.001, o.vol, o.dur);
  src.connect(f).connect(g).connect(dest);
  const off = Math.random() * (s.noise.duration - o.dur - 0.1);
  src.start(t, Math.max(0, off));
  src.stop(t + o.dur + 0.05);
}

/** Bell / ting: sine fundamental + two inharmonic partials (2.76×, 5.4×) that decay faster. */
export function bell(s: Synth, dest: AudioNode, t: number, freq: number, dur: number, vol: number): void {
  tone(s, dest, t, freq, freq, dur, vol);
  tone(s, dest, t, freq * 2.76, freq * 2.76, dur * 0.45, vol * 0.35);
  tone(s, dest, t, freq * 5.4, freq * 5.4, dur * 0.2, vol * 0.12);
}

/** Metallic clang: inharmonic partials with a noise transient. */
export function clang(s: Synth, dest: AudioNode, t: number, base: number, dur: number, vol: number): void {
  const parts = [1, 2.56, 4.18, 6.07, 8.9];
  parts.forEach((m, i) => tone(s, dest, t, base * m, base * m * 0.995, dur / (1 + i * 0.6), vol / (1 + i * 0.7)));
  noise(s, dest, t, { type: 'bandpass', f: base * 6, q: 0.8, dur: 0.05, vol: vol * 0.6 });
}

/** ± `amt` random multiplier (pitch / level variation so repeats don't sound identical). */
export const vary = (amt: number) => 1 + (Math.random() * 2 - 1) * amt;
