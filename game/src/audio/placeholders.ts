import type { AudioSystem } from './AudioSystem';
import { noise, tone, type Synth } from './synth';

/**
 * Code placeholders for provided files that don't exist yet (codes.ts). Only the physical sounds have one (E7 / E8
 * landing, C1 crash): short, low, simple. Voice, crowd, claps, wind and music stay SILENT until their file exists
 * (user decision, M6: a clean mix, no synthetic voices); every missing code is still listed in the debug overlay
 * ("placeholder: …") by Samples.placeholder().
 * Returns the length (s).
 */

/** E7 / E8 landing thud, by impact speed (m/s into the surface). */
export function landingPlaceholder(sys: AudioSystem, dest: AudioNode, impact: number): number {
  const s: Synth = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.005, i = Math.min(1, impact / 14);
  tone(s, dest, t, 85, 42, 0.22, 0.25 + 0.45 * i);
  noise(s, dest, t, { type: 'lowpass', f: 400 + 500 * i, f1: 180, dur: 0.14, vol: 0.1 + 0.18 * i });
  return 0.3;
}

/** C1 crash: a heavy low hit. */
export function crashPlaceholder(sys: AudioSystem, dest: AudioNode): number {
  const s: Synth = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.005;
  tone(s, dest, t, 70, 38, 0.45, 0.6);
  noise(s, dest, t, { type: 'lowpass', f: 1400, f1: 200, dur: 0.4, vol: 0.28 });
  return 0.5;
}
