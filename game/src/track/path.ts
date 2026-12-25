import * as THREE from 'three';
import type { Surface } from '../bike/bikeConfig';

/**
 * A track is a list of segments laid end to end along a centreline.
 * Segments are described in "horizontal arc length" and a height profile; the builder integrates heading,
 * height and bank into sampled frames (position, forward, right, up) that every piece is extruded along.
 *
 * Conventions (three.js / glTF, matches the bike GLB): +Y up, forward at yaw 0 = +Z, right = -X.
 */
export type Section = 'road' | 'halfpipe' | 'none';
export type RoadStyle = 'bridge' | 'recovery' | 'broken' | 'split' | 'ribbon' | 'tube' | 'drop' | 'pipe';

export interface Segment {
  name: string;
  len: number;                       // horizontal length (m)
  turn?: number;                     // total heading change in radians, + = right turn
  bank?: number;                     // max bank in radians (sign follows the turn: outer edge up)
  height?: (u: number) => number;    // height offset from the segment start, u = 0..1
  startDrop?: number;                // jump the start height down by this much (only after a gap)
  section?: Section;
  width?: number;                    // road width / half-pipe floor width
  rails?: boolean;
  kicker?: { at: number; length: number; height: number; width: number; x?: number }; // at = u along the segment, x = lateral offset
  taper?: number;                    // m over which the width eases in from the previous piece (default 12)
  style?: RoadStyle;                 // look of the piece (decor.ts): bridge, recovery, broken gap edges …
  split?: number;                    // split path: max width (m) of the void that opens in the middle of the deck
  crumble?: number;                  // 0..1: share of the edge lips that are broken away (no lip = exposed edge)
  boost?: number;                    // u of a full-width boost pad on this piece (the generator plans the jump after it with it)
  formation?: string;                // obstacle formation for this piece (elements.ts), set by the encounter planner
  trap?: string;                     // moving trap for this piece (elements.ts), '+' joins two
  warn?: string;                     // warning sign icon placed before this piece (decor.ts)
  role?: string;                     // encounter role (approach, warning, escalation, danger, payoff, recovery): debug / maps
  checkpoint?: boolean;              // respawn point at the start of this segment
  spawnSpeed?: number;               // m/s: a respawn here starts rolling at this speed (mega deck: the drop needs it)
  ease?: number;                     // share of the piece over which curvature and bank ease in and out (default 0.15)
  roll?: (u: number) => number;      // extra roll of the road about its centreline (rad, + = right edge down)
  loop?: LoopShape;                  // a full vertical loop (len = its arc length, see loopShape)
  deck?: boolean;                    // with section 'none': moving decks fill this stretch (machines), it is not a jump
  camFollow?: number;                // 0..1: how far the camera's up axis follows the road's (loop 1, wall ride ~0.5)
  stick?: number;                    // m/s² per unit of tilt: extra grip into steep or overhanging road (BikeController.stick)
  fallBelow?: number;                // m under the road that count as fallen off (default 25; less where the road passes under itself)
  berm?: number;                     // edge height factor in the middle of the piece (1 = normal): bends hold a wide line
  bermIn?: number; bermOut?: number; // edge height factor at both ends (default 1), so that neighbouring pieces meet at the same height
  fork?: boolean;                    // the road parts after this piece: arrows show the two lanes
  hazard?: boolean;                  // yellow / black edge blocks instead of the level's colours
  finish?: boolean;                  // the finish line is 5 m into this segment
  surface?: Surface;                 // tyre grip (bikeConfig.surfaces); default concrete, kickers are wood
}

export interface Frame {
  s: number;            // arc length along the track (3D)
  seg: number;          // segment index
  u: number;            // 0..1 within the segment
  pos: THREE.Vector3;
  fwd: THREE.Vector3;
  right: THREE.Vector3;
  width: number;        // road / floor width here (eases between segments of different width)
  up: THREE.Vector3;
  loop?: boolean;       // on a loop: heading and slope rules for flat roads don't apply
}

/** Side view of a loop: tight at the top, wide at the bottom (gentle entry). Position and heading angle by arc length. */
export interface LoopShape { shift: number; len: number; height: number; curve(u: number): number; at(s: number): { x: number; y: number; a: number }; }

/** Curvature goes from 1/rBottom to 1/rTop and back; `shift` = how far the exit lies to the right (−: left) of the entry. */
export function loopShape(rBottom: number, rTop: number, shift: number): LoopShape {
  const kb = 1 / rBottom, kt = 1 / rTop, N = 720, da = (2 * Math.PI) / N;
  const S = new Float64Array(N + 1), X = new Float64Array(N + 1), Y = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) {
    const a = (i - 0.5) * da, ds = da / (kb + (kt - kb) * Math.sin(a / 2) ** 2);
    S[i] = S[i - 1] + ds; X[i] = X[i - 1] + Math.cos(a) * ds; Y[i] = Y[i - 1] + Math.sin(a) * ds;
  }
  return {
    shift, len: S[N], height: Y[N / 2],
    curve(u) { const s = u * S[N]; let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; } return kb + (kt - kb) * Math.sin((lo * da) / 2) ** 2; },
    at(s) {
      let lo = 0, hi = N;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
      const t = Math.min(1, Math.max(0, (s - S[lo]) / (S[hi] - S[lo])));
      return { x: X[lo] + (X[hi] - X[lo]) * t, y: Y[lo] + (Y[hi] - Y[lo]) * t, a: (lo + t) * da };
    },
  };
}

/** Edge height factor at u: from `bermIn` to `berm` over the first 12 %, to `bermOut` over the last. */
export function bermAt(seg: Segment, u: number): number {
  const mid = seg.berm ?? 1, end = (u < 0.5 ? seg.bermIn : seg.bermOut) ?? 1;
  return end + (mid - end) * smooth(Math.min(u, 1 - u) / 0.12);
}

export const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Weight used for curvature and bank: eases in over the first 15 % and out over the last 15 %. */
export const easeInOut = (u: number, e = 0.15) => smooth(u / e) * (1 - smooth((u - 1 + e) / e));

const STEP = 0.5; // m between samples

/** Where the centreline ends after some segments: sampling can resume from here (the level generator extends the
 * track piece by piece and gets exactly the frames the final build will produce). */
export interface PathState { pos: THREE.Vector3; yaw: number; s: number; prevWidth: number; segIndex: number; }

export function pathStart(firstWidth = 10): PathState {
  return { pos: new THREE.Vector3(0, 0, 0), yaw: 0, s: 0, prevWidth: firstWidth, segIndex: 0 };
}

/** Integrates the segment list into frames. One array per segment (shared end frames are duplicated). */
export function sampleSegments(segs: Segment[], start: THREE.Vector3, startYaw: number): Frame[][] {
  const st = pathStart(segs[0]?.width ?? 10);
  st.pos.copy(start); st.yaw = startYaw;
  return sampleFrom(segs, st);
}

/** Samples `segs` continuing from `st` (advanced in place). Frame.seg counts on from st.segIndex. */
export function sampleFrom(segs: Segment[], st: PathState): Frame[][] {
  const out: Frame[][] = [];
  const pos = st.pos;
  let yaw = st.yaw;
  let s = st.s;
  let prevWidth = st.prevWidth;
  const upW = new THREE.Vector3(0, 1, 0);

  for (let si = 0; si < segs.length; si++) {
    const seg = segs[si];
    const n = Math.max(2, Math.ceil(seg.len / STEP));
    const dsH = seg.len / n;
    if (seg.startDrop) pos.y -= seg.startDrop;
    const y0 = pos.y;
    if (seg.loop) {
      // the loop's plane is turned a little so that its sideways shift is a straight line on the surface: riding it needs
      // no steering, and the exit points the same way as the entry
      const L = seg.loop, al = Math.asin(Math.max(-0.5, Math.min(0.5, L.shift / L.len))), p0 = pos.clone(), s0 = s, W = seg.width ?? 10;
      const side = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));            // right of the entry heading
      const F = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const fl = F.clone().multiplyScalar(Math.cos(al)).addScaledVector(side, -Math.sin(al));
      const rt = side.clone().multiplyScalar(Math.cos(al)).addScaledVector(F, Math.sin(al));
      const frames: Frame[] = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n, q = L.at(u * L.len), w = u * L.len * Math.tan(al);
        const p = p0.clone().addScaledVector(fl, q.x).addScaledVector(upW, q.y).addScaledVector(rt, w);
        const up = fl.clone().multiplyScalar(-Math.sin(q.a)).addScaledVector(upW, Math.cos(q.a));
        const fwd = fl.clone().multiplyScalar(Math.cos(q.a)).addScaledVector(upW, Math.sin(q.a)).multiplyScalar(Math.cos(al)).addScaledVector(rt, Math.sin(al));
        const width = prevWidth + (W - prevWidth) * smooth((u * L.len) / (seg.taper ?? 12));
        frames.push({ s: s0 + u * L.len / Math.cos(al), seg: st.segIndex + si, u, pos: p, fwd, right: new THREE.Vector3().crossVectors(fwd, up).normalize(), up, width, loop: true });
      }
      out.push(frames);
      pos.copy(frames[n].pos); s = frames[n].s; prevWidth = W;
      continue;
    }
    const turn = seg.turn ?? 0;
    // normalise the ease weights so the heading changes by exactly `turn`
    let wsum = 0;
    for (let i = 0; i < n; i++) wsum += easeInOut((i + 0.5) / n, seg.ease);
    const frames: Frame[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      if (i > 0) {
        const w = easeInOut((i - 0.5) / n, seg.ease) / (wsum || 1);
        const yawMid = yaw - (turn * w) / 2;
        pos.x += Math.sin(yawMid) * dsH;
        pos.z += Math.cos(yawMid) * dsH;
        yaw -= turn * w;
        const prevY = pos.y;
        pos.y = y0 + (seg.height ? seg.height(u) : 0);
        s += Math.hypot(dsH, pos.y - prevY);
      }
      // slope from the height profile (central difference)
      const du = 1 / n;
      const h0 = seg.height ? seg.height(Math.max(0, u - du)) : 0;
      const h1 = seg.height ? seg.height(Math.min(1, u + du)) : 0;
      const grade = (h1 - h0) / ((Math.min(1, u + du) - Math.max(0, u - du)) * seg.len || 1);
      const flat = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const fwd = flat.clone().multiplyScalar(1).add(new THREE.Vector3(0, grade, 0)).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, upW).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const bankMag = (seg.bank ?? 0) * easeInOut(u, seg.ease);
      const b = bankMag * Math.sign(turn) + (seg.roll ? seg.roll(u) : 0); // right turn → right (inner) edge down
      if (b !== 0) {
        const r2 = right.clone().multiplyScalar(Math.cos(b)).addScaledVector(up, -Math.sin(b));
        const u2 = up.clone().multiplyScalar(Math.cos(b)).addScaledVector(right, Math.sin(b));
        right.copy(r2);
        up.copy(u2);
      }
      const segW = seg.width ?? 10;
      const width = prevWidth + (segW - prevWidth) * smooth((u * seg.len) / (seg.taper ?? 12));
      frames.push({ s, seg: st.segIndex + si, u, pos: pos.clone(), fwd, right, width, up });
    }
    out.push(frames);
    // after a gap the next piece starts at its own width
    prevWidth = seg.section === 'none' ? (segs[si + 1]?.width ?? 10) : (seg.width ?? 10);
  }
  st.yaw = yaw; st.s = s; st.prevWidth = prevWidth; st.segIndex += segs.length;
  return out;
}

/**
 * Drop with bounded curvature, so a bike at speed stays on the ground over the crest:
 * convex crest (curvature kTop) → straight slope → concave bottom (curvature kBottom).
 * Returns the horizontal length the segment must have and its height profile (negative = down).
 */
export function slopeProfile(drop: number, slope: number, kTop: number, kBottom: number): { len: number; height: (u: number) => number } {
  const x1 = slope / kTop, d1 = (slope * slope) / (2 * kTop);
  const x3 = slope / kBottom, d3 = (slope * slope) / (2 * kBottom);
  const d2 = Math.max(0, drop - d1 - d3), x2 = d2 / slope;
  const len = x1 + x2 + x3;
  return {
    len,
    height: (u) => {
      const x = u * len;
      if (x < x1) return (-kTop * x * x) / 2;
      if (x < x1 + x2) return -d1 - slope * (x - x1);
      const t = Math.min(x3, x - x1 - x2);
      return -d1 - d2 - (slope * t - (kBottom * t * t) / 2);
    },
  };
}
