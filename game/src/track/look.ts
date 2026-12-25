import * as THREE from 'three';
import { bermAt, type Frame, type Segment } from './path';

/**
 * Look of the short levels (2026-12-24): grey road with a centre line, and chunky blocks along both edges in the level's
 * two colours. Yellow / black blocks appear only where the edge is dangerous (before gaps, pieces marked `hazard`).
 * Everything is added to the deck's own mesh (vertex colours), so it costs no draw call.
 */
export interface Look { a: number; b: number; }
/** One colour pair per level, in level order: neighbours never share a colour. */
export const LOOKS: Look[] = [
  { a: 0x18a8e8, b: 0xf4f6f8 }, { a: 0xe23fa0, b: 0x7a3fd0 }, { a: 0xf58a1f, b: 0xf6c62e }, { a: 0x35c14e, b: 0x1d8fd6 }, { a: 0x20c4d8, b: 0x2f62d9 },
  { a: 0xd93fb4, b: 0xf58a1f }, { a: 0x5fd038, b: 0x1fb6d9 }, { a: 0x8a43e0, b: 0xe6e9f2 }, { a: 0xf57a1c, b: 0x7b3a1d }, { a: 0x9ad62b, b: 0x2c9e5a },
  { a: 0xf2b51d, b: 0xe5533d }, { a: 0x20b8c9, b: 0x7fd03a }, { a: 0xe8467c, b: 0x4d55d8 }, { a: 0x9a4fe6, b: 0x24bfe0 }, { a: 0xe0369a, b: 0xf4f6f8 },
  { a: 0x2a8df0, b: 0xf5a21f }, { a: 0xf08a24, b: 0x3a4a63 }, { a: 0xc63fe0, b: 0x3fc7a8 }, { a: 0xf4c222, b: 0x2f7fe0 }, { a: 0xf5702a, b: 0x18b4e8 },
];

export type RGB = [number, number, number];
export type P2 = [number, number];
/** The mesh being built (TrackBuilder's Geo): one flat, evenly coloured face. */
export interface FaceSink { face(p: THREE.Vector3[], c: RGB, out: THREE.Vector3): void; }

/** The deck texture is about this bright (linear): colours are divided by it so they come out as written. */
const TEX_LIN = 0.44;
export const rgb = (hex: number, k = 1): RGB => { const c = new THREE.Color(hex); return [(c.r * k) / TEX_LIN, (c.g * k) / TEX_LIN, (c.b * k) / TEX_LIN]; };
export const ROAD: RGB = [0.30, 0.31, 0.335];
export const UNDER: RGB = [0.16, 0.175, 0.21];
const LINE = rgb(0xe9edf0), DARK = rgb(0x1c222b), YELLOW = rgb(0xf6b90a), BLACK = rgb(0x1a1c20);
const SLATE = rgb(0x46505e), SLATE2 = rgb(0x39424f);
const BLOCK = 3, JOINT = 0.14;

/** Edge block outline (m outside the riding width, height): follows the raised edge the tyres feel, then drops outside. */
const EDGE: P2[] = [[-0.03, 0.012], [0.45, 0.075], [0.9, 0.24], [1.22, 0.47], [1.5, 0.52], [1.64, 0.38], [1.64, -0.62], [1.46, -0.8]];

const at = (f: Frame, x: number, y: number) => f.pos.clone().addScaledVector(f.right, x).addScaledVector(f.up, y);
export const noise = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
export const tint = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Point (x from the side's edge, y) at `m` metres into the piece, between two frames. */
export function along(frames: Frame[], m: number, xy: (f: Frame) => P2): THREE.Vector3 {
  const L = frames.length - 1, i = Math.min(L, Math.max(0, (m / (frames[L].s - frames[0].s || 1)) * L)), a = Math.floor(i), b = Math.min(L, a + 1);
  const p = at(frames[a], ...xy(frames[a]));
  return b === a ? p : p.lerp(at(frames[b], ...xy(frames[b])), i - a);
}
export const midFrame = (frames: Frame[], m: number) => frames[Math.min(frames.length - 1, Math.max(0, Math.round((m / (frames[frames.length - 1].s - frames[0].s || 1)) * (frames.length - 1))))];

export interface LookContext { gapBefore: boolean; gapAfter: boolean; void?: (f: Frame) => number; }

export function drawLook(g: FaceSink, seg: Segment, frames: Frame[], look: Look, ctx: LookContext): void {
  const len = frames[frames.length - 1].s - frames[0].s, s0 = frames[0].s;
  const bendy = !!(seg.turn || seg.height || seg.roll || seg.loop), A = rgb(look.a), B = rgb(look.b);
  const strip = (m0: number, m1: number, x0: (f: Frame) => number, x1: (f: Frame) => number, y: number, c: RGB, step = 1) => {
    const n = bendy ? Math.max(1, Math.ceil((m1 - m0) / step)) : 1;
    for (let k = 0; k < n; k++) {
      const a = m0 + ((m1 - m0) * k) / n, b = m0 + ((m1 - m0) * (k + 1)) / n;
      g.face([along(frames, a, (f) => [x0(f), y]), along(frames, a, (f) => [x1(f), y]), along(frames, b, (f) => [x1(f), y]), along(frames, b, (f) => [x0(f), y])], c, midFrame(frames, a).up);
    }
  };

  // ---- edge blocks
  for (const side of [-1, 1]) {
    let m = 0, k = Math.round(s0 / BLOCK);
    while (m < len - 0.05) {
      const danger = seg.hazard || (ctx.gapAfter && len - m < 9) || (ctx.gapBefore && m < 3);
      const size = danger ? 1 : BLOCK, m1 = Math.min(len, m + size);
      const base = danger ? (k % 2 ? YELLOW : BLACK) : k % 2 ? A : B, col = tint(base, 0.94 + 0.12 * noise(k * 2 + side));
      const join = danger ? 0 : Math.min(JOINT, m1 - m);
      const parts: [number, number, RGB][] = join ? [[m, m1 - join, col], [m1 - join, m1, DARK]] : [[m, m1, col]];
      for (const [a0, b0, c] of parts) {
        const n = bendy && b0 - a0 > 0.5 ? Math.ceil((b0 - a0) / 1.0) : 1;
        for (let q = 0; q < n; q++) {
          const a = a0 + ((b0 - a0) * q) / n, b = a0 + ((b0 - a0) * (q + 1)) / n, f = midFrame(frames, (a + b) / 2);
          for (let e = 0; e < EDGE.length - 1; e++) {
            const [x0, y0] = EDGE[e], [x1, y1] = EDGE[e + 1], P = (x: number, y: number) => (fr: Frame): P2 => [side * (fr.width / 2 + x), y > 0 ? y * bermAt(seg, fr.u) : y];
            const out = f.up.clone().multiplyScalar(x1 - x0).addScaledVector(f.right, side * (y0 - y1));
            // the top face a little brighter, the outside a little darker: the blocks read as solid
            g.face([along(frames, a, P(x0, y0)), along(frames, b, P(x0, y0)), along(frames, b, P(x1, y1)), along(frames, a, P(x1, y1))], tint(c, e === 3 ? 1.18 : e >= 5 ? 0.8 : 1), out);
          }
        }
      }
      m = m1; k++;
    }
  }

  // ---- a loop shows its outside: a dark band between coloured panels
  if (seg.loop) {
    const T = -0.83, H = (f: Frame) => f.width / 2 + 1.46, IN = (f: Frame) => f.width * 0.22;
    for (let m = 0, k = 0; m < len - 0.05; m += BLOCK, k++) {
      const m1 = Math.min(len, m + BLOCK), dn = midFrame(frames, (m + m1) / 2).up.clone().negate();
      const panel = (a: number, b: number, x0: (f: Frame) => number, x1: (f: Frame) => number, c: RGB) => {
        for (let q = 0, n = Math.ceil((b - a) / 1); q < n; q++) {
          const u = a + ((b - a) * q) / n, w = a + ((b - a) * (q + 1)) / n;
          g.face([along(frames, u, (f) => [x0(f), T]), along(frames, u, (f) => [x1(f), T]), along(frames, w, (f) => [x1(f), T]), along(frames, w, (f) => [x0(f), T])], c, dn);
        }
      };
      panel(m, m1, (f) => -IN(f), IN, k % 2 ? SLATE : SLATE2);
      for (const s of [-1, 1]) { panel(m, m1 - JOINT, (f) => s * IN(f), (f) => s * H(f), tint(k % 2 ? A : B, 0.92)); panel(m1 - JOINT, m1, (f) => s * IN(f), (f) => s * H(f), DARK); }
    }
  }

  // ---- centre line and edge lines; none over the open middle of a split
  const open = ctx.void;
  if (!open && !seg.surface) for (let m = (7 - (s0 % 7)) % 7; m + 2.4 < len; m += 7) strip(m, m + 2.4, () => -0.09, () => 0.09, 0.02, LINE);
  if (seg.surface !== 'glass') for (const side of [-1, 1]) strip(0, len, (f) => side * (f.width / 2 - 0.42) - 0.05, (f) => side * (f.width / 2 - 0.42) + 0.05, 0.02, tint(LINE, 0.72), 2);
  if (open) {
    // the open middle: a rounded striped edge along both lanes, as tall as the collider's
    for (const side of [-1, 1]) for (let m = 0; m < len - 0.5; m += 1) {
      const v = open(midFrame(frames, m + 0.5)) / 2;
      if (v < 0.25) continue;
      const c = Math.round(m) % 2 ? YELLOW : BLACK, H = (f: Frame) => 0.5 * Math.min(1, open(f) / 1.2);
      for (const [[o0, k0], [o1, k1]] of [[[1, 0.02], [0.55, 0.24]], [[0.55, 0.24], [0.2, 0.84]], [[0.2, 0.84], [0, 1.04]], [[0, 1.04], [0, -1.4]]] as [P2, P2][]) {
        const P = (o: number, k: number) => (f: Frame): P2 => [side * (open(f) / 2 + o), k * H(f) + 0.01], f = midFrame(frames, m + 0.5), m1 = Math.min(len, m + 1);
        g.face([along(frames, m, P(o0, k0)), along(frames, m1, P(o0, k0)), along(frames, m1, P(o1, k1)), along(frames, m, P(o1, k1))], tint(c, k1 < 0 ? 0.8 : 1), k1 < 0 ? f.right.clone().multiplyScalar(-side) : f.up);
      }
    }
  }
  // ---- arrows before a fork: three pairs, spreading toward the two lanes
  if (seg.fork) for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
    const m = len - 25 + i * 8, x = 1.1 + i * 0.5, c = i % 2 ? LINE : tint(rgb(look.a), 1.3), Q = (dx: number, dm: number) => along(frames, m + dm, () => [side * (x + dx), 0.024]);
    g.face([Q(0, 0), Q(0.55, 0), Q(1.75, 2.6), Q(1.2, 2.6)], c, midFrame(frames, m).up);
    g.face([Q(0.75, 2.6), Q(2.2, 2.6), Q(2.3, 4.6), Q(2.3, 4.6)], c, midFrame(frames, m).up);
  }
  // ---- striped line across the road at the brink of a gap
  if (ctx.gapAfter || ctx.gapBefore) for (const [m0, m1] of [ctx.gapAfter ? [len - 0.9, len] : null, ctx.gapBefore ? [0, 0.6] : null].filter(Boolean) as P2[]) {
    const W = midFrame(frames, m0).width, n = Math.max(6, Math.round(W / 0.8));
    for (let i = 0; i < n; i++) strip(m0, m1, (f) => f.width * (i / n - 0.5), (f) => f.width * ((i + 1) / n - 0.5), 0.022, i % 2 ? YELLOW : BLACK);
  }
}

/**
 * Pipe: a closed round tunnel you ride inside: coloured shell outside, steel panels inside, solid rings. A narrow skylight
 * along the top keeps the road bright, so the next thing is always visible.
 */
const RING_EVERY = 9, RING_LEN = 2.2, WALL_TOP = 154, DA = 14;
export function drawPipe(g: FaceSink, frames: Frame[], look: Look, R: number, ends: { start: boolean; end: boolean }): void {
  const len = frames[frames.length - 1].s - frames[0].s, A = rgb(look.a), B = rgb(look.b), s0 = frames[0].s;
  const pt = (side: number, a: number, off: number) => (f: Frame): P2 => { const t = (a * Math.PI) / 180; return [side * (f.width / 2 + (R + off) * Math.sin(t)), R - (R + off) * Math.cos(t)]; };
  const wall = (m0: number, m1: number, side: number, a0: number, a1: number, off: number, c: RGB, inward: boolean) => {
    const f = midFrame(frames, (m0 + m1) / 2), t = (((a0 + a1) / 2) * Math.PI) / 180;
    const out = f.right.clone().multiplyScalar(side * Math.sin(t)).addScaledVector(f.up, -Math.cos(t)).multiplyScalar(inward ? -1 : 1);
    g.face([along(frames, m0, pt(side, a0, off)), along(frames, m1, pt(side, a0, off)), along(frames, m1, pt(side, a1, off)), along(frames, m0, pt(side, a1, off))], c, out);
  };
  const endFace = (m: number, side: number, a0: number, a1: number, o0: number, o1: number, c: RGB, dir: number) => {
    const f = midFrame(frames, m);
    g.face([along(frames, m, pt(side, a0, o0)), along(frames, m, pt(side, a1, o0)), along(frames, m, pt(side, a1, o1)), along(frames, m, pt(side, a0, o1))], c, f.fwd.clone().multiplyScalar(dir));
  };
  const nRing = Math.max(2, Math.round(len / RING_EVERY) + 1);
  for (let r = 0; r < nRing; r++) {
    const portal = (r === 0 && ends.start) || (r === nRing - 1 && ends.end), L = portal ? 1.6 : RING_LEN;
    const m0 = Math.min(len - L, ((len - L) * r) / (nRing - 1)), m1 = m0 + L, oOut = portal ? 0.95 : 0.55, oIn = portal ? -0.18 : -0.05;
    const id = Math.round((s0 + m0) / RING_EVERY);
    for (const side of [-1, 1]) for (let i = 0, a = 0; a < 180; i++, a += 180 / 9) {
      const a1 = a + 180 / 9, c = tint(portal ? (i % 2 ? A : tint(A, 0.86)) : (i + id) % 2 ? A : B, 0.95 + 0.1 * noise(id * 9 + i)), mid = (a + a1) / 2;
      for (const [p, q] of [[a, mid], [mid, a1]]) {
        wall(m0, m1, side, p, q, oIn, c, true); wall(m0, m1, side, p, q, oOut, tint(c, 0.9), false);
        endFace(m0, side, p, q, oIn, oOut, tint(c, 0.8), -1); endFace(m1, side, p, q, oIn, oOut, tint(c, 0.8), 1);
      }
    }
    // the flat strips closing the ring over the road and under it
    const f = midFrame(frames, (m0 + m1) / 2), c = tint(A, 0.95);
    for (const [y, dir, on] of [[2 * R - oIn, -1, true], [2 * R + oOut, 1, true], [-oOut, -1, true]] as [number, number, boolean][]) if (on)
      g.face([along(frames, m0, (fr) => [-fr.width / 2, y]), along(frames, m0, (fr) => [fr.width / 2, y]), along(frames, m1, (fr) => [fr.width / 2, y]), along(frames, m1, (fr) => [-fr.width / 2, y])], c, f.up.clone().multiplyScalar(dir));
    for (const [m, dir] of [[m0, -1], [m1, 1]]) for (const [y0, y1] of [[2 * R - oIn, 2 * R + oOut], [-oOut, -0.02]])
      g.face([along(frames, m, (fr) => [-fr.width / 2, y0]), along(frames, m, (fr) => [fr.width / 2, y0]), along(frames, m, (fr) => [fr.width / 2, y1]), along(frames, m, (fr) => [-fr.width / 2, y1])], tint(c, 0.8), f.fwd.clone().multiplyScalar(dir));
  }
  // ---- side walls: steel panels, a coloured rail along the top edge
  const PANEL = 1.5, nP = Math.max(1, Math.round(len / PANEL));
  for (let k = 0; k < nP; k++) {
    const m0 = (len * k) / nP, m1 = (len * (k + 1)) / nP;
    for (const side of [-1, 1]) {
      for (let a = 0, i = 0; a < WALL_TOP - 1; a += DA, i++) {
        const c = tint((i + k) % 2 ? SLATE : SLATE2, 0.95 + 0.1 * noise(k * 7 + i));
        wall(m0, m1, side, a, a + DA, 0, c, true);
        wall(m0, m1, side, a, a + DA, 0.32, tint(Math.floor(k / 6) % 2 ? A : B, (i + k) % 2 ? 0.92 : 0.8), false);
      }
      wall(m0, m1, side, WALL_TOP - 8, WALL_TOP, -0.03, k % 2 ? A : B, true);
      const f = midFrame(frames, m0), T = (o: number) => pt(side, WALL_TOP, o);
      g.face([along(frames, m0, T(-0.03)), along(frames, m1, T(-0.03)), along(frames, m1, T(0.32)), along(frames, m0, T(0.32))], k % 2 ? A : B, f.up);
    }
    // underside
    g.face([along(frames, m0, (f) => [-f.width / 2, -0.32]), along(frames, m0, (f) => [f.width / 2, -0.32]), along(frames, m1, (f) => [f.width / 2, -0.32]), along(frames, m1, (f) => [-f.width / 2, -0.32])], UNDER, midFrame(frames, m0).up.clone().negate());
  }
  // floor dashes
  for (let m = (7 - (s0 % 7)) % 7; m + 2.4 < len; m += 7) for (let q = 0; q < 2; q++)
    g.face([along(frames, m + q * 1.2, () => [-0.08, 0.02]), along(frames, m + q * 1.2, () => [0.08, 0.02]), along(frames, m + q * 1.2 + 1.2, () => [0.08, 0.02]), along(frames, m + q * 1.2 + 1.2, () => [-0.08, 0.02])], LINE, midFrame(frames, m).up);
}
