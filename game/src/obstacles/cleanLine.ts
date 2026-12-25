import type { Frame } from '../track/path';
import { capsules, MAX_CAPS, segSegDist2, type ObstacleSpec } from './kinds';
import { repeatsAfter } from './machineKinds';

/**
 * Clean-line check (M4): is there a line through an obstacle section that touches no heavy obstacle?
 *
 * Space-time search over lanes (0.5 m apart, 0.9 m clear of the edges) in strides along the track; between strides
 * the rider may move one lane. The stride grows with speed so the lateral speed stays ≤ LAT_SPEED m/s (a lane change
 * the bike makes comfortably inside its grip: slow down and you can dodge harder). The rider is two capsules (bike
 * body, torso). Moving obstacles are evaluated at the time the rider gets there.
 *
 * - checkSection(): the level generator's rule. For every arrival phase (16 samples over the longest period) some
 *   speed between 100 % and 55 % of the approach speed must have a clean line, i.e. you can always make it, at worst
 *   by braking. Sections that fail lose obstacles until they pass.
 * - planLine(): the same search from the bike's actual position, time and speed (test autopilot / validator runs).
 */
const LANE = 0.5, EDGE = 0.9, REACH = 12;
export const LAT_SPEED = 3.5;
/** Frames (0.5 m) per one-lane move at speed v. */
const strideFor = (v: number, lat = LAT_SPEED) => Math.max(4, Math.ceil((LANE * v) / lat / 0.5));
/** The test driver plans gentler lane changes than the generator's rule allows (its steering lags a little). */
const PILOT_LAT = 2.6;
export const SPEED_FACTORS = [1, 0.85, 0.7, 0.55];

const caps = new Float32Array(MAX_CAPS * 7);

export interface Section { f0: number; f1: number; obstacles: ObstacleSpec[]; }

/** Lateral positions of the lanes at width `w`. */
function laneCount(w: number): number { return Math.max(1, Math.floor((w - 2 * EDGE) / LANE) + 1); }
const laneX = (i: number, n: number) => (i - (n - 1) / 2) * LANE;

/** Does a rider at frame `f`, lateral x, at clock t touch obstacle o? */
function hits(frames: Frame[], f: Frame, x: number, o: ObstacleSpec, t: number, margin: number): boolean {
  const A = frames[o.frame];
  // rider points in the obstacle's local frame
  const dx = f.pos.x - A.pos.x + f.right.x * x, dy = f.pos.y - A.pos.y + f.right.y * x, dz = f.pos.z - A.pos.z + f.right.z * x;
  const lx = dx * A.right.x + dy * A.right.y + dz * A.right.z;
  const ly = dx * A.up.x + dy * A.up.y + dz * A.up.z;
  const lz = dx * A.fwd.x + dy * A.fwd.y + dz * A.fwd.z;
  // local axes of the rider (assumes the rider's frame ≈ the anchor's near the obstacle: sections are straight)
  const n = capsules(o, t, caps, 0);
  for (let c = 0; c < n; c++) {
    const k = c * 7, r = caps[k + 6] + margin;
    // bike body: low segment along the track, radius 0.42
    const rb = r + 0.42;
    if (segSegDist2(lx, ly + 0.5, lz - 0.75, lx, ly + 0.5, lz + 0.75, caps[k], caps[k + 1], caps[k + 2], caps[k + 3], caps[k + 4], caps[k + 5]) < rb * rb) return true;
    // rider torso / head: upright segment, radius 0.33
    const rt = r + 0.33;
    if (segSegDist2(lx, ly + 0.6, lz, lx, ly + 1.65, lz, caps[k], caps[k + 1], caps[k + 2], caps[k + 3], caps[k + 4], caps[k + 5]) < rt * rt) return true;
  }
  return false;
}

/**
 * One search: from frame j0 at clock t0, constant speed v, to frame f1. Returns the reachable lanes at the end
 * (bitmask array) and, if `path` is given, fills it with a lane index per stride (back-tracked).
 */
function search(frames: Frame[], j0: number, f1: number, obs: ObstacleSpec[], t0: number, v: number,
  startLane: number, path: Int16Array | null, margin = 0, near = -1): boolean {
  // with a path: the cheapest line (few lane changes, near the middle), not just any reachable one
  let w = Infinity;
  for (let j = j0; j <= f1; j++) w = Math.min(w, frames[j].width);
  const L = laneCount(w), STRIDE = strideFor(v, path ? PILOT_LAT : LAT_SPEED);
  const nStr = Math.ceil((f1 - j0) / STRIDE);
  const reach = new Uint8Array((nStr + 1) * L);       // per stride and lane: reachable
  const parent = path ? new Int8Array((nStr + 1) * L) : null;
  const cost = path ? new Float32Array((nStr + 1) * L) : null;
  if (startLane < 0) { reach.fill(1, 0, L); if (cost && near >= 0) for (let i = 0; i < L; i++) cost[i] = 4 * Math.abs(i - near); }
  else reach[Math.min(L - 1, Math.max(0, startLane))] = 1;
  const clear = new Uint8Array(L);
  let t = t0;
  for (let s = 0; s < nStr; s++) {
    const ja = j0 + s * STRIDE, jb = Math.min(f1, ja + STRIDE);
    clear.fill(1);
    for (let j = ja + 1; j <= jb; j++) {
      const f = frames[j];
      t += Math.max(0.01, f.s - frames[j - 1].s) / v;
      for (const o of obs) {
        const A = frames[o.frame];
        if (Math.abs(f.s - A.s) > REACH) continue;
        for (let i = 0; i < L; i++) if (clear[i] && hits(frames, f, laneX(i, L), o, t, margin)) clear[i] = 0;
      }
    }
    let any = false;
    for (let i = 0; i < L; i++) {
      if (!clear[i]) continue;
      for (let d = -1; d <= 1; d++) {
        const p = i + d;
        if (p < 0 || p >= L || !reach[s * L + p] || !clear[p]) continue;
        any = true;
        if (!parent || !cost) { reach[(s + 1) * L + i] = 1; break; }
        const c = cost[s * L + p] + Math.abs(d) + 0.01 * STRIDE * laneX(i, L) ** 2;
        if (reach[(s + 1) * L + i] && c >= cost[(s + 1) * L + i]) continue;
        reach[(s + 1) * L + i] = 1; cost[(s + 1) * L + i] = c; parent[(s + 1) * L + i] = d;
      }
    }
    if (!any) return false;
  }
  if (path) {
    let i = -1;
    for (let k = 0; k < L; k++) if (reach[nStr * L + k] && (i < 0 || cost![nStr * L + k] < cost![nStr * L + i])) i = k;
    for (let s = nStr; s >= 0; s--) { path[s] = i; if (s > 0) i += parent![s * L + i]; }
  }
  return true;
}

export interface SectionReport { phases: number; passed: number; worstK: number; ok: boolean; }

/** Generator rule: every arrival phase has a clean line at some speed factor (approach speed `v`). */
export function checkSection(frames: Frame[], sec: Section, v: number): SectionReport {
  const heavy = sec.obstacles.filter((o) => o.kind !== 'cone' && o.kind !== 'barrel' && o.kind !== 'crate');
  if (!heavy.length) return { phases: 1, passed: 1, worstK: 1, ok: true };
  const moving = heavy.some((o) => o.period > 0);
  const T = moving ? Math.max(...heavy.map(repeatsAfter)) : 0;
  const N = moving ? 16 * Math.round(T / Math.max(...heavy.map((o) => o.period))) : 1;
  const j0 = Math.max(0, sec.f0 - 24);
  let passed = 0, worstK = 1;
  for (let p = 0; p < N; p++) {
    const t0 = (T * p) / N;
    let ok = false;
    for (const k of SPEED_FACTORS) {
      if (search(frames, j0, sec.f1, heavy, t0, v * k, -1, null)) { ok = true; worstK = Math.min(worstK, k); break; }
    }
    if (ok) passed++;
  }
  return { phases: N, passed, worstK, ok: passed === N };
}

export interface Plan { v: number; j0: number; lanes: Float32Array; }

/**
 * Line from the bike's frame j0 (lateral x0) at clock t0 and speed v0 through frame f1: the fastest speed factor with
 * a clean line, and the lateral target per frame (null if none).
 */
export function planLine(frames: Frame[], j0: number, f1: number, obs: ObstacleSpec[], t0: number, v0: number, x0: number): Plan | null {
  if (f1 <= j0) return null;
  let w = Infinity;
  for (let j = j0; j <= f1; j++) w = Math.min(w, frames[j].width);
  const L = laneCount(w);
  const start = Math.round(x0 / LANE + (L - 1) / 2);
  // a real rider (and the test driver) needs some room: try with a 0.35 m safety margin first
  for (const margin of [0.35, 0]) for (const k of [1, 0.85, 0.7, 0.55, 0.4, 0.3]) {
    const v = Math.max(6, v0 * k), STRIDE = strideFor(v, PILOT_LAT);
    const nStr = Math.ceil((f1 - j0) / STRIDE);
    const path = new Int16Array(nStr + 1);
    if (!search(frames, j0, f1, obs, t0, v, start, path, margin) && !search(frames, j0, f1, obs, t0, v, -1, path, margin, start)) continue;
    const lanes = new Float32Array(f1 - j0 + 1);
    for (let j = j0; j <= f1; j++) {
      const s = (j - j0) / STRIDE, a = Math.floor(s), b = Math.min(nStr, a + 1), u = s - a;
      lanes[j - j0] = laneX(path[a] + (path[b] - path[a]) * u, L);
    }
    return { v, j0, lanes };
  }
  return null;
}
