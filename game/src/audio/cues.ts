import type { AudioSystem } from './AudioSystem';
import { bell, noise, tone, vary } from './synth';

/**
 * Race cues (docs/AUDIO.md "Ring and checkpoint"):
 *  - stunt ring: quick airy whoosh + a bright tonal "ting"; the ting climbs a major-pentatonic step with every
 *    consecutive ring in the same jump (`n` = 0, 1, 2 …);
 *  - checkpoint: a short two-note chime (rising fifth) + a subtle low whoosh, identical every time (players learn it),
 *    clearly unlike the ring (lower, two notes, no climb);
 *  - finish: a short punchy hit; the crowd / clap come from the provided files (A1 / A3).
 */
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

export function ring(sys: AudioSystem, n: number): void {
  if (!sys.ready) return;
  const s = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.005;
  noise(s, sys.sfx, t, { type: 'bandpass', f: 600, f1: 2800, q: 1.3, dur: 0.22, vol: 0.07, a: 0.06 });   // light air, under the ting
  const f = 1318.5 * Math.pow(2, STEPS[Math.min(n, STEPS.length - 1)] / 12);
  bell(s, sys.sfx, t + 0.04, f, 0.5, 0.15);
  bell(s, sys.fx, t + 0.04, f, 0.5, 0.1);
}

export function checkpoint(sys: AudioSystem): void {
  if (!sys.ready) return;
  const s = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.005;
  noise(s, sys.sfx, t, { type: 'lowpass', f: 1400, f1: 500, dur: 0.3, vol: 0.045, a: 0.06 });
  for (const [dt, f] of [[0, 784], [0.12, 1174.7]] as const) {
    bell(s, sys.sfx, t + dt, f, 0.6, 0.13);
    tone(s, sys.sfx, t + dt, f / 2, f / 2, 0.5, 0.06, { type: 'triangle', a: 0.01 });
    bell(s, sys.fx, t + dt, f, 0.6, 0.07);
  }
}

export function finishHit(sys: AudioSystem): void {
  if (!sys.ready) return;
  const s = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.005;
  tone(s, sys.sfx, t, 95, 42, 0.5, 0.6);
  noise(s, sys.sfx, t, { type: 'lowpass', f: 2000, f1: 300, dur: 0.35, vol: 0.12 });
  bell(s, sys.fx, t + 0.02, 1568, 0.9, 0.1);
}

/** Gear-shift click (mechanical), into the engine's positional chain. */
export function shiftClick(sys: AudioSystem, dest: AudioNode): void {
  if (!sys.ready) return;
  const s = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.002;
  // barely there: a soft low tick under the engine (user: 'subtle, almost unnoticeable')
  tone(s, dest, t, 150 * vary(0.05), 110, 0.02, 0.025, { type: 'triangle', lp: 600 });
}
