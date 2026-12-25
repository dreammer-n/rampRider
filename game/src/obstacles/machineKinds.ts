import type { ObstacleSpec } from './kinds';

/**
 * The machines of the short levels (2026-12-24): sizes and motion as pure functions of the level clock, in the anchor
 * frame's coordinates (x + = right, y up, z forward). The clean-line check, the runtime (Machines.ts) and the test riders
 * read the same functions. `size` is the one difficulty number per machine (meaning below); 0 = the easy form.
 */
export type MachineKind =
  | 'slider'   // a panel shuttles between the two halves of the road; the other half is always open
  | 'gate'     // two doors close from the sides but always leave a gap in the middle
  | 'hammers'  // two hammers swing apart and together: middle open, then both edges open
  | 'crossbar' // a tower beside the road turns two arms over it; the far side always stays clear
  | 'pillar'   // pops up out of the road, sinks back
  | 'drum'     // a drum rolls from edge to edge on rails
  | 'ball'     // bounces across the road; bumps the bike, only a hard hit is a crash
  | 'sidefan'  // blows the bike sideways; never a crash
  | 'liftfan'  // under a gap: carries the bike over it
  | 'rocker'   // bridge deck that turns about its long axis in ring bearings
  | 'tilter'   // floating deck: level, warns, tips to one side, comes back
  | 'tile';    // piece of road that shakes, drops away and comes back
export const MACHINES: readonly MachineKind[] = ['slider', 'gate', 'hammers', 'crossbar', 'pillar', 'drum', 'ball', 'sidefan', 'liftfan', 'rocker', 'tilter', 'tile'];
export const isMachine = (k: string): k is MachineKind => (MACHINES as readonly string[]).includes(k);
/** Machines the bike rides on. */
export const isDeck = (k: string): boolean => k === 'rocker' || k === 'tilter' || k === 'tile';
/** Machines that push but never crash the bike. */
export const isFan = (k: string): boolean => k === 'sidefan' || k === 'liftfan';

export interface MachineSpec extends ObstacleSpec {
  kind: MachineKind;
  size: number;       // slider: share of the road covered beyond 0.42; gate: m taken off the gap; ball: extra bounce height; decks: tip angle (deg)
  len?: number;       // decks, tiles, lift fan: length along the road (m)
}

/** Frames and towers stand this far outside the riding width (m), on brackets beside the edge blocks. */
export const OUT = 2.3;

export const M = {
  slider: { cover: 0.42, h: 2.7, t: 0.34, post: 0.55, warn: 0.13 },
  gate: { gap: 3.6, h: 2.6, t: 0.36, tuck: 0.5, warn: 0.1 },
  hammers: { pivotY: 6.6, arm: 5.2, headR: 0.72, headHalf: 0.85 },
  crossbar: { post: 0.62, armY: 1.0, armR: 0.17, upperY: 3.05, reach: 0.6 },
  pillar: { half: 0.55, h: 2.5, warn: 0.12 },
  drum: { r: 0.85, half: 1.5 },
  ball: { r: 1.15, hop: 2.6 },
  sidefan: { r: 2.7, zone: 7, push: 3.4 },
  liftfan: { r: 3.6, rise: 3.2, every: 14 },
  tile: { warn: 0.16, drop: 9 },
  tilter: { warn: 0.12 },
};
const TAU = Math.PI * 2;
const sm = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Phase 0..1 of a machine's cycle. */
export const cycle = (o: ObstacleSpec, t: number): number => { const u = ((t + o.phase) / o.period) % 1; return u < 0 ? u + 1 : u; };

/** Slider: −1 (left half) … +1 (right half): waits 34 %, crosses in 16 %, and back. */
export function sliderAt(o: ObstacleSpec, t: number): number {
  const u = cycle(o, t);
  return u < 0.34 ? -1 : u < 0.5 ? -1 + 2 * sm((u - 0.34) / 0.16) : u < 0.84 ? 1 : 1 - 2 * sm((u - 0.84) / 0.16);
}
/** Slider about to move or moving (lamps). */
export const sliderWarn = (o: ObstacleSpec, t: number): boolean => { const u = cycle(o, t) % 0.5; return u > 0.34 - M.slider.warn; };
export const sliderHalf = (o: MachineSpec): number => ((M.slider.cover + o.size) * o.width) / 2;
export const sliderX = (o: MachineSpec, t: number): number => o.x + sliderAt(o, t) * (o.width / 2 - sliderHalf(o));

/** Gate: 0 open … 1 closed to its gap. Open 40 %, closes 12 %, closed 30 %, opens 18 %. */
export function gateShut(o: ObstacleSpec, t: number): number {
  const u = cycle(o, t);
  return u < 0.4 ? 0 : u < 0.52 ? sm((u - 0.4) / 0.12) : u < 0.82 ? 1 : 1 - sm((u - 0.82) / 0.18);
}
export const gateWarn = (o: ObstacleSpec, t: number): boolean => { const u = cycle(o, t); return u > 0.4 - M.gate.warn && u < 0.9; };
/** Half of the open middle right now (m). */
export function gateHalfGap(o: MachineSpec, t: number): number {
  const shut = (M.gate.gap - o.size) / 2, open = o.width / 2 - M.gate.tuck;
  return open + (shut - open) * gateShut(o, t);
}

/** Double hammers: distance of the heads from the middle. They swing out (middle open) and in (edges open). */
export function hammersX(o: ObstacleSpec, t: number): number {
  const lo = M.hammers.headR + 0.12, hi = o.width / 2 - 0.35;
  return lo + (hi - lo) * (0.5 + 0.5 * Math.cos(TAU * cycle(o, t)));
}
export const hammersPivot = (o: ObstacleSpec): number => (M.hammers.headR + 0.12 + o.width / 2 - 0.35) / 2;
export const hammersAngle = (o: ObstacleSpec, t: number): number => Math.asin(Math.max(-0.95, Math.min(0.95, (hammersX(o, t) - hammersPivot(o)) / M.hammers.arm)));

/** Crossbar: angle of the first arm about the tower (0 = pointing along the road). Tower on edge `side`. */
export const crossbarAngle = (o: ObstacleSpec, t: number): number => -o.side * TAU * cycle(o, t);
export const crossbarPost = (o: ObstacleSpec): number => o.side * (o.width / 2 + OUT);
export const crossbarReach = (o: MachineSpec): number => o.width * (M.crossbar.reach - 0.06 + o.size) + OUT;

/** Pillar: 0 sunk … 1 up. Down 44 %, up in 7 %, up 37 %, sinks in 12 %. */
export function pillarUp(o: ObstacleSpec, t: number): number {
  const u = cycle(o, t);
  return u < 0.44 ? 0 : u < 0.51 ? sm((u - 0.44) / 0.07) : u < 0.88 ? 1 : 1 - sm((u - 0.88) / 0.12);
}
export const pillarWarn = (o: ObstacleSpec, t: number): boolean => cycle(o, t) > 0.44 - M.pillar.warn;

export const drumX = (o: ObstacleSpec, t: number): number => o.x + (o.width / 2 - M.drum.r - 0.05) * Math.sin(TAU * cycle(o, t));

/** Ball: crosses the road and back in one period, two bounces each way; writes [x, y of its centre]. */
export function ballAt(o: MachineSpec, t: number, out: number[] | Float32Array): void {
  const u = cycle(o, t), A = o.width / 2 - 0.4, k = (u * 4) % 1;
  out[0] = o.x + A * (u < 0.5 ? -1 + 4 * u : 3 - 4 * u);
  out[1] = M.ball.r + (M.ball.hop + o.size) * 4 * k * (1 - k);
}

/** Fan strength 0..1. Period 0: always on; otherwise on 60 % of the time, winding up and down. */
export function fanPower(o: ObstacleSpec, t: number): number {
  if (!(o.period > 0)) return 1;
  const u = cycle(o, t);
  return u < 0.12 ? sm(u / 0.12) : u < 0.6 ? 1 : u < 0.74 ? 1 - sm((u - 0.6) / 0.14) : 0;
}

/** Deck roll (rad, + = right edge down). Rocker: swings all the time. Tilter: level 52 %, tips, holds, comes back (alternating sides). */
export function deckRoll(o: MachineSpec, t: number): number {
  const A = (o.size * Math.PI) / 180;
  if (o.kind === 'rocker') return A * Math.sin(TAU * cycle(o, t));
  const u = (cycle(o, t) * 2) % 1, s = cycle(o, t) < 0.5 ? 1 : -1;
  return s * A * (u < 0.52 ? 0 : u < 0.64 ? sm((u - 0.52) / 0.12) : u < 0.86 ? 1 : 1 - sm((u - 0.86) / 0.14));
}
export const deckWarn = (o: MachineSpec, t: number): number => {
  if (o.kind !== 'tilter') return 0;
  const u = (cycle(o, t) * 2) % 1;
  return u > 0.52 - M.tilter.warn * 2 && u < 0.86 ? (cycle(o, t) < 0.5 ? 1 : -1) : 0;
};
/** Tile: metres it has dropped. Solid 70 %, falls in 6 %, away 13 %, back in 11 %: neighbours are both solid 40 % of the time. */
export function tileDrop(o: ObstacleSpec, t: number): number {
  const u = cycle(o, t), D = M.tile.drop;
  return u < 0.7 ? 0 : u < 0.76 ? D * ((u - 0.7) / 0.06) ** 2 : u < 0.89 ? D : D * (1 - sm((u - 0.89) / 0.11));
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
