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
 */
const WOOD: RGB[] = [0xa8703c, 0xb97f45, 0x9a6433, 0xc08a50, 0xae7840].map((h) => rgb(h));
const WOOD_GAP = rgb(0x3a2413), STEEL = rgb(0x677588), STEEL2 = rgb(0x768499), SEAM = rgb(0x2b323d), TREAD = rgb(0x98a5b8), RIVET = rgb(0x4b5666);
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
  if (surface !== 'wood' && surface !== 'metal' && surface !== 'glass' && surface !== 'turbo') return false;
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
  // turbo: big arrows across the whole road, bright enough to read as light
  const n = Math.max(1, Math.round(len / 1)), A = tint(rgb(look.a), 1.9), W = tint(rgb(0xffffff), 1.25);
  for (let i = 0; i < n; i++) patch(g, (len * i) / n, (len * (i + 1)) / n, L, R, 0, TURBO);
  for (let m = 0.4, i = 0; m + 3.2 < len; m += 2.6, i++) for (const s of [-1, 1])
    patch(g, m, m + 0.95, X(s * 0.42), X(0), 0.014, i % 3 === 2 ? W : A, m + 1.9, m + 2.85);
  return true;
}
