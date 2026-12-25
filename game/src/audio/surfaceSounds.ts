import type { AudioSystem } from './AudioSystem';
import type { Surface } from '../bike/bikeConfig';

/**
 * Rolling sound of the special roads (code-made): filtered noise, chopped at the rate the wheels cross the boards,
 * plates or panes. The grey road stays silent (the engine covers it).
 */
interface Roll { type: BiquadFilterType; f: number; q: number; vol: number; every: number; depth: number; }
const ROLL: Partial<Record<Surface, Roll>> = {
  wood: { type: 'lowpass', f: 460, q: 1.4, vol: 0.34, every: 2, depth: 0.95 },
  metal: { type: 'bandpass', f: 1250, q: 1.6, vol: 0.2, every: 2, depth: 0.8 },
  glass: { type: 'bandpass', f: 2900, q: 5, vol: 0.13, every: 3, depth: 0.45 },
  dirt: { type: 'lowpass', f: 300, q: 0.9, vol: 0.42, every: 4.5, depth: 0.5 },
  ice: { type: 'bandpass', f: 4200, q: 2.4, vol: 0.1, every: 9, depth: 0.5 },
  rainbow: { type: 'bandpass', f: 980, q: 7, vol: 0.18, every: 2, depth: 0.9 },
  turbo: { type: 'bandpass', f: 720, q: 3.2, vol: 0.16, every: 1.3, depth: 0.6 },
};

export class SurfaceSounds {
  private filter: BiquadFilterNode;
  private chop: GainNode;
  private depth: GainNode;
  private lfo: OscillatorNode;
  private out: GainNode;
  private on = false;
  private kind: Surface = 'concrete';

  constructor(private sys: AudioSystem) {
    const ctx = sys.ctx!;
    this.filter = ctx.createBiquadFilter(); this.chop = ctx.createGain(); this.depth = ctx.createGain(); this.lfo = ctx.createOscillator(); this.out = ctx.createGain();
    this.out.gain.value = 0; this.lfo.type = 'triangle';
    this.lfo.connect(this.depth).connect(this.chop.gain);
    this.filter.connect(this.chop).connect(this.out).connect(sys.sfx);
  }

  /** Per rendered frame. `speed` = 0 in the air, crashed or outside a ride. */
  update(surface: Surface, speed: number): void {
    const r = speed > 1 ? ROLL[surface] : undefined, t = this.sys.now;
    if (r && !this.on) {
      this.on = true;
      const src = this.sys.ctx!.createBufferSource();
      src.buffer = this.sys.noise; src.loop = true; src.connect(this.filter); src.start(); this.lfo.start();
    }
    if (!this.on) return;
    if (r) {
      if (surface !== this.kind) {
        this.kind = surface;
        this.filter.type = r.type; this.filter.frequency.setValueAtTime(r.f, t); this.filter.Q.setValueAtTime(r.q, t);
        this.chop.gain.setValueAtTime(1 - r.depth / 2, t); this.depth.gain.setValueAtTime(r.depth / 2, t);
      }
      this.lfo.frequency.setTargetAtTime(Math.min(28, speed / r.every), t, 0.05);
    }
    this.out.gain.setTargetAtTime(r ? r.vol * Math.min(1, speed / 24) : 0, t, r ? 0.05 : 0.03);
  }
}
