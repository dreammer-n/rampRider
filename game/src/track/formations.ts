import type { Rng } from '../core/rng';
import { OBST, type ObstacleKind, type ObstacleSpec } from '../obstacles/kinds';
import type { Frame, Segment } from './path';
import { flight } from './rideModel';
import { splitVoid } from './TrackBuilder';
import type { BoostPad, Ring } from './elements';

/**
 * Obstacle formations and trap layouts (road & level design pass). Nothing is scattered: every layout is a reusable
 * pattern in track-local coordinates (frame + lateral offset, so it follows curves and slopes), scaled by difficulty,
 * and every section with heavy obstacles still has to pass the clean-line check (elements.ts addSection).
 *
 * Formations
 * - slalom: cones staggered left / right of the centre; spacing tightens and the offset grows with difficulty.
 * - curveCones: cones along the inside of a bend: take the wide line.
 * - blocked: a row of concrete barriers closes ~55 % (levels 1–4: 34 %) of the road from one edge, a diagonal cone taper leads to the open
 *   side; the open side alternates from one blocked lane to the next.
 * - narrow: barriers from both edges leave one opening (3.6 m → 3.1 m with difficulty), offset from the centre, marked
 *   by two cones 10 m before it.
 * - chicane: barrier pairs from alternating edges, rows ≥ 26 m apart. alternating: barrier block left, cone row right, barrier block right.
 * - wall: barrels across the road with one gap; crates: crate stacks on alternating edges.
 * Traps (one per section, two 36 m apart from difficulty 7; from difficulty 5 a trap may follow a slalom)
 * - hammer, spinner, pusher (from one edge), crusher (a pair of walls closing the road; lamps red before they close).
 * Jumps with a purpose
 * - ringKicker: a kicker with a stunt ring at the apex of its flight; jumpOver: the same plus a barrel row under the
 *   flight (placed where both a slow and a fast rider are > 1.4 m above it), so the ramp is the clean way through.
 * - split: the open middle (void specs for the clean-line check), a divider nose where the lanes part; one lane has a
 *   kicker with a ring, the other a boost pad.
 */
export interface DesignerCtx {
  segs: Segment[];
  frames: Frame[];
  first: number[];
  last: number[];
  vPred: Float32Array;
  rng: Rng;
  difficulty: number;
  spec: (kind: ObstacleKind, frame: number, x: number, extra?: Partial<ObstacleSpec>) => ObstacleSpec;
  frameAt: (si: number, u: number) => number;
}

export function makeDesigner(c: DesignerCtx) {
  const { segs, frames, first, last, vPred, rng, difficulty: d, spec, frameAt } = c;
  const HX = OBST.barrier.half[0];
  let openSide: -1 | 1 = rng.next() < 0.5 ? -1 : 1;
  /** Frame m metres into segment si (horizontal metres; pieces are sampled every 0.5 m). */
  const at = (si: number, m: number) => Math.min(last[si], first[si] + Math.round((m / segs[si].len) * (last[si] - first[si])));
  const widthAt = (j: number) => frames[j].width;

  /** Barriers side by side from lateral x0 to x1 (x0 < x1) on frame j; the last one is pulled in to end exactly at x1. */
  const barrierRow = (obs: ObstacleSpec[], j: number, x0: number, x1: number) => {
    const n = Math.max(1, Math.ceil((x1 - x0) / (2 * HX) - 0.05));
    for (let b = 0; b < n; b++) {
      const cx = Math.min(x1 - HX, x0 + HX + b * 2 * HX);
      obs.push(spec('barrier', j, cx));
    }
  };

  const formations: Record<string, (si: number, m0: number, m1: number, obs: ObstacleSpec[]) => void> = {
    slalom(si, m0, m1, obs) {
      const n = 5 + Math.min(3, Math.floor(d / 3)), gapM = Math.max(6.5, 9.2 - 0.27 * d);
      const span = Math.min(m1 - m0, (n - 1) * gapM), start = m0 + (m1 - m0 - span) / 2;
      const sd = rng.next() < 0.5 ? -1 : 1;
      for (let k = 0; k < n; k++) {
        const j = at(si, start + (k * span) / (n - 1));
        obs.push(spec('cone', j, (k % 2 ? sd : -sd) * widthAt(j) * (0.15 + 0.008 * d)));
      }
    },
    blocked(si, m0, m1, obs) {
      const mb = (m0 + m1) / 2 + 6, j = at(si, mb), W = widthAt(j), side = -openSide as -1 | 1; // barriers on `side`
      const reach = W * (d <= 4 ? 0.34 : 0.55);   // early levels: the middle of the road stays open
      barrierRow(obs, j, side < 0 ? -W / 2 + 0.05 : W / 2 - reach, side < 0 ? -W / 2 + reach : W / 2 - 0.05);
      // diagonal cone taper from the blocked edge toward the barrier end
      for (let k = 0; k < 4; k++) {
        const jj = at(si, mb - 24 + k * 5), w = widthAt(jj), t = (k + 1) / 5;
        obs.push(spec('cone', jj, side * (w / 2 - 0.6 - t * (reach - 0.6))));
      }
      openSide = -openSide as -1 | 1;
    },
    narrow(si, m0, m1, obs) {
      const mb = (m0 + m1) / 2 + 8, j = at(si, mb), W = widthAt(j);
      const o = Math.max(3.1, 3.7 - 0.06 * d);
      const cx = Math.max(-W / 2 + 2 * HX + o / 2, Math.min(W / 2 - 2 * HX - o / 2, (rng.next() - 0.5) * W * 0.36));
      barrierRow(obs, j, -W / 2 + 0.05, cx - o / 2);
      barrierRow(obs, j, cx + o / 2, W / 2 - 0.05);
      const jc = at(si, mb - 10);
      obs.push(spec('cone', jc, cx - o / 2 - 0.25), spec('cone', jc, cx + o / 2 + 0.25));
    },
    chicane(si, m0, m1, obs) {
      // rows ≥ 26 m apart (≈ 1 s at full speed per swerve), 2–3 rows depending on the room
      let sd = rng.next() < 0.5 ? -1 : 1;
      const gapM = d <= 4 ? 40 : Math.max(26, 30 - 0.4 * d);   // early levels: more time per swerve
      for (let m = m0 + 4; m <= m1; m += gapM) {
        const j = at(si, m), W = widthAt(j);
        barrierRow(obs, j, sd < 0 ? -W / 2 + 0.05 : W / 2 - 4 * HX - 0.05, sd < 0 ? -W / 2 + 4 * HX + 0.05 : W / 2 - 0.05);
        obs.push(spec('cone', Math.max(first[si], j - 12), sd * (W / 2 - 4 * HX - 0.3)));
        sd = -sd;
      }
    },
    alternating(si, m0, m1, obs) {
      const sd = rng.next() < 0.5 ? -1 : 1, L = m1 - m0, tight = Math.max(0.7, 1 - 0.03 * d);
      const ja = at(si, m0 + L * 0.2), W = widthAt(ja), reach = W * (d <= 4 ? 0.32 : 0.42);   // early levels: a straight line fits through
      barrierRow(obs, ja, sd < 0 ? -W / 2 + 0.05 : W / 2 - reach, sd < 0 ? -W / 2 + reach : W / 2 - 0.05);
      const jm = at(si, m0 + L * (0.2 + 0.3 * tight));
      for (let k = 0; k < 3; k++) obs.push(spec('cone', jm, -sd * (W * 0.08 + k * 0.9)));
      const jb = at(si, m0 + L * (0.2 + 0.6 * tight));
      barrierRow(obs, jb, -sd < 0 ? -W / 2 + 0.05 : W / 2 - reach, -sd < 0 ? -W / 2 + reach : W / 2 - 0.05);
    },
    wall(si, m0, m1, obs) {
      const j = at(si, (m0 + m1) / 2), W = widthAt(j), gx = (rng.next() - 0.5) * (W - 6);
      for (let x = -W / 2 + 0.5; x <= W / 2 - 0.5; x += 0.72) if (Math.abs(x - gx) > 1.75) obs.push(spec('barrel', j, x));
      const jc = at(si, (m0 + m1) / 2 - 16);
      obs.push(spec('cone', jc, gx - 1.9), spec('cone', jc, gx + 1.9));
    },
    crates(si, m0, m1, obs) {
      const sz = OBST.crate.half * 2 + 0.02;
      let sd = rng.next() < 0.5 ? -1 : 1;
      for (const t of [0.25, 0.7]) {
        const j = at(si, m0 + (m1 - m0) * t), W = widthAt(j);
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let h = 0; h < 2; h++)
          obs.push(spec('crate', j + b * 2, sd * (W / 2 - 0.6 - a * sz), { y: h * sz }));
        sd = -sd;
      }
    },
  };

  const trap = (kind: string, si: number, m: number, obs: ObstacleSpec[]) => {
    const K = kind as 'hammer' | 'spinner' | 'pusher' | 'crusher';
    const P = OBST[K].period, period = P[0] + (P[1] - P[0]) * rng.next(), phase = rng.next() * period;
    const j = at(si, m);
    if (K === 'crusher') { obs.push(spec('crusher', j, 0, { period, phase, side: -1 }), spec('crusher', j, 0, { period, phase, side: 1 })); return; }
    obs.push(spec(K, j, 0, { period, phase, side: rng.next() < 0.5 ? -1 : 1 }));
  };

  /** Kicker flight: launch frame / point and nominal speed for a kicker on segment si. */
  const kickerFlight = (si: number) => {
    const seg = segs[si], k = seg.kicker!, f0i = frameAt(si, k.at), f0 = frames[f0i];
    const v = Math.max(12, vPred[f0i]), angle = Math.atan((2 * k.height) / k.length);
    return { f0, k, v, angle };
  };

  const ringFor = (si: number): Ring => {
    const { f0, k, v, angle } = kickerFlight(si);
    const fl = flight(v, angle, 120, -10);
    let apex = 0;
    for (let i = 1; i < fl.n; i++) if (fl.y[i] > fl.y[apex]) apex = i;
    const fx = Math.hypot(f0.fwd.x, f0.fwd.z), dx = f0.fwd.x / fx, dz = f0.fwd.z / fx;
    const x0 = f0.pos.x + f0.right.x * (k.x ?? 0) + dx * k.length, z0 = f0.pos.z + f0.right.z * (k.x ?? 0) + dz * k.length;
    const y0 = f0.pos.y + f0.up.y * k.height;
    return { pos: [x0 + dx * fl.x[apex], y0 + fl.y[apex] + 1.1, z0 + dz * fl.x[apex]], dir: [dx, 0, dz], r: 2.6 };
  };

  return {
    /** An obstacle piece with a formation and / or trap(s). */
    section(si: number): { obs: ObstacleSpec[]; label: string } {
      const seg = segs[si], L = seg.len, obs: ObstacleSpec[] = [];
      const m0 = seg.taper ? Math.min(L * 0.35, seg.taper + 2) : 8;   // keep clear of the narrowing part
      const traps = seg.trap ? seg.trap.split('+') : [];
      if (!traps.length) formations[seg.formation ?? 'slalom']?.(si, m0, L - 6, obs);
      else if (traps.length === 2) { trap(traps[0], si, L * 0.38, obs); trap(traps[1], si, L * 0.78, obs); }
      else {
        // the formation first, then ≥ 25 m of clear road to line up for the trap
        if (seg.formation) { formations[seg.formation]?.(si, 6, L * 0.42, obs); trap(traps[0], si, L * 0.8, obs); }
        else trap(traps[0], si, L * 0.58, obs);
      }
      return { obs, label: [...traps, ...(seg.formation ? [seg.formation] : [])].join('+') };
    },
    curveCones(si: number): ObstacleSpec[] {
      const seg = segs[si], inner = Math.sign(seg.turn ?? 1), obs: ObstacleSpec[] = [];
      for (let m = seg.len * 0.25; m <= seg.len * 0.75; m += 5) {
        const j = at(si, m);
        obs.push(spec('cone', j, inner * (widthAt(j) / 2 - 1.3)));
      }
      return obs;
    },
    kicker(si: number): { obs: ObstacleSpec[]; rings: Ring[] } {
      const seg = segs[si], rings = [ringFor(si)], obs: ObstacleSpec[] = [];
      if (seg.formation === 'jumpOver') {
        // a barrel row across the road where both a slow (85 %) and a fast (112 %) rider are > 1.4 m above it
        const { f0, k, v, angle } = kickerFlight(si);
        const lo = flight(v * 0.85, angle, 80, -5), hi = flight(v * 1.12, angle, 80, -5);
        const above = (fl: ReturnType<typeof flight>, x: number) => {
          for (let i = 1; i < fl.n; i++) if (fl.x[i] >= x) return fl.y[i] + k.height;
          return -1;
        };
        let best = -1, bestClear = 0;
        for (let x = 2; x < 30; x += 0.5) {
          const clear = Math.min(above(lo, x), above(hi, x));
          if (clear > bestClear) { bestClear = clear; best = x; }
        }
        if (best > 0 && bestClear > 1.4 + OBST.barrel.h) {
          const fi = frames.indexOf(f0) >= 0 ? frames.indexOf(f0) : frameAt(si, k.at);
          const j = Math.min(last[si], fi + Math.round((k.length + best) / 0.5)), W = widthAt(j);
          for (let x = -W / 2 + 0.45; x <= W / 2 - 0.45; x += 0.66) obs.push(spec('barrel', j, x));
        }
      }
      return { obs, rings };
    },
    split(si: number): { obs: ObstacleSpec[]; boosts: BoostPad[]; rings: Ring[] } {
      const seg = segs[si], obs: ObstacleSpec[] = [], boosts: BoostPad[] = [], rings: Ring[] = [];
      let nose = -1;
      for (let m = 0; m <= seg.len; m += 1.5) {
        const j = at(si, m), vw = splitVoid(seg, frames[j].u);
        if (vw < 0.3) continue;
        obs.push(spec('void', j, 0, { span: vw / 2 }));
        if (nose < 0 && vw > 0.7) nose = j;
      }
      // the divider nose where the lanes part (a barrier turned along the road) and two cones in front of it
      if (nose >= 0) {
        obs.push(spec('barrier', nose, 0, { yaw: Math.PI / 2 }));
        obs.push(spec('cone', Math.max(first[si], nose - 14), 0));
      }
      // one lane: kicker + ring (stunt score); the other: boost pad (speed). The kicker is part of the deck geometry
      const W = seg.width ?? 12, lane = (W - (seg.split ?? 0)) / 2, lx = (seg.split ?? 0) / 2 + lane / 2;
      const kickSide = seg.kicker ? Math.sign(seg.kicker.x ?? 1) : 1;
      if (seg.kicker) rings.push(ringFor(si));
      boosts.push({ frame: frameAt(si, 0.34), x: -kickSide * lx, len: 6, w: Math.max(2.5, lane - 1.6) });
      return { obs, boosts, rings };
    },
  };
}
