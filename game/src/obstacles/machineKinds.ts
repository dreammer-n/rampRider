import type { ObstacleSpec } from './kinds';

/**
 * The machines of the short levels (2026-12-24): sizes and motion as pure functions of the level clock, in the anchor
 * frame's coordinates (x + = right, y up, z forward). The clean-line check, the runtime (Machines.ts) and the test riders
 * read the same functions. `size` is the one difficulty number per machine (meaning below); 0 = the easy form.
 */
export type MachineKind =
  | 'slider'   // a panel shuttles between the two halves of the road; the other half is always open
  | 'gate'     // two telescoping doors close from the sides until they meet: time it, the lamps on the beam count down
  | 'hammers'  // two hammers swing apart and together: middle open, then both edges open
  | 'crossbar' // a tower beside the road turns two arms over it; the far side always stays clear
  | 'pillar'   // pops up out of the road, sinks back
  | 'drum'     // a drum rolls from edge to edge on rails
  | 'ball'     // bounces across the road; bumps the bike, only a hard hit is a crash
  | 'sidefan'  // blows the bike sideways; never a crash
  | 'liftfan'  // under a gap: carries the bike over it
  | 'rocker'   // bridge deck that turns about its long axis in ring bearings
  | 'tilter'   // floating deck: level, warns, tips to one side, comes back
  | 'tile'     // piece of road that shakes, drops away and comes back
  | 'bouncer'; // trampoline set into the road: throws the bike up; never a crash
export const MACHINES: readonly MachineKind[] = ['slider', 'gate', 'hammers', 'crossbar', 'pillar', 'drum', 'ball', 'sidefan', 'liftfan', 'rocker', 'tilter', 'tile', 'bouncer'];
export const isMachine = (k: string): k is MachineKind => (MACHINES as readonly string[]).includes(k);
/** Machines the bike rides on. */
export const isDeck = (k: string): boolean => k === 'rocker' || k === 'tilter' || k === 'tile';
/** Machines that push but never crash the bike. */
export const isFan = (k: string): boolean => k === 'sidefan' || k === 'liftfan' || k === 'bouncer';

export interface MachineSpec extends ObstacleSpec {
  kind: MachineKind;
  size: number;       // slider: share of the road covered beyond 0.42; ball: extra bounce height; decks: tip angle (deg); bouncer: extra throw (m/s)
  len?: number;       // decks, tiles, lift fan: length along the road (m)
  wild?: number;      // irregular rhythm, 1..3 = which one (see beat()); unset = every cycle the same
  lane?: number;      // pillar in a row of three with `wild`: 0 left, 1 middle, 2 right; one of the three stays down each time
}

/** Frames and towers stand this far outside the riding width (m), on brackets beside the edge blocks. */
export const OUT = 2.3;

export const M = {
  slider: { cover: 0.42, h: 2.7, t: 0.34, post: 0.55, warn: 0.13 },
  gate: { h: 2.6, t: 0.3, tuck: 0.4, lap: 0.3, wait: 0.5, warn: 0.12 },
  hammers: { pivotY: 6.6, arm: 5.2, headR: 0.72, headHalf: 0.85 },
  crossbar: { post: 0.62, armY: 1.0, armR: 0.17, upperY: 3.05, reach: 0.6 },
  pillar: { half: 0.55, h: 2.5, warn: 0.12 },
  drum: { r: 0.85, half: 1.5 },
  ball: { r: 1.15, hop: 2.6 },
  sidefan: { r: 2.7, zone: 7, push: 3.4 },
  liftfan: { r: 3.6, rise: 3.2, every: 14 },
  tile: { warn: 0.16, drop: 9 },
  tilter: { warn: 0.12 },
  bouncer: { len: 3.6, v: 8.2 },
};
const TAU = Math.PI * 2;
const sm = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Phase 0..1 of a machine's cycle. */
export const cycle = (o: ObstacleSpec, t: number): number => { const u = ((t + o.phase) / o.period) % 1; return u < 0 ? u + 1 : u; };

/**
 * Irregular rhythm (2026-12-25, `wild`): four beats of different length, then the same four again. Only the quiet wait
 * at the start of a beat gets longer or shorter; the warning and the move after it always take the same time, so it can
 * surprise but never cheat, and every run of a level meets the same pattern. The number of the beat is left in `beatNo`.
 */
export const BEATS = 4;
const WAITS = [[0.55, 1.5, 0.75, 1.2], [1.45, 0.6, 1.3, 0.65], [0.75, 1.2, 0.5, 1.55]];
let beatNo = 0;
/** Phase 0..1 of the current beat of `P` seconds, `rest` = share of it that is quiet wait. */
function beat(o: ObstacleSpec, t: number, rest: number, P = o.period): number {
  const x0 = (t + o.phase) / P, wild = (o as MachineSpec).wild;
  if (!wild) { beatNo = Math.floor(x0); return x0 - beatNo; }
  const w = WAITS[wild % 3];
  let x = x0 - Math.floor(x0 / BEATS) * BEATS;
  for (beatNo = 0; ; beatNo++) {
    const r = rest * w[beatNo], L = r + 1 - rest;
    if (x < L || beatNo === BEATS - 1) return Math.min(0.99999, x < r ? x / w[beatNo] : x - r + rest);
    x -= L;
  }
}
/** Seconds until a machine's motion repeats. */
export const repeatsAfter = (o: ObstacleSpec): number => o.period * ((o as MachineSpec).wild ? BEATS : 1);

/** Slider: −1 (left half) … +1 (right half): waits, warns, crosses; wild: on some beats it only feints and goes back. */
const FEINT = [[0, 1, 0, 1], [0, 0, 1, 1], [1, 0, 1, 0]], SLIDE = 0.68;
export function sliderAt(o: ObstacleSpec, t: number): number {
  const u = beat(o, t, SLIDE - 2 * M.slider.warn, o.period / 2), f = FEINT[((o as MachineSpec).wild ?? 0) % 3], wild = !!(o as MachineSpec).wild;
  let side = -1;
  if (!wild) side = beatNo & 1 ? 1 : -1;
  else for (let i = 0; i < beatNo; i++) if (!f[i]) side = -side;
  const v = Math.max(0, (u - SLIDE) / (1 - SLIDE));
  return wild && f[beatNo] ? side * (1 - 0.6 * Math.sin(Math.PI * sm(v))) : side * (1 - 2 * sm(v));
}
/** Slider about to move or moving (lamps). */
export const sliderWarn = (o: ObstacleSpec, t: number): boolean => beat(o, t, SLIDE - 2 * M.slider.warn, o.period / 2) > SLIDE - 2 * M.slider.warn;
export const sliderHalf = (o: MachineSpec): number => ((M.slider.cover + o.size) * o.width) / 2;
export const sliderX = (o: MachineSpec, t: number): number => o.x + sliderAt(o, t) * (o.width / 2 - sliderHalf(o));

/** Gate: 0 open … 1 shut (the doors touch). Open 50 % (the last 12 % with a warning), shuts in 10 %, shut 22 %, opens 18 %. */
const GFEINT = [[0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], GWAIT = M.gate.wait - M.gate.warn;
export function gateShut(o: ObstacleSpec, t: number): number {
  const u = beat(o, t, GWAIT), a = M.gate.wait, wild = (o as MachineSpec).wild;
  if (u < a) return 0;
  if (wild && GFEINT[wild % 3][beatNo]) return 0.42 * Math.sin(Math.PI * sm((u - a) / (1 - a)));   // a feint: half way, and back
  return u < a + 0.1 ? sm((u - a) / 0.1) : u < 0.82 ? 1 : 1 - sm((u - 0.82) / 0.18);
}
/** Lamps of the gate, 0..5: how many are still green (5 = just opened, 0 = shutting or shut). */
export function gateLamps(o: ObstacleSpec, t: number): number {
  const u = beat(o, t, GWAIT);
  return u < M.gate.wait ? Math.ceil(5 * (1 - u / M.gate.wait)) : 0;
}
export const gateWarn = (o: ObstacleSpec, t: number): boolean => { const u = beat(o, t, GWAIT); return u > GWAIT && u < M.gate.wait; };
/** Half of the open middle right now (m): 0 when the doors meet. */
export const gateHalfGap = (o: MachineSpec, t: number): number => (o.width / 2 - M.gate.tuck) * (1 - gateShut(o, t));
/** Each door is two leaves, one behind the other: the leaf's width, and where the outer one starts. */
export const gateLeaf = (o: ObstacleSpec): number => (o.width / 2 + 0.55 + M.gate.lap) / 2;
export const gateOuter = (o: MachineSpec, t: number): number => { const s = gateShut(o, t); return gateHalfGap(o, t) + 0.12 + (gateLeaf(o) - M.gate.lap - 0.12) * s; };

/** Double hammers: distance of the heads from the middle. They swing out (middle open) and in (edges open). */
export function hammersX(o: ObstacleSpec, t: number): number {
  const lo = M.hammers.headR + 0.12, hi = o.width / 2 - 0.35;
  if ((o as MachineSpec).wild) {                                    // wild: they hang at either end for a while, then swing
    const v = sm((beat(o, t, 0.44, o.period / 2) - 0.44) / 0.56), out = beatNo & 1 ? v : 1 - v;
    return lo + (hi - lo) * out;
  }
  return lo + (hi - lo) * (0.5 + 0.5 * Math.cos(TAU * cycle(o, t)));
}
export const hammersPivot = (o: ObstacleSpec): number => (M.hammers.headR + 0.12 + o.width / 2 - 0.35) / 2;
export const hammersAngle = (o: ObstacleSpec, t: number): number => Math.asin(Math.max(-0.95, Math.min(0.95, (hammersX(o, t) - hammersPivot(o)) / M.hammers.arm)));

/** Crossbar: angle of the first arm about the tower (0 = pointing along the road). Tower on edge `side`. Wild: hesitates and rushes. */
export const crossbarAngle = (o: ObstacleSpec, t: number): number => { const u = cycle(o, t); return -o.side * TAU * ((o as MachineSpec).wild ? u + 0.055 * Math.sin(2 * TAU * u) : u); };
export const crossbarPost = (o: ObstacleSpec): number => o.side * (o.width / 2 + OUT);
export const crossbarReach = (o: MachineSpec): number => o.width * (M.crossbar.reach - 0.06 + o.size) + OUT;

/** Pillar: 0 sunk … 1 up. Down 44 %, up in 7 %, up 37 %, sinks in 12 %. Wild row: each time another lane stays down (its lamps stay green). */
const FREE = [[1, 0, 2, 1], [0, 2, 1, 2], [2, 1, 0, 0]], PWAIT = 0.44 - M.pillar.warn;
const pillarRests = (o: MachineSpec): boolean => !!o.wild && o.lane !== undefined && FREE[o.wild % 3][beatNo] === o.lane;
export function pillarUp(o: ObstacleSpec, t: number): number {
  const u = beat(o, t, PWAIT);
  return pillarRests(o as MachineSpec) ? 0 : u < 0.44 ? 0 : u < 0.51 ? sm((u - 0.44) / 0.07) : u < 0.88 ? 1 : 1 - sm((u - 0.88) / 0.12);
}
export const pillarWarn = (o: ObstacleSpec, t: number): boolean => beat(o, t, PWAIT) > PWAIT && !pillarRests(o as MachineSpec);

export function drumX(o: ObstacleSpec, t: number): number {
  const A = o.width / 2 - M.drum.r - 0.05;
  if (!(o as MachineSpec).wild) return o.x + A * Math.sin(TAU * cycle(o, t));
  const v = sm((beat(o, t, 0.3, o.period / 2) - 0.3) / 0.7);        // wild: rests at the edges, longer or shorter
  return o.x + A * (beatNo & 1 ? 1 - 2 * v : -1 + 2 * v);
}

/**
 * Ball: crosses the road and back in one period, two bounces each way; writes [x, y of its centre]. Wild: eight bounces
 * between the three painted marks, some on the spot, some high, some low.
 */
const WALK = [[-1, 0, 0, 1, 1, 0, 1, 0], [1, 0, -1, 0, 0, 1, 1, 0], [0, 1, 0, -1, -1, 0, 1, 1]], HOP = [1, 1.45, 0.8, 1.2, 0.95, 1.5, 0.85, 1.25];
export function ballAt(o: MachineSpec, t: number, out: number[] | Float32Array): void {
  if (o.wild) {
    const x = (((t + o.phase) / o.period) * 4) % 8, y = x < 0 ? x + 8 : x, i = Math.floor(y) & 7, k = y - i, w = WALK[o.wild % 3];
    out[0] = o.x + (o.width / 2 - 0.4) * (w[i] + (w[(i + 1) & 7] - w[i]) * k);
    out[1] = M.ball.r + (M.ball.hop + o.size) * HOP[i] * 4 * k * (1 - k);
    return;
  }
  const u = cycle(o, t), A = o.width / 2 - 0.4, k = (u * 4) % 1;
  out[0] = o.x + A * (u < 0.5 ? -1 + 4 * u : 3 - 4 * u);
  out[1] = M.ball.r + (M.ball.hop + o.size) * 4 * k * (1 - k);
}

/** Fan strength 0..1. Period 0: always on; otherwise on 60 % of the time, winding up and down. */
export function fanPower(o: ObstacleSpec, t: number): number {
  if (!(o.period > 0)) return 1;
  const u = beat(o, t, 0.6);
  return u < 0.12 ? sm(u / 0.12) : u < 0.6 ? 1 : u < 0.74 ? 1 - sm((u - 0.6) / 0.14) : 0;
}

/** Side a tilter tips to on this beat: left and right in turn; wild: sometimes the same side again. */
const TREST = 0.52 - M.tilter.warn * 2, TILT = [[1, 1, -1, 1], [-1, 1, 1, -1], [1, -1, -1, -1]];
const tiltSide = (o: MachineSpec): number => (o.wild ? TILT[o.wild % 3][beatNo] : beatNo & 1 ? -1 : 1);
/** Deck roll (rad, + = right edge down). Rocker: swings all the time. Tilter: level 52 %, tips, holds, comes back (alternating sides). */
export function deckRoll(o: MachineSpec, t: number): number {
  const A = (o.size * Math.PI) / 180;
  if (o.kind === 'rocker') return A * Math.sin(TAU * cycle(o, t));
  const u = beat(o, t, TREST, o.period / 2), s = tiltSide(o);
  return s * A * (u < 0.52 ? 0 : u < 0.64 ? sm((u - 0.52) / 0.12) : u < 0.86 ? 1 : 1 - sm((u - 0.86) / 0.14));
}
export const deckWarn = (o: MachineSpec, t: number): number => {
  if (o.kind !== 'tilter') return 0;
  const u = beat(o, t, TREST, o.period / 2);
  return u > TREST && u < 0.86 ? tiltSide(o) : 0;
};
/** Tile: metres it has dropped. Solid 70 %, falls in 6 %, away 13 %, back in 11 %: neighbours are both solid 40 % of the time. */
export function tileDrop(o: ObstacleSpec, t: number): number {
  const u = cycle(o, t), D = M.tile.drop;
  return u < 0.7 ? 0 : u < 0.76 ? D * ((u - 0.7) / 0.06) ** 2 : u < 0.89 ? D : D * (1 - (u - 0.89) / 0.11) ** 3;   // (it settles softly: a wheel on it isn't thrown up)
}
export const tileWarn = (o: ObstacleSpec, t: number): boolean => { const u = cycle(o, t); return u > 0.7 - M.tile.warn && u < 0.76; };

const _b = [0, 0];
/** Collision capsules (see kinds.capsules) for the clean-line check, near misses and the crash rule. Fans and decks have none. */
export function machineCapsules(o: MachineSpec, t: number, put: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) => void): void {
  switch (o.kind) {
    case 'slider': {
      const x = sliderX(o, t), h = sliderHalf(o) - 0.2;
      put(x - h, 0.4, 0, x + h, 0.4, 0, 0.22); put(x - h, 1.4, 0, x + h, 1.4, 0, 0.22);
      break;
    }
    case 'gate': {
      const g = gateHalfGap(o, t) + 0.2, e = o.width / 2 + OUT;
      for (const s of [-1, 1]) { put(s * g, 0.4, 0, s * e, 0.4, 0, 0.2); put(s * g, 1.4, 0, s * e, 1.4, 0, 0.2); }
      break;
    }
    case 'hammers': {
      const H = M.hammers, a = hammersAngle(o, t), x = hammersPivot(o) + H.arm * Math.sin(a), y = H.pivotY - H.arm * Math.cos(a);
      for (const s of [-1, 1]) put(s * x, y, -H.headHalf, s * x, y, H.headHalf, H.headR);
      break;
    }
    case 'crossbar': {
      const C = M.crossbar, a = crossbarAngle(o, t), L = crossbarReach(o), px = crossbarPost(o), sx = Math.sin(a) * L, sz = Math.cos(a) * L;
      put(px - sx, C.armY, -sz, px + sx, C.armY, sz, C.armR);
      break;
    }
    case 'pillar': {
      const up = pillarUp(o, t);
      if (up > 0.06) put(o.x, 0, 0, o.x, Math.max(0.05, M.pillar.h * up - 0.5), 0, M.pillar.half * 1.05);
      break;
    }
    case 'drum': put(drumX(o, t), M.drum.r, -M.drum.half, drumX(o, t), M.drum.r, M.drum.half, M.drum.r); break;
    case 'ball': ballAt(o, t, _b); put(_b[0], _b[1], -0.01, _b[0], _b[1], 0.01, M.ball.r); break;
    case 'tile': if (tileDrop(o, t) > 0.15) put(o.x - o.width / 2 + 0.5, 0.4, -(o.len ?? 6) / 2 + 0.4, o.x - o.width / 2 + 0.5, 0.4, (o.len ?? 6) / 2 - 0.4, 0.2), put(o.x + o.width / 2 - 0.5, 0.4, -(o.len ?? 6) / 2 + 0.4, o.x + o.width / 2 - 0.5, 0.4, (o.len ?? 6) / 2 - 0.4, 0.2), put(o.x, 0.4, -(o.len ?? 6) / 2 + 0.4, o.x, 0.4, (o.len ?? 6) / 2 - 0.4, 0.4); break;
    default: break;
  }
}
