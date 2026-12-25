/**
 * Obstacle kinds (GAME_DESIGN "Obstacles and elements"): sizes, masses and motion as pure functions of the level clock,
 * in track-local coordinates of the obstacle's anchor frame (x = lateral, + = right; y = up; z = forward).
 * No three.js / Rapier here: the level generator's clean-line check, the runtime (Obstacles.ts) and the test autopilot
 * all use the same numbers, so what the check proves is what the player meets.
 *
 * Moving obstacles run on the level clock (seconds since the level started, countdown included), with a phase from the
 * level seed: the same level always has the same timing, so runs are comparable.
 */
import { isMachine, machineCapsules, type MachineKind, type MachineSpec } from './machineKinds';

export type MovingKind = 'hammer' | 'spinner' | 'pusher' | 'crusher' | 'roller';
/** 'void': not an object: the open middle of a split path, seen only by the clean-line check (you fall, not crash). */
export type HeavyKind = 'barrier' | 'void';
export type LightKind = 'cone' | 'barrel' | 'crate';
export type ObstacleKind = MovingKind | HeavyKind | LightKind | MachineKind;

export const MOVING: readonly MovingKind[] = ['hammer', 'spinner', 'pusher', 'crusher', 'roller'];
export const LIGHT: readonly LightKind[] = ['cone', 'barrel', 'crate'];

export interface ObstacleSpec {
  kind: ObstacleKind;
  frame: number;      // anchor frame index on the track
  x: number;          // lateral offset (m, + = right)
  side: -1 | 1;       // pusher: which edge it comes out of
  phase: number;      // s, added to the level clock
  period: number;     // s (moving kinds)
  width: number;      // road / half-pipe floor width at the anchor (m)
  yaw: number;        // rad, static rotation about up (props, barriers)
  y?: number;         // m above the surface (stacked crates)
  span?: number;      // void: half-width of the open middle here (m)
}

/** Tuning (sizes in m, periods in s, masses in kg). */
export const OBST = {
  hammer: { pivotY: 7.6, arm: 6.3, headR: 0.8, headHalf: 0.9, amp: 62 * Math.PI / 180, period: [3.2, 3.8] as [number, number] },
  spinner: { postR: 0.28, postH: 1.35, barY: 0.95, barR: 0.15, edge: 0.9, period: [3.4, 4.2] as [number, number] },
  pusher: { housing: 0.6, plate: 0.5, depth: 3.0, height: 1.5, stroke: 0.5, period: [3.0, 3.6] as [number, number] },
  // crusher: a pair of walls (one spec per side, same clock) that close the road to a 0.36 m slit, then open again.
  // Lamps on the housings turn red `warn` of the period before the walls start closing and stay red until they are open.
  crusher: { housing: 0.7, plate: 0.55, depth: 2.6, height: 1.9, slit: 0.18, period: [3.9, 4.6] as [number, number], warn: 0.2 },
  roller: { r: 1.2, half: 1.3, wallA: 1.0, period: [3.6, 4.4] as [number, number] },
  barrier: { half: [1.2, 0.48, 0.35] as [number, number, number] },     // lateral, height, forward half-extents
  cone: { r: 0.22, h: 0.7, mass: 3 },
  barrel: { r: 0.3, h: 0.9, mass: 18 },
  crate: { half: 0.4, mass: 12 },
  /** Half-pipe cross-section (must match TrackBuilder.crossSection): wall radius, max wall angle. */
  halfpipe: { R: 6, maxA: 72 * Math.PI / 180 },
};

/** Heavy kinds: a hard hit is a crash. Light kinds are dynamic props that get knocked away. */
export const isLight = (k: ObstacleKind): k is LightKind => (LIGHT as readonly string[]).includes(k);
export const isMoving = (k: ObstacleKind): k is MovingKind => (MOVING as readonly string[]).includes(k);

const TAU = Math.PI * 2;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Hammer swing angle (rad, + = head to the right). */
export function hammerAngle(o: ObstacleSpec, t: number): number {
  return OBST.hammer.amp * Math.sin((TAU * (t + o.phase)) / o.period);
}

/** Spinner bar angle about up (rad; 0 = bar along the track). */
export function spinnerAngle(o: ObstacleSpec, t: number): number {
  return (TAU * (t + o.phase)) / o.period;
}

/** Pusher extension 0..1: out 15 %, hold 30 %, in 15 %, hold in 40 % of the period. */
export function pusherExt(o: ObstacleSpec, t: number): number {
  let u = ((t + o.phase) / o.period) % 1;
  if (u < 0) u += 1;
  if (u < 0.15) return smooth(u / 0.15);
  if (u < 0.45) return 1;
  if (u < 0.6) return 1 - smooth((u - 0.45) / 0.15);
  return 0;
}

/** Crusher closure 0..1: open 55 %, closing 10 %, closed 8 %, opening 15 %, open again 12 % of the period. */
export const CRUSH = { close: 0.55, shut: 0.65, open: 0.73, done: 0.88 };
export function crusherExt(o: ObstacleSpec, t: number): number {
  let u = ((t + o.phase) / o.period) % 1;
  if (u < 0) u += 1;
  if (u < CRUSH.close) return 0;
  if (u < CRUSH.shut) return smooth((u - CRUSH.close) / (CRUSH.shut - CRUSH.close));
  if (u < CRUSH.open) return 1;
  if (u < CRUSH.done) return 1 - smooth((u - CRUSH.open) / (CRUSH.done - CRUSH.open));
  return 0;
}

/** Crusher warning: true from `warn` of the period before closing until the walls are fully open again. */
export function crusherWarn(o: ObstacleSpec, t: number): boolean {
  let u = ((t + o.phase) / o.period) % 1;
  if (u < 0) u += 1;
  return u >= CRUSH.close - OBST.crusher.warn && u < CRUSH.done;
}

/** Lateral position of a pusher / crusher plate's inner face (m). */
export function pusherFace(o: ObstacleSpec, t: number): number {
  const W = o.width;
  if (o.kind === 'crusher') {
    const C = OBST.crusher, open = W / 2 - C.housing - C.plate;
    return o.side * (open - crusherExt(o, t) * (open - C.slit));
  }
  const P = OBST.pusher;
  return o.side * (W / 2 - P.housing - P.plate - pusherExt(o, t) * P.stroke * W);
}

/** Plate dimensions of a pusher or crusher. */
export function plateOf(o: ObstacleSpec): { housing: number; plate: number; depth: number; height: number } {
  return o.kind === 'crusher' ? OBST.crusher : OBST.pusher;
}

/** Roller arc position across the half-pipe (m along the cross-section from the centre). */
export function rollerArc(o: ObstacleSpec, t: number): number {
  const F = o.width / 2, umax = F + OBST.halfpipe.R * OBST.roller.wallA;
  return umax * Math.sin((TAU * (t + o.phase)) / o.period);
}

/** Roller centre (x, y) in the cross-section for arc position u; writes into out[0..1]. Returns the wall angle. */
export function rollerCentre(o: ObstacleSpec, u: number, out: Float32Array | number[]): number {
  const F = o.width / 2, R = OBST.halfpipe.R, r = OBST.roller.r;
  const a = Math.abs(u) <= F ? 0 : Math.min(OBST.halfpipe.maxA, (Math.abs(u) - F) / R);
  const sx = u < 0 ? -1 : 1;
  const px = Math.abs(u) <= F ? u : sx * (F + R * Math.sin(a));
  const py = Math.abs(u) <= F ? 0 : R * (1 - Math.cos(a));
  out[0] = px - sx * Math.sin(a) * r;   // + inward normal × r
  out[1] = py + Math.cos(a) * r;
  return a;
}

/**
 * Collision capsules of a heavy obstacle at clock t (local coords): writes [ax, ay, az, bx, by, bz, r] per capsule into
 * `out` from `off` and returns the number written. Light props return 0 (they are knocked away, never block a line).
 * Shapes are slightly generous (rounded boxes as capsules).
 */
const _c = [0, 0];
let _out: Float32Array = new Float32Array(0), _off = 0, n = 0;
function put(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): void {
  const k = _off + n * 7;
  _out[k] = ax; _out[k + 1] = ay; _out[k + 2] = az; _out[k + 3] = bx; _out[k + 4] = by; _out[k + 5] = bz; _out[k + 6] = r;
  n++;
}
export function capsules(o: ObstacleSpec, t: number, out: Float32Array, off = 0): number {
  _out = out; _off = off; n = 0;
  switch (o.kind) {
    case 'hammer': {
      const H = OBST.hammer, a = hammerAngle(o, t);
      const hx = o.x + H.arm * Math.sin(a), hy = H.pivotY - H.arm * Math.cos(a);
      put(hx, hy, -H.headHalf, hx, hy, H.headHalf, H.headR);
      put(o.x, H.pivotY, 0, hx, hy, 0, 0.14);
      break;
    }
    case 'spinner': {
      const S = OBST.spinner, a = spinnerAngle(o, t), L = o.width / 2 - S.edge;
      const sx = Math.sin(a) * L, sz = Math.cos(a) * L;
      put(o.x - sx, S.barY, -sz, o.x + sx, S.barY, sz, S.barR);
      put(o.x, 0, 0, o.x, S.postH, 0, S.postR);
      break;
    }
    case 'void': {
      // a thin bar across the open middle at bike-body height: the bike capsule (r 0.42) touches it while its wheels
      // would be over the hole; specs are 1.5 m apart along the split
      const sp = Math.max(0, (o.span ?? 0) - 0.3);
      put(o.x - sp, 0.5, 0, o.x + sp, 0.5, 0, 0.1);
      break;
    }
    case 'crusher':
    case 'pusher': {
      const P = plateOf(o), f = pusherFace(o, t), cx = f + o.side * P.plate / 2, hz = P.depth / 2 - 0.25;
      // plate as two horizontal capsules (low and high) along the track direction
      put(cx, 0.35, -hz, cx, 0.35, hz, 0.3);
      put(cx, P.height - 0.35, -hz, cx, P.height - 0.35, hz, 0.3);
      // the housing on the road edge it slides out of
      const hx = o.side * (W_(o) / 2 - P.housing / 2), hd = (P.depth + 0.6) / 2 - 0.4;
      put(hx, 0.8, -hd, hx, 0.8, hd, 0.42);
      break;
    }
    case 'roller': {
      const R = OBST.roller;
      rollerCentre(o, rollerArc(o, t), _c);
      put(_c[0], _c[1], -R.half, _c[0], _c[1], R.half, R.r);
      break;
    }
    case 'barrier': {
      const [hx, hy, hz] = OBST.barrier.half, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      const r = Math.min(hy, hz);
      put(o.x - c * (hx - r), hy, -s * (hx - r), o.x + c * (hx - r), hy, s * (hx - r), Math.max(r, hy));
      break;
    }
    default: if (isMachine(o.kind)) machineCapsules(o as MachineSpec, t, put);
  }
  return n;
}

/** Most capsules any kind writes (buffer sizing). */
export const MAX_CAPS = 4;
const W_ = (o: ObstacleSpec) => o.width;

/** Squared distance between segments p1-q1 and p2-q2 (3D). */
export function segSegDist2(
  p1x: number, p1y: number, p1z: number, q1x: number, q1y: number, q1z: number,
  p2x: number, p2y: number, p2z: number, q2x: number, q2y: number, q2z: number,
): number {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z;
  const d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s: number, t: number;
  if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
  else if (a <= 1e-9) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  const x = rx + d1x * s - d2x * t, y = ry + d1y * s - d2y * t, z = rz + d1z * s - d2z * t;
  return x * x + y * y + z * z;
}
