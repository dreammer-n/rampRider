import type { AudioSystem } from './AudioSystem';
import type { Clip, Samples } from './samples';

/**
 * Music (MU1–MU4, provided files in assets/sounds, mapped in codes.ts). One track at a time on the music bus, ~1.5 s
 * crossfade on change; asking for the track that is already playing changes nothing, so the race music runs on through
 * crashes, respawns and restarts.
 *
 * Seamless loop: each file is cut once, when decoded, into a loop buffer that the source loops natively
 * (sample-accurate, no scheduling):
 *   buffer[i] = x[start + i] · fadeIn(i) + x[start + length + i] · fadeOut(i)
 * The part after the loop end (a reverb tail or a fade-out) is laid over the loop start, so the end runs into the
 * beginning without a gap or click. Loop points of the provided files are measured (bar grid) in LOOPS; any other
 * file gets an automatic loop: from the first to the last audible sample with a 1 s crossfade.
 *
 * A code without a file falls back (MU2 → MU1, MU4 → MU3); with no file at all it stays silent (no synth placeholder).
 */
interface LoopPoints {
  /** s, loop start in the file */
  start: number;
  /** s, loop length (whole bars / beats, so the groove keeps its timing across the seam) */
  length: number;
  /** s, fade-in of the loop start */
  fadeIn: number;
  /** s, how much of what follows the loop end is laid over the loop start (fading out) */
  tail: number;
}

const LOOPS: Record<string, LoopPoints> = {
  // 119.8 bpm (bar 2.004 s): music from 0.150 s, 38 beats; the reverb tail after the last chord runs over the start
  bgMenu: { start: 0.150, length: 19.038, fadeIn: 0.005, tail: 1.75 },
  // ≈85 bpm (bar 2.830 s): 1.4 s intro riser, 4-bar body from the first downbeat (1.44 s), then a fade-out.
  // The loop is the body only (no fade-in / fade-out dip), 40 ms equal-power crossfade just before the downbeat.
  bgGame: { start: 1.400, length: 11.320, fadeIn: 0.04, tail: 0.04 },
};

const FALLBACK: Record<string, string> = { MU2: 'MU1', MU4: 'MU3' };

interface Track { code: string; gain: GainNode; stop(at: number): void }

export class Music {
  private cur: Track | null = null;
  private want: string | null = null;
  private looped = new WeakSet<Clip>();

  constructor(private sys: AudioSystem, private samples: Samples) {}

  get code(): string | null { return this.want; }

  /** Switch to `code` (or silence with null). Safe to call every frame with the same code. */
  play(code: string | null): void {
    code = this.resolve(code);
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
    void this.samples.load(code).then(() => { if (this.want === code && !this.cur) this.start(code); });
  }

  /** Re-start after the context appears (the first interaction) with whatever was requested. */
  resume(): void { const c = this.want; this.want = null; this.play(c); }

  /** Fetch + decode a track ahead of time (e.g. the race music while in the menus). */
  preload(code: string): void { const c = this.resolve(code); if (c && this.sys.ctx) void this.samples.load(c); }

  /** The code that will actually play: its fallback when it has no file, null when neither has one. */
  private resolve(code: string | null): string | null {
    if (!code) return null;
    if (this.samples.has(code)) return code;
    const fb = FALLBACK[code];
    if (fb && this.samples.has(fb)) return fb;
    this.samples.placeholder(code);
    return null;
  }

  private start(code: string): void {
    const clip = this.samples.pick(code);
    if (!clip) return;
    const ctx = this.sys.ctx!, t = ctx.currentTime;
    if (!this.looped.has(clip)) {
      clip.buf = makeLoop(ctx, clip.buf, LOOPS[clip.name] ?? autoLoop(clip.buf));   // the original is released
      this.looped.add(clip);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.setTargetAtTime(1, t, 0.4);
    gain.connect(this.sys.music);
    const src = ctx.createBufferSource();
    src.buffer = clip.buf; src.loop = true;
    const g = ctx.createGain(); g.gain.value = clip.gain;
    src.connect(g).connect(gain);
    src.start(t);
    this.cur = { code, gain, stop: (at) => { src.stop(at); setTimeout(() => gain.disconnect(), (at - ctx.currentTime) * 1000 + 100); } };
  }
}

/** Loop buffer from `buf` (see the class comment). Clamped to the file, so loose loop points can't throw. */
function makeLoop(ctx: BaseAudioContext, buf: AudioBuffer, p: LoopPoints): AudioBuffer {
  const sr = buf.sampleRate, len = buf.length;
  const a = Math.min(len - 1, Math.max(0, Math.round(p.start * sr)));
  const n = Math.max(1, Math.min(len - a, Math.round(p.length * sr)));
  const b = a + n;
  const fin = Math.max(1, Math.round(p.fadeIn * sr));
  const tail = Math.max(0, Math.min(len - b, n, Math.round(p.tail * sr)));
  const out = ctx.createBuffer(buf.numberOfChannels, n, sr);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c), y = out.getChannelData(c);
    y.set(x.subarray(a, b));
    for (let i = 0; i < fin && i < n; i++) y[i] *= Math.sin((Math.PI / 2) * (i / fin));
    for (let i = 0; i < tail; i++) y[i] += x[b + i] * Math.cos((Math.PI / 2) * (i / tail));
  }
  return out;
}

/** Loop points for a file without measured ones: first to last audible sample (−60 dB), 1 s crossfade over the end. */
function autoLoop(buf: AudioBuffer): LoopPoints {
  const sr = buf.sampleRate, len = buf.length, chans = [...Array(buf.numberOfChannels).keys()].map((c) => buf.getChannelData(c));
  const loud = (i: number) => chans.some((x) => Math.abs(x[i]) > 0.001);
  let first = 0; while (first < len - 1 && !loud(first)) first++;
  let last = len - 1; while (last > first && !loud(last)) last--;
  const fade = Math.min(1, (last - first) / sr / 4);
  return { start: first / sr, length: (last - first) / sr - fade, fadeIn: fade, tail: fade };
}
