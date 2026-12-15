import type { AudioSystem } from './AudioSystem';
import { bell, mtof, noise, tone, vary } from './synth';

/**
 * Menu sounds (docs/AUDIO.md "UI"), matching the stunt-site UI: crisp, slightly percussive, not bleepy. Short tapes /
 * sprays / taps rather than beeps; the musical ones (purchase, unlock, medal) are bell-like and short.
 */
export type UiSoundName = 'click' | 'back' | 'tab' | 'tick' | 'purchase' | 'unlock' | 'error' | 'medal1' | 'medal2' | 'medal3';

let lastTick = 0;

export function playUi(sys: AudioSystem, name: UiSoundName): void {
  if (!sys.ready) return;
  const s = { ctx: sys.ctx!, noise: sys.noise }, t = sys.now + 0.005, out = sys.sfx, fx = sys.fx;
  switch (name) {
    // click / back / tab: the provided ui_click.mp3 (GameAudio.ui, code U1); no code version
    case 'tick': {  // slider: very quiet, rate-limited
      if (t - lastTick < 0.045) return;
      lastTick = t;
      tone(s, out, t, 3300 * vary(0.03), 3100, 0.008, 0.03);
      break;
    }
    case 'purchase': // coin clink + short rise
      bell(s, out, t, 2637 * vary(0.01), 0.22, 0.16);
      bell(s, out, t + 0.055, 3520 * vary(0.01), 0.3, 0.13);
      tone(s, out, t + 0.03, 520, 1250, 0.17, 0.07, { type: 'triangle', a: 0.04 });
      noise(s, fx, t + 0.05, { type: 'highpass', f: 7000, dur: 0.12, vol: 0.05 });
      break;
    case 'unlock':   // bright rising shimmer
      [72, 76, 79, 84, 88].forEach((m, i) => {
        tone(s, out, t + i * 0.05, mtof(m), mtof(m), 0.45, 0.08, { type: 'triangle', a: 0.004 });
        tone(s, fx, t + i * 0.05, mtof(m), mtof(m), 0.45, 0.05, { type: 'triangle', a: 0.004 });
      });
      noise(s, fx, t, { type: 'highpass', f: 5000, f1: 11000, dur: 0.75, vol: 0.07, a: 0.25 });
      bell(s, fx, t + 0.26, mtof(96), 0.9, 0.07);
      break;
    case 'error':    // soft low double thud, not harsh
      tone(s, out, t, 135, 95, 0.11, 0.42, { lp: 600 });
      tone(s, out, t + 0.13, 112, 78, 0.14, 0.4, { lp: 500 });
      noise(s, out, t, { type: 'lowpass', f: 400, dur: 0.06, vol: 0.12 });
      break;
    case 'medal1': case 'medal2': case 'medal3': {   // 1 / 2 / 3 rising hits (bronze / silver / gold)
      const n = +name.slice(5), notes = [659.3, 880, 1174.7];
      for (let i = 0; i < n; i++) {
        const ti = t + i * 0.28;
        tone(s, out, ti, 120, 58, 0.2, 0.45);
        noise(s, out, ti, { type: 'lowpass', f: 2400, f1: 500, dur: 0.14, vol: 0.18 });
        bell(s, out, ti + 0.01, notes[i], 0.75, 0.14);
        bell(s, fx, ti + 0.01, notes[i], 0.75, 0.08);
      }
      if (n === 3) {
        const tg = t + 0.62;
        noise(s, fx, tg, { type: 'highpass', f: 6000, f1: 12000, dur: 0.9, vol: 0.06, a: 0.15 });
        [96, 100, 103, 108].forEach((m, i) => tone(s, fx, tg + 0.05 + i * 0.05, mtof(m), mtof(m), 0.25, 0.035));
      }
      break;
    }
  }
}
