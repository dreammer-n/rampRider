import type { ObstacleSpec } from '../../obstacles/kinds';
import type { MachineKind, MachineSpec } from '../../obstacles/machineKinds';
import { Composer } from '../../track/compose';
import { flattenFrames, RING_R, type Bill, type LevelElements } from '../../track/elements';
import type { GeneratedLevel } from '../../track/generator';
import type { Segment } from '../../track/path';
import { flight, speedProfile } from '../../track/rideModel';
import * as S from '../../track/shapes';
import { setSpawnSpeeds } from '../../track/spawnSpeed';

/** Road width of the short levels (m). */
export const W = 9;
/** Height of the raised edges (1 = the plain block): higher in bends, and never lower where a bend runs out. */
const EDGE = 1.5, EDGE_BEND = 2.4;
/** A respawn rolls off at least this fast (m/s): back in the ride at once. */
const ROLL = 14;
type Kind = MachineKind | 'cone';
type Opts = Omit<Partial<MachineSpec>, 'kind'>;

/**
 * One hand-written short level (2026-12-25): the road from the Composer, plus everything placed on it by segment name.
 * `level()` turns it into the data the game rides (same shape as the old seeded generator's).
 */
export class Road {
  readonly c = new Composer(W);
  private places: { seg: string; u: number; o: Opts & { kind: Kind } }[] = [];
  private hoops: { seg: string; u: number; h: number; x: number }[] = [];
  private arcs: { jump: string; at: number[] }[] = [];
  private lines: { seg: string; u0: number; u1: number; x: (k: number) => number; h: number }[] = [];
  get v(): number { return this.c.v; }

  add(...s: Segment[]): this { this.c.add(...s); return this; }
  road(name: string, len: number, extra: Partial<Segment> = {}): this { this.c.straight(name, len, extra); return this; }
  /** Checkpoint with a short calm stretch; `roll` = speed a respawn starts with. */
  cp(name: string, len = 34, roll = ROLL): this { this.c.straight(name, len, { checkpoint: true, spawnSpeed: roll }); return this; }
  /** Dark road with `n` boost pads in a row. */
  turbo(name: string, n: number): this { for (let i = 1; i <= n; i++) this.c.straight(`${name}_${i}`, 12, { surface: 'turbo', boost: 0.4 }); return this; }
  /** One bend, sized for the speed; R is only the least radius. */
  bend(name: string, turnDeg: number, R: number, bankDeg = 16, extra: Partial<Segment> = {}): this { this.c.add(S.bend(name, turnDeg, R, extra.width ?? W, bankDeg, this.v, extra)); return this; }
  /** A gap with lift fans under it; the far side lies `drop` m lower. */
  fan(name: string, len: number, size: number, land: number, drop: number): this {
    this.c.add({ name, len, width: W, section: 'none', fallBelow: 10 }, { name: name + '_land', len: land, width: W + 3, startDrop: drop, fallBelow: 14 });
    return this.put(name, 0.5, 'liftfan', { size, len: len + 4 });
  }
  /** Rotating bridge: `tilt[i]` = how far (deg) each deck swings. Small first and last: a big step at the join would let the bike slip under. */
  roller(name: string, tilt: number[], period: number, lag: number): this { return this.decks(name, 'rocker', tilt.length, 24, 0, 0, (i) => ({ size: tilt[i], period, phase: i * lag })); }
  /** `n` moving decks in a row, each `len` m; `o(i)` = settings of the i-th. */
  decks(name: string, kind: 'rocker' | 'tilter', n: number, len: number, gap: number, step: number, o: (i: number) => Opts): this {
    this.c.add(...S.movingDecks(name, n, len, gap, step, W));
    for (let i = 0; i < n; i++) this.put(`${name}_${i + 1}`, 0.5, kind, { len, ...o(i) });
    return this;
  }
  /** Field of loose tiles, two side by side; the free side changes row by row, and it runs ahead of the rider. */
  tiles(name: string, rows: number, period: number, len = 8): this {
    this.c.add(...S.movingDecks(name, rows, len, 0, 0, W));
    for (let i = 0; i < rows; i++) for (const k of [-1, 1]) this.put(`${name}_${i + 1}`, 0.5, 'tile', { x: (k * W) / 4, width: W / 2, len, period, phase: (k > 0 ? 0.5 : 0) * period - i * 0.25 });
    return this;
  }
  jump(...a: Parameters<Composer['jump']>): this { this.c.jump(...a); return this; }
  mega(name: string, h: number): this { this.c.mega(name, h); return this; }

  put(seg: string, u: number, kind: Kind, o: Opts = {}): this { this.places.push({ seg, u, o: { ...o, kind } }); return this; }
  /** Row of three pillar holes; one lane stays free, another one each time (`wild`). */
  pillars(seg: string, u: number, o: Opts): this { for (const lane of [0, 1, 2]) this.put(seg, u, 'pillar', { x: (lane - 1) * 2.9, lane, wild: 1, ...o }); return this; }
  /** Hoop standing over the road (`h` = height of its middle). */
  ring(seg: string, u: number, h = 1.7, x = 0): this { this.hoops.push({ seg, u, h, x }); return this; }
  /** Hoops along the flight of a jump, at these shares of the time in the air. */
  arc(jump: string, ...at: number[]): this { this.arcs.push({ jump, at }); return this; }
  /** Line of five bills. */
  cash(seg: string, u0: number, u1: number, x: number | ((k: number) => number) = 0, h = 0.9): this {
    this.lines.push({ seg, u0, u1, x: typeof x === 'number' ? () => x : x, h }); return this;
  }

  level(): GeneratedLevel {
    const { c } = this;
    c.finish();
    const flat = (s?: Segment) => !s || s.section === 'halfpipe' || !!s.loop, gap = (s?: Segment) => !s || s.section === 'none';
    for (const s of c.segs) if (!flat(s) && !gap(s)) s.berm = Math.max(s.berm ?? EDGE, s.turn || s.split || s.fork ? EDGE_BEND : EDGE);
    c.segs.forEach((s, i) => {
      if (flat(s) || gap(s)) return;
      const end = (o?: Segment) => (gap(o) ? s.berm! : flat(o) ? 1 : Math.max(s.berm!, o!.berm!));
      s.bermIn = end(c.segs[i - 1]); s.bermOut = end(c.segs[i + 1]);
    });
    setSpawnSpeeds(c.segs, c.jumps);
    const F = flattenFrames(c.segs), v = speedProfile(F.frames, (i) => F.gap[i] === 1, (i) => F.boost[i] === 1);
    const el: LevelElements = { obstacles: [], rings: [], boosts: [], sections: [], cash: [] };
    const frameOf = (seg: string, u: number): number => {
      const i = c.segs.findIndex((s) => s.name === seg);
      if (i < 0) throw new Error(`short level: no segment "${seg}"`);
      return Math.round(F.first[i] + (F.last[i] - F.first[i]) * u);
    };
    for (const p of this.places) {
      const frame = frameOf(p.seg, p.u);
      el.obstacles.push({ frame, x: 0, side: 1, phase: 0, period: 0, width: F.frames[frame].width, yaw: 0, size: 0, ...p.o } as ObstacleSpec);
    }
    el.obstacles.sort((a, b) => a.frame - b.frame);
    for (const r of this.hoops) {
      const f = F.frames[frameOf(r.seg, r.u)], p = f.pos.clone().addScaledVector(f.right, r.x).addScaledVector(f.up, r.h);
      el.rings.push({ pos: [p.x, p.y, p.z], dir: [f.fwd.x, f.fwd.y, f.fwd.z], r: RING_R });
    }
    for (const a of this.arcs) {
      const j = c.jumps.find((q) => q.name === a.jump)!, L = F.frames[frameOf(`${a.jump}_lip`, 1)], fl = flight(j.vLip, (j.angle * Math.PI) / 180);
      const hz = Math.hypot(L.fwd.x, L.fwd.z), dx = L.fwd.x / hz, dz = L.fwd.z / hz;
      let end = 0;                                                    // time back down to the landing's top
      while (end < fl.n - 1 && (fl.slope[end] > 0 || fl.x[end] < j.gap)) end++;
      for (const at of a.at) {
        const i = Math.round(end * at), s = Math.hypot(1, fl.slope[i]);
        el.rings.push({ pos: [L.pos.x + dx * fl.x[i], L.pos.y + fl.y[i] + 1.1, L.pos.z + dz * fl.x[i]], dir: [dx / s, fl.slope[i] / s, dz / s], r: RING_R });
      }
    }
    for (const l of this.lines) for (let k = 0; k < 5; k++) el.cash!.push({ frame: frameOf(l.seg, l.u0 + ((l.u1 - l.u0) * k) / 4), x: l.x(k), y: l.h } as Bill);
    c.segs.forEach((s, i) => { if (s.boost !== undefined) el.boosts.push({ frame: Math.round(F.first[i] + (F.last[i] - F.first[i]) * s.boost), x: 0, len: 5, w: (s.width ?? W) - 2 }); });
    // sections (test riders, hints, reports): obstacles that follow one another within 60 m belong together
    for (const o of el.obstacles) {
      const lead = o.kind === 'gate' ? 170 : 16;                        // a gate shuts completely: the speed for it is chosen early
      const last = el.sections[el.sections.length - 1];
      if (last && o.frame - last.f1 < 120) last.f1 = o.frame + 10;
      else el.sections.push({ name: `sec${el.sections.length + 1}`, f0: Math.max(0, o.frame - lead), f1: o.frame + 10, kinds: o.kind, v: v[Math.max(0, o.frame - lead)], check: { phases: 0, passed: 0, worstK: 1, ok: true }, removed: 0 });
    }
    return { segments: c.segs, predictedSec: c.t, jumps: c.jumps, log: [], elements: el };
  }
}
