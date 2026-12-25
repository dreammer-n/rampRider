import * as THREE from 'three';
import type { Surface } from '../bike/bikeConfig';
import type { Frame } from './path';
import { along, midFrame, noise, rgb, tint, type FaceSink, type Look, type P2, type RGB } from './look';

/**
 * Road materials of the short levels (2026-12-25). Each replaces the grey road surface of a piece with its own flat,
 * coloured parts in the same mesh (no texture, no extra draw call); only the glass panes are a mesh of their own, because
 * they are see-through. Every material also has its own grip (bikeConfig.surfaces) and rolling sound (surfaceSounds.ts).
 *  wood  – boardwalk: warm planks of uneven colour
 *  metal – riveted steel plates with a tread pattern
 *  glass – clear panes on beams: you see the drop under the wheels
 *  turbo – dark road with bright arrows; the boost pads on it do the pushing
 *  dirt  – packed earth with wheel ruts and stones: the bike's home ground
 *  ice   – blue frozen sheet with cracks and snow along the edges; a little slippery
 *  rainbow – seven bright lanes with white studs: the road of the last level
 */
const WOOD: RGB[] = [0xa8703c, 0xb97f45, 0x9a6433, 0xc08a50, 0xae7840].map((h) => rgb(h));
const WOOD_GAP = rgb(0x3a2413), STEEL = rgb(0x677588), STEEL2 = rgb(0x768499), SEAM = rgb(0x2b323d), TREAD = rgb(0x98a5b8), RIVET = rgb(0x4b5666);
const DIRT: RGB[] = [0x8a5a33, 0x95643b, 0x7f522e].map((h) => rgb(h)), RUT = rgb(0x66421f), RUT2 = rgb(0x4d3118), STONE = rgb(0xb7a48c), GRASS = rgb(0x5f9a2f);
const ICE: RGB[] = [0x3f97cf, 0x4fa4d8, 0x338ac4].map((h) => rgb(h)), CRACK = rgb(0xe9fbff), DEEP = rgb(0x1a62a0), SNOW = rgb(0xffffff, 1.05);
const RAINBOW: RGB[] = [0xe01f1f, 0xf06a00, 0xf0bd00, 0x23ab25, 0x0596d2, 0x2344d6, 0x7f22cf].map((h) => rgb(h, 0.86));
const TURBO = rgb(0x141a2e), BEAM = rgb(0xe8eef5), GLINT = rgb(0x8fd0f2);

let glassMat: THREE.MeshStandardMaterial | null = null;
export function glassMaterial(): THREE.MeshStandardMaterial {
  if (!glassMat) {
    glassMat = new THREE.MeshStandardMaterial({ color: 0x0f5fa8, transparent: true, opacity: 0.5, roughness: 0.12, metalness: 0, depthWrite: false });
    glassMat.name = 'glass';
  }
  return glassMat;
}

/** Draws the riding surface of a piece in `surface`; false = nothing drawn (plain road). `glass` takes the see-through panes. */
export function drawSurface(g: FaceSink, glass: FaceSink, surface: Surface | undefined, frames: Frame[], look: Look): boolean {
  if (!surface || surface === 'concrete' || surface === 'grass') return false;
  const last = frames.length - 1, s0 = frames[0].s, len = frames[last].s - s0;
  /** lateral position as a share of the road's width, −0.5 … 0.5, plus metres */
  const X = (share: number, m = 0) => (y: number) => (f: Frame): P2 => [f.width * share + m, y];
  const patch = (to: FaceSink, m0: number, m1: number, a: ReturnType<typeof X>, b: ReturnType<typeof X>, y: number, c: RGB, m2 = m0, m3 = m1) =>
    to.face([along(frames, m0, a(y)), along(frames, m2, b(y)), along(frames, m3, b(y)), along(frames, m1, a(y))], c, midFrame(frames, (m0 + m1) / 2).up);
  const L = X(-0.5), R = X(0.5);

  if (surface === 'wood') {
    const n = Math.max(1, Math.round(len / 0.5)), d = len / n, k0 = Math.round(s0 / 0.5);
    for (let i = 0; i < n; i++) {
      const m = i * d, c = tint(WOOD[Math.floor(noise(k0 + i) * WOOD.length)], 0.9 + 0.2 * noise((k0 + i) * 3 + 1));
      patch(g, m, m + d - 0.055, L, R, 0, c);
      patch(g, m + d - 0.055, m + d, L, R, 0, WOOD_GAP);
      // two nail strips run along the whole boardwalk
      for (const x of [-0.31, 0.31]) patch(g, m + d * 0.32, m + d * 0.5, X(x, -0.05), X(x, 0.05), 0.012, WOOD_GAP);
    }
    return true;
  }
  if (surface === 'metal') {
    const n = Math.max(1, Math.round(len / 2)), d = len / n, k0 = Math.round(s0 / 2);
    for (let i = 0; i < n; i++) for (const side of [0, 1]) {
      const m = i * d, a = X(side ? 0 : -0.5, side ? 0.03 : 0), b = X(side ? 0.5 : 0, side ? 0 : -0.03), k = (k0 + i) * 2 + side;
      const half = d / 2;                                                       // (drawn in 1 m steps: it has to follow bends and hills)
      for (let q = 0; q < 2; q++) patch(g, m + q * half, m + (q + 1) * half - (q ? 0.06 : 0), a, b, 0, tint((i + side) % 2 ? STEEL : STEEL2, 0.95 + 0.1 * noise(k)));
      if (!side) { patch(g, m + d - 0.06, m + d, L, R, 0, SEAM); for (let q = 0; q < 2; q++) patch(g, m + q * half, m + (q + 1) * half, X(0, -0.03), X(0, 0.03), 0, SEAM); }
      // tread: short slanted bars, in turn left and right
      for (let q = 0; q < 6; q++) {
        const x = (side ? 0 : -0.5) + 0.5 * ((q % 3) + 0.5) / 3, z = m + d * (q < 3 ? 0.26 : 0.68), sl = (q + i) % 2 ? 0.16 : -0.16;
        patch(g, z - sl, z - sl + 0.12, X(x, -0.34), X(x, 0.34), 0.01, TREAD, z + sl, z + sl + 0.12);
      }
      for (const x of [side ? 0.03 : -0.47, side ? 0.47 : -0.03]) patch(g, m + 0.12, m + 0.24, X(x, -0.06), X(x, 0.06), 0.012, RIVET);
    }
    return true;
  }
  if (surface === 'glass') {
    const n = Math.max(1, Math.round(len / 3)), d = len / n, A = rgb(look.a);
    for (let i = 0; i < n; i++) {
      const m = i * d;
      for (let q = 0; q < 3; q++) patch(glass, m + (q * d) / 3, m + ((q + 1) * d) / 3, L, R, 0, [1, 1, 1]);
      // two slanted glints per pane: they flash by like reflections
      for (const [x, w] of [[-0.3, 0.1], [0.16, 0.05]]) patch(g, m + d * 0.2, m + d * 0.2 + w * 3, X(x), X(x + 0.12), 0.006, GLINT, m + d * 0.62, m + d * 0.62 + w * 3);
      // frame: cross beams with depth, one beam down the middle, a bright line along both edges
      const beam = (z: number) => {
        patch(g, z, z + 0.16, L, R, 0.008, BEAM);
        for (const [y, dir] of [[z, -1], [z + 0.16, 1]] as const) {
          const f = midFrame(frames, y);
          g.face([along(frames, y, L(0)), along(frames, y, R(0)), along(frames, y, R(-0.45)), along(frames, y, L(-0.45))], tint(A, 0.8), f.fwd.clone().multiplyScalar(dir));
        }
      };
      beam(m); if (i === n - 1) beam(len - 0.16);
      for (let q = 0; q < 3; q++) {
        const a = m + (q * d) / 3, b = m + ((q + 1) * d) / 3;
        patch(g, a, b, X(0, -0.06), X(0, 0.06), 0.006, BEAM);
        for (const s of [-1, 1]) patch(g, a, b, X(s * 0.5, s > 0 ? -0.34 : 0), X(s * 0.5, s > 0 ? 0 : 0.34), 0.006, A);
      }
    }
    return true;
  }
  if (surface === 'dirt') {
    // soil: uneven clods of brown (their corners are pulled about, so no grid shows), tyre tracks with treads, stones, tufts
    const NX = 8, n = Math.max(1, Math.round(len / 0.9)), d = len / n, k0 = Math.round(s0 / 0.9);
    const h = (r: number, q: number, o: number) => noise((k0 + r) * 31 + q * 7 + o);
    const P = (r: number, q: number) => {                       // corner of row r, column q: straight along the piece's outline
      const edge = q === 0 || q === NX, end = r === 0 || r === n;
      return along(frames, r * d + (end ? 0 : (h(r, q, 1) - 0.5) * d * 0.9), X(q / NX - 0.5 + (edge ? 0 : (h(r, q, 2) - 0.5) * 0.09))(0));
    };
    for (let r = 0; r < n; r++) {
      const m = r * d, up = midFrame(frames, m).up;
      for (let q = 0; q < NX; q++) {
        const mid = Math.abs(q - 3.5) < 2.6 ? 0.94 : 1.05;       // worn darker where everybody rides
        g.face([P(r, q), P(r, q + 1), P(r + 1, q + 1), P(r + 1, q)], tint(DIRT[Math.floor(h(r, q, 3) * 3)], mid * (0.93 + 0.12 * h(r, q, 4))), up);
      }
      for (const [t, x] of [-0.24, -0.02, 0.19].entries()) {
        const at = (z: number) => x + 0.03 * Math.sin((s0 + z) * 0.09 + t * 2.1) + 0.012 * Math.sin((s0 + z) * 0.27 + t);
        patch(g, m, m + d, X(at(m), -0.13), X(at(m), 0.13), 0.006, tint(RUT, 0.98 + 0.08 * h(r, t, 5)));
        for (let q = 0; q < 2; q++) for (const w of [-1, 1]) {   // tread blocks, left and right in turn
          const z = m + d * (q * 0.5 + (w > 0 ? 0.25 : 0));
          patch(g, z, z + 0.16, X(at(z), w * 0.02), X(at(z), w * 0.15), 0.012, RUT2, z + 0.08, z + 0.24);
        }
      }
      if (h(r, 0, 6) > 0.5) { const x = h(r, 1, 6) * 0.9 - 0.45, w = 0.06 + 0.1 * h(r, 2, 6); patch(g, m, m + w, X(x, -w), X(x, w * 0.7), 0.02, tint(STONE, 0.75 + 0.35 * h(r, 3, 6)), m + w * 0.6, m + w * 2.1); }
      for (const e of [-1, 1]) if (h(r, e + 1, 7) > 0.35) {      // grass along the edges
        const z = m + 0.6 * d * h(r, e + 1, 8), f = midFrame(frames, z), w = 0.12 + 0.2 * h(r, e + 1, 9);
        for (let q = 0; q < 3; q++) { const a = along(frames, z + q * 0.13, X(e * 0.5, -e * (0.05 + w * (q % 2)))(0)), b = along(frames, z + q * 0.13 + 0.16, X(e * 0.5, -e * (0.05 + w))(0)); g.face([a, b, a.clone().lerp(b, 0.5).addScaledVector(f.up, 0.2 + 0.16 * h(r, q, 10))], tint(GRASS, 0.85 + 0.4 * h(r, q, 11)), f.up); }
      }
    }
    return true;
  }
  if (surface === 'ice') {
    const n = Math.max(1, Math.round(len / 1.5)), d = len / n, k0 = Math.round(s0 / 1.5);
    for (let i = 0; i < n; i++) {
      const m = i * d, h = (j: number) => noise((k0 + i) * 17 + j);
      for (let q = 0; q < 3; q++) patch(g, m, m + d, X(q / 3 - 0.5), X((q + 1) / 3 - 0.5), 0, tint(ICE[Math.floor(h(q) * 3)], 0.96 + 0.08 * h(q + 5)));
      // deep blue veins, bright cracks, long glints
      if (h(9) > 0.4) { const x = h(1) * 0.8 - 0.4, s = (h(2) - 0.5) * 0.3; patch(g, m, m + 0.09, X(x), X(x + 0.16), 0.006, DEEP, m + d * 0.8, m + d * 0.8 + 0.06); patch(g, m + d * 0.78, m + d * 0.78 + 0.08, X(x + 0.16), X(x + 0.16 + s * 0.6), 0.006, DEEP, m + d * 0.3, m + d * 0.3 + 0.05); }
      if (h(3) > 0.3) { const x = h(4) * 0.8 - 0.4, y = x + (h(5) - 0.5) * 0.12; patch(g, m, m + d, X(x, -0.03), X(x, 0.03), 0.008, CRACK); patch(g, m + d * 0.4, m + d * 0.4 + 0.07, X(Math.min(x, y)), X(Math.max(x, y)), 0.008, CRACK, m + d * 0.7, m + d * 0.7 + 0.05); }
      if (h(8) > 0.55) { const x = h(10) * 0.7 - 0.35, w = 0.1 + 0.12 * h(11); patch(g, m + 0.2, m + 1.2, X(x), X(x + w), 0.005, tint(DEEP, 1.25), m + 0.5, m + 1.0); }
      if (h(6) > 0.6) { const x = h(7) * 0.7 - 0.4; patch(g, m, m + 0.5, X(x), X(x + 0.11), 0.007, CRACK, m + 0.8, m + 1.3); }
      // snow blown against the edges, wider and narrower
      for (const s of [-1, 1]) {
        const a = 0.25 + 0.75 * noise((k0 + i) * 3 + s), b = 0.25 + 0.75 * noise((k0 + i + 1) * 3 + s);
        g.face([along(frames, m, X(s * 0.5)(0.018)), along(frames, m, X(s * 0.5, -s * a)(0.018)), along(frames, m + d, X(s * 0.5, -s * b)(0.018)), along(frames, m + d, X(s * 0.5)(0.018))], SNOW, midFrame(frames, m).up);
      }
    }
    return true;
  }
  if (surface === 'rainbow') {
    const n = Math.max(1, Math.round(len)), d = len / n, k0 = Math.round(s0);
    for (let i = 0; i < n; i++) for (let q = 0; q < 7; q++) {
      const m = i * d;
      patch(g, m, m + d, X(q / 7 - 0.5), X((q + 1) / 7 - 0.5), 0, tint(RAINBOW[q], (k0 + i) % 4 < 2 ? 1.08 : 0.94));
      if (q) patch(g, m + d * 0.3, m + d * 0.7, X(q / 7 - 0.5, -0.06), X(q / 7 - 0.5, 0.06), 0.012, SNOW);
    }
    return true;
  }
  // turbo: big arrows across the whole road, bright enough to read as light
  const n = Math.max(1, Math.round(len / 1)), A = tint(rgb(look.a), 1.9), W = tint(rgb(0xffffff), 1.25);
  for (let i = 0; i < n; i++) patch(g, (len * i) / n, (len * (i + 1)) / n, L, R, 0, TURBO);
  for (let m = 0.4, i = 0; m + 3.2 < len; m += 2.6, i++) for (const s of [-1, 1])
    patch(g, m, m + 0.95, X(s * 0.42), X(0), 0.014, i % 3 === 2 ? W : A, m + 1.9, m + 2.85);
  return true;
}
