import { AudioSystem } from './AudioSystem';
import { noise, tone, vary, type Synth } from './synth';
import type { Samples } from './samples';
import type { ObstacleSoundEvent } from '../obstacles/Obstacles';
import type { ObstacleKind } from '../obstacles/kinds';

/**
 * Obstacle sounds (docs/AUDIO.md "Obstacles"): ONE sound per contact, chosen by the obstacle's material, scaled by the
 * impact speed (volume and brightness), random pitch ±5 %. Provided files (assets/sounds/obstacles, codes O1–O4) for the
 * cone, barrel and metal hits (no code version of those); code recipes for the rest (crate, barrier, roller). Nothing continuous (no slide / roll / pass whooshes): clean
 * and consistent on purpose. One-shots share a pool of 6 positional voices; a new sound takes a free voice or steals
 * the quietest / oldest one (quick fade), so tumbling piles never stack up.
 */
const MAX_VOICES = 6;
const HEAR = 90;              // m: sounds farther than this from the listener are skipped

type Material = 'plastic' | 'drum' | 'wood' | 'concrete' | 'metal' | 'heavy';
const MATERIAL: Record<ObstacleKind, Material> = {
  cone: 'plastic', barrel: 'drum', crate: 'wood', barrier: 'concrete',
  hammer: 'metal', spinner: 'metal', pusher: 'metal', crusher: 'heavy', roller: 'heavy', void: 'concrete',
  slider: 'metal', gate: 'metal', hammers: 'heavy', crossbar: 'metal', pillar: 'heavy', drum: 'heavy', ball: 'plastic',
  sidefan: 'metal', liftfan: 'metal', rocker: 'metal', tilter: 'metal', tile: 'concrete', bouncer: 'plastic',
};
/** reference speed (m/s) for full intensity, per material */
const REF: Record<Material, number> = { plastic: 6, drum: 7, wood: 7, concrete: 12, metal: 10, heavy: 12 };
const LEN: Record<Material, number> = { plastic: 0.5, drum: 0.8, wood: 0.12, concrete: 0.4, metal: 1.2, heavy: 0.7 };
/** provided file per obstacle kind (codes.ts) */
const FILE: Partial<Record<ObstacleKind, string>> = { cone: 'O1', barrel: 'O2', spinner: 'O3', pusher: 'O3', hammer: 'O4' };
export const OBSTACLE_CODES = ['O1', 'O2', 'O3', 'O4'];

interface Slot { pan: PannerNode; g: GainNode | null; until: number; level: number }

export class ObstacleSounds {
  private slots: Slot[] = [];
  private s: Synth;
  private lx = 0; private ly = 0; private lz = 0;
  /** debug: one-shots played / voices stolen since start */
  played = 0;
  stolen = 0;

  constructor(private sys: AudioSystem, private samples: Samples) {
    this.s = { ctx: sys.ctx!, noise: sys.noise };
    for (const c of OBSTACLE_CODES) if (samples.has(c)) void samples.load(c);
    for (let i = 0; i < MAX_VOICES; i++) {
      const pan = sys.panner(7, 1);
      pan.connect(sys.sfx);
      this.slots.push({ pan, g: null, until: 0, level: 0 });
    }
  }

  setListener(x: number, y: number, z: number): void { this.lx = x; this.ly = y; this.lz = z; }

  /** One contact from the obstacle runtime. */
  event(e: ObstacleSoundEvent): void {
    if (!this.sys.ready) return;
    const dx = e.x - this.lx, dy = e.y - this.ly, dz = e.z - this.lz;
    if (dx * dx + dy * dy + dz * dz > HEAR * HEAR) return;
    const mat = MATERIAL[e.kind] ?? 'plastic';
    const i = Math.min(1, e.speed / REF[mat]);
    if (i < 0.08) return;
    const g = this.voice(0.15 + 0.85 * i, e.x, e.y, e.z, LEN[mat]);
    if (!g) return;
    const t = this.sys.now + 0.003, p = vary(0.05), v = Math.pow(i, 1.1), br = 0.6 + 0.7 * i, s = this.s;
    const code = FILE[e.kind];
    if (code) {
      // provided file only (no code version); still decoding or missing: nothing
      if (!this.samples.pick(code)) return;
      // the provided file: louder and brighter the harder the hit
      const lp = s.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 1800 + 14000 * i * i; lp.Q.value = 0.5;
      lp.connect(g);
      this.samples.play(code, lp, 0.25 + 0.75 * v, p, t);
      return;
    }
    switch (mat) {
      case 'wood':           // crate: wooden knock, a little crack on hard hits
        tone(s, g, t, 265 * p, 190 * p, 0.07, 0.42 * v, { type: 'triangle' });
        tone(s, g, t, 610 * p, 480 * p, 0.04, 0.12 * v * br, { type: 'triangle' });
        noise(s, g, t, { type: 'bandpass', f: 1100 * p * br, q: 5, dur: 0.03, vol: 0.16 * v * br });
        break;
      case 'concrete':       // barrier: heavy low thud
        tone(s, g, t, 62 * p, 36 * p, 0.4, 0.7 * v);
        noise(s, g, t, { type: 'lowpass', f: 260 * br, dur: 0.12, vol: 0.3 * v });
        break;
      case 'heavy':          // rolling cylinder: deep boom
        tone(s, g, t, 50 * p, 30 * p, 0.7, 0.8 * v);
        tone(s, g, t, 140 * p, 90 * p, 0.25, 0.25 * v, { type: 'triangle', lp: 700 });
        break;
    }
  }

  /** A voice for a one-shot at (x, y, z): free, or steal the quietest / oldest. Returns its fresh input gain. */
  private voice(level: number, x: number, y: number, z: number, len: number): GainNode | null {
    const now = this.sys.now;
    let best: Slot | null = null, score = Infinity;
    for (const sl of this.slots) {
      if (sl.until <= now) { best = sl; score = -1; break; }
      const left = (sl.until - now) / len, sc = sl.level * left;
      if (sc < score) { score = sc; best = sl; }
    }
    if (!best || (score >= 0 && score > level)) return null;   // everything playing is louder: drop this one
    if (best.g && best.until > now) {
      const old = best.g;
      old.gain.cancelScheduledValues(now);
      old.gain.setTargetAtTime(0, now, 0.006);
      setTimeout(() => old.disconnect(), 80);
      this.stolen++;
    }
    const g = this.sys.ctx!.createGain();
    g.connect(best.pan);
    AudioSystem.place(best.pan, x, y, z, now, true);
    best.g = g; best.until = now + len; best.level = level;
    this.played++;
    return g;
  }

  /** debug: voices busy now */
  busy(): number { const now = this.sys.now; let n = 0; for (const s of this.slots) if (s.until > now) n++; return n; }
}
