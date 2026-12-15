import type { AudioSystem } from './AudioSystem';
import type { Samples } from './samples';
import { mtof } from './synth';

/**
 * Music (MU1–MU4, provided files). One track at a time on the music bus, 1.5 s crossfade on change. A provided file
 * loops (its loop points are the file's ends); until it exists, a quiet placeholder pattern plays (a few soft pad chords,
 * a light pulse on the race themes) so the mix can be judged, reported as a placeholder.
 */
interface Pattern { bpm: number; chords: number[][]; beat: boolean }
const PLACEHOLDER: Record<string, Pattern> = {
  MU1: { bpm: 124, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], beat: true },
  MU2: { bpm: 132, chords: [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]], beat: true },
  MU3: { bpm: 88, chords: [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 47, 50, 55]], beat: false },
  MU4: { bpm: 112, chords: [[53, 57, 60], [55, 59, 62], [57, 60, 64], [48, 52, 55]], beat: true },
};

interface Track { code: string; gain: GainNode; stop(at: number): void }

export class Music {
  private cur: Track | null = null;
  private want: string | null = null;

  constructor(private sys: AudioSystem, private samples: Samples) {}

  get code(): string | null { return this.want; }

  /** Switch to `code` (or silence with null). Safe to call every frame with the same code. */
  play(code: string | null): void {
    if (code === this.want) return;
    this.want = code;
    if (!this.sys.ctx) return;
    const t = this.sys.now;
    if (this.cur) {
      const old = this.cur;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, 0.45);
      old.stop(t + 2.5);
      this.cur = null;
    }
    if (!code) return;
    if (this.samples.has(code)) {
      void this.samples.load(code).then(() => { if (this.want === code && !this.cur) this.start(code); });
    } else this.start(code);
  }

  /** Re-start after the context appears (the first interaction) with whatever was requested. */
  resume(): void { const c = this.want; this.want = null; this.play(c); }

  private start(code: string): void {
    const ctx = this.sys.ctx!, t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.setTargetAtTime(1, t, 0.4);
    gain.connect(this.sys.music);
    const clip = this.samples.pick(code);
    if (clip) {
      const src = ctx.createBufferSource();
      src.buffer = clip.buf; src.loop = true;
      const g = ctx.createGain(); g.gain.value = clip.gain;
      src.connect(g).connect(gain);
      src.start(t);
      this.cur = { code, gain, stop: (at) => { src.stop(at); setTimeout(() => gain.disconnect(), (at - ctx.currentTime) * 1000 + 100); } };
      return;
    }
    this.samples.placeholder(code);
    this.cur = this.placeholderTrack(code, gain);
  }

  /** Lookahead scheduler for a placeholder pattern (setInterval 100 ms, schedules 0.3 s ahead). */
  private placeholderTrack(code: string, gain: GainNode): Track {
    const ctx = this.sys.ctx!, P = PLACEHOLDER[code] ?? PLACEHOLDER.MU3;
    const beat = 60 / P.bpm, bar = beat * 4;
    let next = ctx.currentTime + 0.05, step = 0;
    const out = ctx.createGain();
    out.gain.value = 0.5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1800;
    out.connect(lp).connect(gain);
    const pad = (t: number, m: number, d: number) => {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.value = mtof(m); o.detune.value = det;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.045, t + 0.35);
        g.gain.setValueAtTime(0.045, t + d - 0.3);
        g.gain.linearRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.05);
      }
    };
    const kick = (t: number) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.15);
      g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.2);
    };
    const hat = (t: number) => {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = this.sys.noise; f.type = 'highpass'; f.frequency.value = 7000;
      g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      src.connect(f).connect(g).connect(out); src.start(t, Math.random()); src.stop(t + 0.05);
    };
    const tick = () => {
      while (next < ctx.currentTime + 0.3) {
        const inBar = step % 8;                     // eighth notes
        if (inBar === 0) {
          const ch = P.chords[Math.floor(step / 8) % P.chords.length];
          for (const m of ch) pad(next, m, bar);
          pad(next, ch[0] - 12, bar);
        }
        if (P.beat) { if (inBar % 2 === 0) kick(next); else hat(next); }
        next += beat / 2;
        step++;
      }
    };
    tick();
    const iv = window.setInterval(tick, 100);
    return { code, gain, stop: (at) => { setTimeout(() => { clearInterval(iv); gain.disconnect(); }, Math.max(0, (at - ctx.currentTime) * 1000)); } };
  }
}
