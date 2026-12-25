import * as THREE from 'three';
import { BIKE } from '../bike/bikeConfig';
import type { Frame } from './path';

/**
 * Point-mass model of the bike at full throttle (same constants as BikeController), used by the level generator to
 * predict lip speeds (jump fitting) and lap times. The offline validator (scripts/validate_levels.mjs) rides every
 * level with the real physics and checks these predictions.
 */
export const G = 9.81 * BIKE.gravityScale;
/** Lateral acceleration the tyres give on a flat curve (m/s²); banking adds normal load. */
export const A_LAT = BIKE.tyre.mu * G * 0.9;

/** Ground acceleration at speed v on a slope of sin(angle) = sinUp (+ = uphill). */
export function groundAccel(v: number, sinUp: number): number {
  const engine = BIKE.accel * Math.max(0, 1 - v / BIKE.vmax);
  return Math.min(engine, BIKE.tyre.longMu * G) - BIKE.drag * v * v - BIKE.rollResist - G * sinUp;
}

/** Share of the uphill pull taken away on a loop, so a rider who enters it a little slow still gets round. */
export const LOOP_RELIEF = 0.45;

const _off = new THREE.Vector3();
/** Yaw rate (rad/s, + = right) that brings a bike back to the centre line of a loop. */
export function loopGuide(f: Frame, pos: THREE.Vector3, quat: THREE.Quaternion): number {
  const lat = _off.subVectors(pos, f.pos).dot(f.right), head = _off.set(0, 0, 1).applyQuaternion(quat).dot(f.right);
  return 7 * (Math.max(-0.12, Math.min(0.12, -0.05 * lat)) - head);
}

export interface SpeedResult { v: number; t: number; }

/**
 * Speed and time along consecutive frames starting at speed v0. Gaps (frames flagged by isGap) are crossed as
 * free fall along the path's height change (energy), then the landing keeps ~92 % (the normal part is absorbed).
 * Curves cap the speed at the grip limit (the bike scrubs off what it can't hold).
 */
/** Boost pad as the runtime applies it (Pickups → bike.boost): + dv, capped. Kept here so the generator can plan with it. */
export const PAD = { dv: 7, cap: 44 };

export function rideFrames(frames: Frame[], v0: number, isGap?: (i: number) => boolean, isBoost?: (i: number) => boolean): SpeedResult {
  let v = v0, t = 0, wasGap = false;
  for (let i = 1; i < frames.length; i++) {
    if (isBoost?.(i)) v = Math.max(v, Math.min(PAD.cap, v + PAD.dv));
    const a = frames[i - 1], b = frames[i];
    const ds = Math.max(1e-4, b.s - a.s);
    const dy = b.pos.y - a.pos.y;
    if (isGap?.(i)) {
      // ballistic: v² changes with the height lost, drag over the distance
      v = Math.sqrt(Math.max(1, v * v - 2 * G * dy - 2 * BIKE.air.drag * v * v * ds));
      t += ds / v;
      wasGap = true;
      continue;
    }
    if (wasGap) { v *= 0.92; wasGap = false; }
    // on a loop the bike keeps more of its speed uphill (BikeController.stick)
    const sinUp = (dy / ds) * (b.loop && dy > 0 ? 1 - LOOP_RELIEF : 1);
    // a = v dv/ds → v² += 2·a·ds (one explicit step per 0.5 m frame is plenty for these accelerations)
    const acc = groundAccel(v, sinUp);
    const v2 = Math.max(0.25, v * v + 2 * acc * ds);
    const vNew = Math.sqrt(v2);
    t += ds / Math.max(0.5, (v + vNew) / 2);
    v = vNew;
    // curvature cap (horizontal heading change per metre), banking adds grip via the normal load
    const cross = a.fwd.x * b.fwd.z - a.fwd.z * b.fwd.x;
    const k = Math.abs(cross) / ds;
    if (k > 1e-4 && !b.loop) {
      const bank = Math.abs(Math.asin(Math.max(-1, Math.min(1, b.right.y))));
      const vCap = Math.sqrt((A_LAT / Math.cos(bank) + G * Math.tan(bank)) / k);
      if (v > vCap) v = vCap;
    }
  }
  return { v, t };
}

export interface Flight { x: Float32Array; y: Float32Array; slope: Float32Array; n: number; }

/** Ballistic flight of the bike root from the lip end (x forward, y up, relative to the lip), with air drag. */
export function flight(v: number, angle: number, maxX = 400, minY = -200): Flight {
  const dt = 1 / 240, N = 240 * 8;
  const x = new Float32Array(N), y = new Float32Array(N), slope = new Float32Array(N);
  let px = 0, py = 0, vx = v * Math.cos(angle), vy = v * Math.sin(angle), n = 0;
  for (; n < N; n++) {
    x[n] = px; y[n] = py; slope[n] = vy / vx;
    if (px > maxX || py < minY) { n++; break; }
    const sp = Math.hypot(vx, vy), d = BIKE.air.drag * sp;
    vx -= d * vx * dt;
    vy -= (G + d * vy) * dt;
    px += vx * dt; py += vy * dt;
  }
  return { x, y, slope, n };
}

/** Height and slope of a flight at forward distance X (linear interpolation; beyond the end: extrapolated). */
export function flightAt(f: Flight, X: number): { y: number; slope: number } {
  let lo = 0, hi = f.n - 1;
  if (X <= f.x[0]) return { y: f.y[0], slope: f.slope[0] };
  if (X >= f.x[hi]) return { y: f.y[hi] + f.slope[hi] * (X - f.x[hi]), slope: f.slope[hi] };
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f.x[m] <= X) lo = m; else hi = m; }
  const t = (X - f.x[lo]) / (f.x[hi] - f.x[lo]);
  return { y: f.y[lo] + (f.y[hi] - f.y[lo]) * t, slope: f.slope[lo] + (f.slope[hi] - f.slope[lo]) * t };
}

/** Forward distance where a flight comes down through height Y (after its apex); NaN if it never does. */
export function flightDownTo(f: Flight, Y: number): number {
  for (let i = 1; i < f.n; i++) if (f.slope[i] < 0 && f.y[i - 1] >= Y && f.y[i] < Y) {
    const t = (f.y[i - 1] - Y) / (f.y[i - 1] - f.y[i]);
    return f.x[i - 1] + (f.x[i] - f.x[i - 1]) * t;
  }
  return NaN;
}

/** Forward distance where a flight first meets the surface y = surf(x) (searching from x0); NaN if not found. */
export function flightHits(f: Flight, surf: (x: number) => number, x0: number): number {
  for (let i = 1; i < f.n; i++) {
    if (f.x[i] < x0) continue;
    if (f.y[i] <= surf(f.x[i])) return f.x[i];
  }
  return NaN;
}

/** Predicted speed at every frame of a built track from a standing start (full throttle, same model as rideFrames). */
export function speedProfile(frames: Frame[], isGap: (i: number) => boolean, isBoost?: (i: number) => boolean): Float32Array {
  const out = new Float32Array(frames.length);
  const pair: Frame[] = [frames[0], frames[0]];
  let v = 0, wasGap = false;
  for (let i = 1; i < frames.length; i++) {
    pair[0] = frames[i - 1]; pair[1] = frames[i];
    const gap = isGap(i);
    if (!gap && wasGap) v *= 0.92;
    wasGap = gap;
    if (isBoost?.(i)) v = Math.max(v, Math.min(PAD.cap, v + PAD.dv));
    v = rideFrames(pair, v, gap ? () => true : undefined).v;
    out[i] = v;
  }
  return out;
}
