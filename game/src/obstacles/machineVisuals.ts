import * as THREE from 'three';
import { bevelBox, C, crop, Kit, rod, turned } from './machineKit';
import { M, OUT } from './machineKinds';

/**
 * Models of the machines (2026-12-25, second version): heavy steel frames on striped feet, purple joints, panels of
 * coloured cells, light strips. Shapes follow the obstacle design sheet; sizes follow machineKinds (what you see is what
 * you hit). Models that point sideways are built pointing to +x and turned by the runtime.
 */
export { airMaterial, bevelBox, C, glowMaterial, machineMaterial, paint } from './machineKit';
type P3 = [number, number, number];

/** Striped foot on a bracket beside the road (x = its distance from the road's middle, mirrored by the sign). */
function foot(k: Kit, x: number, d = 1.7, w = 1.3): void {
  const s = Math.sign(x);
  k.box(1.7, 0.36, d * 0.72, C.steel, x - s * 0.5, -0.42, 0, 'steel')                 // bracket under the edge blocks
    .box(w + 0.16, 0.26, d + 0.12, C.dark, x, 0.05, 0, 'plain', 0.08)
    .box(w, 0.44, d, C.white, x, 0.38, 0, 'hazard', 0.05)
    .box(w * 0.84, 0.3, d * 0.8, C.steel, x, 0.72, 0, 'steel', 0.1)
    .lit(w * 0.4, 0.1, d * 0.82, x, 0.72, 0);
  for (const a of [-1, 1]) for (const b of [-1, 1]) k.cyl(0.08, 0.1, C.light, x + a * w * 0.42, 0.63, b * d * 0.42, 'y', 'plain', 6);
}
/** Purple joint: a heavy block with a round bearing on both faces. */
function joint(k: Kit, x: number, y: number, s: number, d: number): void {
  k.box(s, s, d, C.purple, x, y, 0, 'plain', s * 0.18).cyl(s * 0.33, d + 0.16, C.steel, x, y, 0, 'z', 'plain', 16).cyl(s * 0.17, d + 0.26, C.yellow, x, y, 0, 'z', 'plain', 12)
    .bolts(s * 0.42, 4, x, y, d / 2 + 0.01).bolts(s * 0.42, 4, x, y, -d / 2 - 0.01);
}

/** Portal over the road (slider, gate, hammers). */
export function portalGeo(W: number, h: number, kind: 'slider' | 'gate' | 'hammers'): THREE.BufferGeometry {
  const k = new Kit(), x = W / 2 + OUT;
  if (kind === 'hammers') {
    // two robot arms that meet in a beam: foot, forearm, elbow, upper arm with a ram beside it
    for (const s of [-1, 1]) {
      const F: P3 = [s * x, 0.8, 0], E: P3 = [s * (x + 0.45), h * 0.5, 0], T: P3 = [s * (x - 0.95), h + 0.1, 0];
      foot(k, s * x, 2, 1.5);
      k.strut(F, E, 0.66, 0.74, C.steel).strut([F[0], 1.25, 0], [s * (x + 0.2), 2.3, 0], 0.74, 0.82, C.white, 'hazard', 0.04)
        .strut(E, T, 0.5, 0.56, C.steel).pipe([E[0] - s * 0.05, E[1] + 0.2, 0.42], [T[0] + s * 0.5, T[1] - 0.45, 0.42], 0.1, C.light).pipe([E[0] - s * 0.05, E[1] + 0.2, 0.42], [E[0] - s * 0.6, E[1] + 1.35, 0.42], 0.16, C.yellow);
      joint(k, E[0], E[1], 0.95, 0.95); joint(k, T[0], T[1], 0.98, 0.98);
      k.lit(0.12, 0.7, 0.6, s * (x + 0.33), h * 0.36, 0);
    }
    const L = 2 * (x - 0.95);
    k.box(L, 0.56, 0.6, C.steel, 0, h + 0.1, 0, 'steel', 0.12).box(L * 0.3, 0.66, 0.7, C.white, 0, h + 0.1, 0, 'hazard', 0.05);
    for (const s of [-1, 1]) k.box(0.3, 0.7, 0.74, C.yellow, s * L * 0.18, h + 0.1, 0, 'plain', 0.08).box(0.3, 0.7, 0.74, C.yellow, s * L * 0.34, h + 0.1, 0, 'plain', 0.08);
    return k.done();
  }
  const two = kind === 'gate';
  for (const s of [-1, 1]) {
    foot(k, s * x, two ? 2.4 : 1.7, 1.35);
    if (two) {
      // a pair of heavy columns with a cable duct between them
      for (const z of [-0.62, 0.62]) k.box(0.6, h - 0.5, 0.5, C.purple, s * x, 0.7 + (h - 0.7) / 2, z, 'plain', 0.1).box(0.68, 0.5, 0.58, C.steel, s * x, 1.15, z, 'steel', 0.08).box(0.68, 0.34, 0.58, C.steel, s * x, h * 0.55, z, 'steel', 0.08)
        .lit(0.16, h * 0.24, 0.54, s * (x - 0.02), h * 0.74, z, C.yellow);
      for (const q of [-0.16, 0.16]) k.pipe([s * (x + 0.2), 0.7, q], [s * (x + 0.2), h, q], 0.08, C.dark, 8);
      k.box(0.86, 0.5, 2, C.steel, s * x, h + 0.02, 0, 'steel', 0.12).box(0.7, 0.36, 1.7, C.yellow, s * x, h + 0.42, 0, 'plain', 0.1).cyl(0.22, 0.4, C.light, s * x, h + 0.76, 0, 'y', 'plain', 12);
    } else {
      k.box(0.54, h - 0.4, 0.56, C.steel, s * x, 0.7 + (h - 0.6) / 2, 0, 'steel', 0.09).box(0.14, h - 1.7, 0.62, C.light, s * x, 1.3 + (h - 1.7) / 2, 0, 'plain', 0.03)
        .box(0.74, 0.86, 0.76, C.purple, s * x, h * 0.36, 0, 'plain', 0.13).lit(0.3, 0.36, 0.8, s * x, h * 0.36, 0, C.orange);
      joint(k, s * x, h + 0.08, 0.98, 0.94);
    }
  }
  if (!two) {
    for (const [y, z] of [[h + 0.28, 0], [h - 0.12, 0]]) k.cyl(0.1, 2 * x, C.light, 0, y, z, 'x', 'plain', 10);
    k.box(W + 1.4, 0.05, 0.62, C.dark, 0, 0.02, 0, 'plain', 0.02).box(W + 1.4, 0.055, 0.1, C.light, 0, 0.025, 0.2, 'plain', 0.01).box(W + 1.4, 0.055, 0.1, C.light, 0, 0.025, -0.2, 'plain', 0.01);   // floor rail, flush with the road
  } else {
    for (const z of [-0.62, 0.62]) k.box(2 * x - 0.4, 0.44, 0.34, C.steel, 0, h + 0.08, z, 'steel');
    k.box(W * 0.84, 0.5, 1.6, C.white, 0, h + 0.08, 0, 'hazard', 0.05).box(W * 0.8, 0.74, 1.04, C.dark, 0, h + 0.7, 0, 'plain', 0.12);
    for (const s of [-1, 1]) k.box(0.3, 0.86, 1.16, C.yellow, s * W * 0.4, h + 0.7, 0, 'plain', 0.08);
    k.box(W + 1.4, 0.05, 0.9, C.dark, 0, 0.02, 0, 'plain', 0.02);
  }
  return k.done();
}

/** Sliding panel, `w` m wide, centred on its own middle, hanging from the rail at y = `rail`. */
export function sliderPanelGeo(w: number, rail: number, color: number): THREE.BufferGeometry {
  const k = new Kit(), h = M.slider.h, y = h / 2 + 0.12, t = M.slider.t, b = 0.26;
  k.box(w - 0.3, h - 0.3, t * 0.5, C.dark, 0, y, 0, 'plain', 0.02).panel(w - 2 * b + 0.04, h - 2 * b + 0.04, t * 0.62, color, 0, y, 0);
  for (const s of [-1, 1]) {
    k.box(b, h, t, C.steel, s * (w / 2 - b / 2), y, 0, 'steel', 0.07).box(w - 0.2, b, t, C.steel, 0, y + s * (h / 2 - b / 2), 0, 'steel', 0.07);
    for (const q of [-1, 1]) k.box(0.52, 0.52, t + 0.1, C.light, s * (w / 2 - 0.23), y + q * (h / 2 - 0.23), 0, 'steel', 0.12).bolts(0.12, 3, s * (w / 2 - 0.23), y + q * (h / 2 - 0.23), t / 2 + 0.05).bolts(0.12, 3, s * (w / 2 - 0.23), y + q * (h / 2 - 0.23), -t / 2 - 0.05);
    // hangers on the rail
    k.box(0.3, rail - h + 0.2, 0.26, C.dark, s * w * 0.3, (rail + h) / 2, 0).box(0.66, 0.66, 0.5, C.purple, s * w * 0.3, rail + 0.08, 0, 'plain', 0.12).cyl(0.16, 0.6, C.yellow, s * w * 0.3, rail + 0.08, 0, 'z', 'plain', 12);
  }
  // hazard skirt low on the panel: this is what a wheel would hit
  k.box(w - 0.56, 0.34, t + 0.04, C.white, 0, 0.5, 0, 'hazard', 0.03);
  return k.done(0.2);
}
/** Arrow of a slider: a separate part, turned so that it always points at the open half. */
export const sliderSignGeo = (): THREE.BufferGeometry => new Kit().chevron(1.35, 1, 0, 0, 0, M.slider.t * 0.62 + 0.02).done(0);

/** Leaf of a gate door: its inner edge at x = 0, reaching outward to +x by `w`. The inner leaf has the bumper that meets the other door. */
export function doorGeo(w: number, inner: boolean): THREE.BufferGeometry {
  const k = new Kit(), h = M.gate.h, t = M.gate.t, mid = h * 0.5 + 0.1;
  k.box(w - 0.2, h * 0.62, t * 0.4, C.dark, w / 2, mid, 0, 'plain', 0.02).panel(w - 0.44, h * 0.6, t * 0.5, inner ? C.orange : C.blue, w / 2 + 0.04, mid, 0);
  if (inner) k.chevron(1.05, -1, w * 0.52, mid, 0, t * 0.5);
  for (const y of [0.36, h - 0.14]) {
    k.box(w, 0.46, t + 0.04, C.yellow, w / 2, y, 0, 'plain', 0.09);
    if (inner) k.chevron(0.3, -1, w * 0.35, y, 0, t + 0.04).chevron(0.3, -1, w * 0.7, y, 0, t + 0.04); else k.box(w * 0.6, 0.28, t + 0.07, C.white, w / 2, y, 0, 'hazard', 0.02);
    k.box(0.26, 0.6, t + 0.14, C.steel, w - 0.13, y, 0, 'steel', 0.06);
  }
  k.box(0.2, h * 0.6, t, C.steel, w - 0.12, mid, 0, 'steel').box(0.2, h * 0.6, t, C.steel, 0.24, mid, 0, 'steel');
  // the edge that meets the other door: a striped rubber bumper in a steel jaw
  if (inner) k.box(0.3, h + 0.08, t + 0.18, C.steel, 0.22, h / 2 + 0.12, 0, 'steel', 0.08).box(0.18, h, t + 0.24, C.white, 0.09, h / 2 + 0.12, 0, 'hazard', 0.05);
  return k.done(0.2);
}

/** Hammer: pivot at the origin, hanging along −y. */
export function hammerGeo(color: number): THREE.BufferGeometry {
  const H = M.hammers, k = new Kit(), y = -H.arm, L = H.headHalf * 2;
  joint(k, 0, 0, 0.92, 0.86);
  k.box(0.46, 1, 0.5, C.steel, 0, -0.85, 0, 'steel', 0.09).pipe([-0.15, -1.2, 0], [-0.15, y + 1.3, 0], 0.1, C.light).pipe([0.15, -1.2, 0], [0.15, y + 1.3, 0], 0.1, C.light)
    .box(0.6, 0.3, 0.5, C.dark, 0, -H.arm * 0.5, 0, 'plain', 0.07)
    .box(0.6, 0.72, 0.66, C.yellow, 0, y + H.headR + 0.36, 0, 'plain', 0.13).box(0.36, 0.3, 0.72, C.dark, 0, y + H.headR + 0.36, 0, 'plain', 0.05).cyl(0.42, 0.24, C.steel, 0, y + H.headR + 0.02, 0, 'y', 'plain', 14);
  // the head: a barrel of cells between two heavy hoops, dark studded faces
  k.cyl(H.headR * 0.95, L * 0.84, color, 0, y, 0, 'z', 'cells', 24, undefined, 2);
  k.cyl(H.headR * 0.98, 0.1, C.ink, 0, y, 0, 'z', 'plain', 24);
  for (const s of [-1, 1]) k.cyl(H.headR, 0.3, s > 0 ? C.purple : C.red, 0, y, s * (H.headHalf - 0.17), 'z', 'plain', 24)
    .put(rod(H.headR * 0.84, 0.1, 24), C.dark, 0, y, s * H.headHalf, 'cells', Math.PI / 2).bolts(H.headR * 0.9, 8, 0, y, s * (H.headHalf - 0.03), 'z', 0.05);
  return k.done(0);
}

/** Crossbar tower (static): a stacked column with light rings on a striped base plate. */
export function towerGeo(): THREE.BufferGeometry {
  const k = new Kit(), X = M.crossbar;
  k.box(2.7, 0.3, 2.7, C.steel, 0, -0.32, 0, 'steel', 0.08).box(2.3, 0.2, 2.3, C.white, 0, -0.08, 0, 'hazard', 0.04)
    .put(turned([[0, 0], [1.02, 0], [1.02, 0.16], [0.94, 0.24], [0.78, 0.42], [0.7, 0.5], [0, 0.5]], 20), C.steel);
  // column: dark core, wide collars above and below every arm hub
  k.cyl(0.42, 5.2, C.dark, 0, 2.9, 0, 'y', 'plain', 18);
  for (const y of [0.6, 1.44, 2.62, 3.48, 4.2, 5.02]) k.cyl(0.62, 0.16, C.light, 0, y, 0, 'y', 'plain', 20);
  for (const y of [2.32, 3.98]) k.cyl(0.6, 0.08, C.yellow, 0, y, 0, 'y', 'plain', 20);
  return k.put(turned([[0, 5.1], [0.6, 5.1], [0.66, 5.18], [0.66, 5.42], [0.56, 5.56], [0.3, 5.66], [0.3, 5.8], [0.22, 5.86], [0, 5.86]], 20), C.steel).cyl(X.post * 0.98, 0.12, C.purple, 0, 5.3, 0, 'y', 'plain', 20).done();
}
/** Crossbar arms: a low pair along ±z (it sweeps the road), and two pairs high over the rider's head. */
export function armsGeo(L: number): THREE.BufferGeometry {
  const k = new Kit(), X = M.crossbar;
  const pair = (y: number, axis: 'x' | 'z', len: number, flip: boolean) => {
    const at = (d: number): P3 => axis === 'x' ? [d, y, 0] : [0, y, d];
    k.cyl(0.66, 0.56, C.steel, 0, y, 0, 'y', 'steel', 20, undefined, 4);
    for (const s of [-1, 1]) {
      const c = (s > 0) !== flip ? C.orange : C.green;
      k.cyl(0.36, 0.5, C.yellow, ...at(s * 0.82), axis, 'plain', 14).cyl(0.28, 0.4, C.dark, ...at(s * 1.2), axis, 'plain', 14)
        .cyl(X.armR + 0.02, len - 1.3, c, ...at((s * (len + 1.2)) / 2), axis, 'plain', 14);
      for (let d = 2.4; d < len - 0.9; d += 1.7) k.cyl(X.armR + 0.055, 0.2, C.light, ...at(s * d), axis, 'plain', 14).cyl(X.armR + 0.06, 0.05, C.ink, ...at(s * d), axis, 'plain', 14);
      k.cyl(X.armR + 0.1, 0.5, C.dark, ...at(s * (len - 0.25)), axis, 'plain', 14).cyl(X.armR + 0.02, 0.1, C.yellow, ...at(s * (len + 0.02)), axis, 'plain', 14);
    }
    for (const s of [-1, 1]) k.lit(axis === 'x' ? 0.3 : 0.14, 0.2, axis === 'x' ? 0.14 : 0.3, axis === 'x' ? 0 : s * 0.62, y, axis === 'x' ? s * 0.62 : 0, C.orange);
  };
  pair(X.armY, 'z', L, false); pair(X.upperY, 'x', L * 0.6, true); pair(4.6, 'z', L * 0.42, true);
  return k.done(0);
}

/** Pillar: base at the origin, M.pillar.h tall: a window of cells between four steel posts. */
export function pillarGeo(color: number): THREE.BufferGeometry {
  const k = new Kit(), a = M.pillar.half, h = M.pillar.h;
  const y0 = 0.72, y1 = h - 0.34, m = (y0 + y1) / 2;
  k.box(a * 2 - 0.24, h - 0.3, a * 2 - 0.24, C.dark, 0, h / 2, 0, 'plain', 0.03);
  // four windows, set back between the posts
  for (let i = 0; i < 4; i++) { const t = (i * Math.PI) / 2, r = a - 0.09; k.put(crop(new THREE.PlaneGeometry(a * 2 - 0.36, y1 - y0), 0.42, 0.75), color, Math.sin(t) * r, m, Math.cos(t) * r, 'cells', 0, t); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(0.24, h - 0.2, 0.24, C.light, x * (a - 0.1), h / 2, z * (a - 0.1), 'steel', 0.06);
  k.box(a * 2 + 0.1, 0.3, a * 2 + 0.1, C.steel, 0, h - 0.2, 0, 'steel', 0.1).put(turned([[0, h - 0.06], [a * 1.05, h - 0.06], [a * 0.8, h + 0.08], [0, h + 0.08]], 4), C.light, 0, 0, 0, 'plain', 0, Math.PI / 4)
    .box(a * 2 + 0.08, 0.2, a * 2 + 0.08, C.steel, 0, 0.7, 0, 'steel', 0.06).box(a * 2 + 0.06, 0.42, a * 2 + 0.06, C.white, 0, 0.38, 0, 'hazard', 0.03)
    .lit(a * 0.9, 0.09, a * 2 + 0.12, 0, h - 0.2, 0).lit(a * 2 + 0.12, 0.09, a * 0.9, 0, h - 0.2, 0);
  return k.done(0.15);
}
/** Flush socket a pillar comes out of: striped collar, dark hatch, corner plates. */
export function socketGeo(): THREE.BufferGeometry {
  const k = new Kit(), a = M.pillar.half + 0.27;
  for (const s of [-1, 1]) k.box(a * 2 + 0.24, 0.05, 0.3, C.white, 0, 0.02, s * a, 'hazard', 0.015).box(0.3, 0.05, a * 2 - 0.2, C.white, s * a, 0.02, 0, 'hazard', 0.015);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(0.38, 0.07, 0.38, C.steel, x * a, 0.025, z * a, 'plain', 0.02);
  return k.box(a * 2 - 0.2, 0.025, a * 2 - 0.2, C.ink, 0, 0.012, 0, 'plain', 0.008).done(0);
}

/** Drum: axis along z through the origin; the bearings (`cradle`) don't turn. */
export function drumGeo(): THREE.BufferGeometry {
  const k = new Kit(), D = M.drum, n = 3, w = (D.half * 2 - 0.6) / n;
  for (let i = 0; i < n; i++) k.cyl(D.r - 0.02, w - 0.02, i % 2 ? C.orange : C.blue, 0, 0, -D.half + 0.3 + (i + 0.5) * w, 'z', 'cells', 28, undefined, 2);
  for (let i = 1; i < n; i++) k.cyl(D.r + 0.01, 0.12, C.light, 0, 0, -D.half + 0.3 + i * w, 'z', 'plain', 28);
  for (const s of [-1, 1]) k.cyl(D.r + 0.02, 0.34, C.orange, 0, 0, s * (D.half - 0.16), 'z', 'plain', 28).cyl(D.r + 0.03, 0.08, C.steel, 0, 0, s * (D.half - 0.36), 'z', 'plain', 28)
    .cyl(D.r * 0.74, 0.08, C.dark, 0, 0, s * (D.half + 0.02), 'z', 'plain', 24).cyl(D.r * 0.42, 0.12, C.yellow, 0, 0, s * (D.half + 0.03), 'z', 'plain', 16).bolts(D.r * 0.87, 10, 0, 0, s * (D.half + 0.02), 'z', 0.06).bolts(D.r * 0.58, 6, 0, 0, s * (D.half + 0.06));
  return k.done(0);
}
export function cradleGeo(): THREE.BufferGeometry {
  const k = new Kit(), D = M.drum;
  for (const s of [-1, 1]) {
    const z = s * (D.half + 0.32);
    k.box(1.7, 0.3, 0.42, C.yellow, 0, 0.24 - D.r, z, 'plain', 0.08).box(1, 0.18, 0.46, C.white, 0, 0.24 - D.r, z, 'hazard', 0.02);
    for (const q of [-1, 1]) k.strut([q * 0.6, 0.36 - D.r, z], [q * 0.12, 0, z], 0.24, 0.26, C.steel).cyl(0.16, 0.3, C.dark, q * 0.6, 0.15 - D.r, z, 'z', 'plain', 12);
    k.cyl(0.36, 0.38, C.purple, 0, 0, z, 'z', 'plain', 16).cyl(0.2, 0.46, C.light, 0, 0, z, 'z', 'plain', 12);
  }
  return k.done(0);
}
/** Two rails across the road for a drum, with striped buffers at the ends. */
export function railsGeo(W: number): THREE.BufferGeometry {
  const k = new Kit(), z = M.drum.half + 0.32;
  for (const s of [-1, 1]) {
    k.box(W + 0.6, 0.04, 0.62, C.dark, 0, 0.015, s * z, 'plain', 0.01);
    for (const q of [-0.17, 0.17]) k.box(W + 0.6, 0.06, 0.09, C.light, 0, 0.03, s * z + q, 'plain', 0.02);
    for (const e of [-1, 1]) k.box(0.46, 0.7, 0.8, C.white, e * (W / 2 + 0.62), 0.42, s * z, 'hazard', 0.07).box(0.3, 0.34, 0.5, C.dark, e * (W / 2 + 0.36), 0.5, s * z, 'plain', 0.08).lit(0.5, 0.08, 0.5, e * (W / 2 + 0.62), 0.82, s * z);
  }
  return k.done(0.15);
}

/** Ball: coloured panels of cells, steel bands with bolted caps where they meet. */
export function ballGeo(): THREE.BufferGeometry {
  const r = M.ball.r, k = new Kit(), cols = [C.orange, C.blue, C.yellow, C.purple, C.green, C.orange, C.blue, C.yellow];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) k.put(new THREE.SphereGeometry(r * 0.99, 9, 8, (i * Math.PI) / 2, Math.PI / 2, (j * Math.PI) / 2, Math.PI / 2), cols[(i + j * 5) % 8], 0, 0, 0, 'cells');
  // band: flat steel strip with dark edges, three around the ball
  const band = () => turned([[r * 0.985, -0.12], [r + 0.025, -0.1], [r + 0.04, -0.06], [r + 0.04, 0.06], [r + 0.025, 0.1], [r * 0.985, 0.12]], 36);
  k.put(band(), C.steel).put(band(), C.steel, 0, 0, 0, 'plain', Math.PI / 2).put(band(), C.steel, 0, 0, 0, 'plain', 0, 0, Math.PI / 2);
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) k.cyl(0.3, 0.16, C.light, x * r, y * r, z * r, x ? 'x' : y ? 'y' : 'z', 'plain', 14).cyl(0.13, 0.22, C.dark, x * r, y * r, z * r, x ? 'x' : y ? 'y' : 'z', 'plain', 10);
  return k.done(0);
}

/** Painted ring where a ball lands. */
export const bounceMarkGeo = (): THREE.BufferGeometry => {
  const k = new Kit();
  for (const [r0, r1, c] of [[0.98, 1.06, C.white], [0.62, 0.86, C.yellow], [0, 0.34, C.orange]] as const) k.put(new THREE.RingGeometry(r0, r1, 28), c, 0, 0.025, 0, 'plain', -Math.PI / 2);
  return k.done(0);
};

/** Fan housing: ring about the z axis (the wind blows along +z), centred at the origin. */
export function fanRingGeo(r: number): THREE.BufferGeometry {
  const k = new Kit(), d = 1.9, R = r + 0.5, n = 10;
  // shell: rolled lips on both faces, a sunk belt for the panels
  k.put(turned([[r, -d / 2], [r + 0.1, -d / 2 - 0.08], [R, -d / 2 - 0.08], [R + 0.1, -d / 2], [R + 0.1, -d / 2 + 0.26], [R, -d / 2 + 0.34], [R, d / 2 - 0.34], [R + 0.1, d / 2 - 0.26], [R + 0.1, d / 2], [R, d / 2 + 0.08], [r + 0.1, d / 2 + 0.08], [r, d / 2], [r - 0.02, 0], [r, -d / 2]].reverse() as [number, number][], 40), C.steel, 0, 0, 0, 'plain', Math.PI / 2);
  k.put(crop(turned([[R + 0.03, -d / 2 + 0.34], [R + 0.03, d / 2 - 0.34]], 40, 8), 1, 0.55), C.purple, 0, 0, 0, 'cells', Math.PI / 2);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; k.box(0.2, 0.62, d * 0.62, i % 5 === 1 ? C.orange : i % 5 === 3 ? C.cyan : C.light, Math.cos(a) * (R + 0.04), Math.sin(a) * (R + 0.04), 0, 'steel', 0.05, a); }
  for (const s of [-1, 1]) k.bolts(r + 0.27, 14, 0, 0, s * (d / 2 + 0.09), 'z', 0.075);
  // the motor's struts sit on the back
  for (const a of [0.5, 0.5 + Math.PI / 2]) k.box(2 * r, 0.18, 0.12, C.dark, 0, 0, -d / 2 + 0.1, 'plain', 0.03, a);
  return k.done(0);
}
export function fanBladesGeo(r: number): THREE.BufferGeometry {
  const k = new Kit();
  for (let i = 0; i < 5; i++) {
    const g = bevelBox(r * 0.62, r * 0.74, 0.14, 0.05), p = g.getAttribute('position');
    for (let j = 0; j < p.count; j++) { const v = p.getY(j) / (r * 0.74) + 0.5; p.setXYZ(j, p.getX(j) * (0.42 + 0.58 * v) + 0.12 * r * v * v, p.getY(j), p.getZ(j)); }   // broad, swept tips
    k.put(g.rotateY(0.5).translate(0, r * 0.57, 0).rotateZ((i / 5) * Math.PI * 2), C.orange, 0, 0, 0, 'plain');
  }
  k.cyl(r * 0.27, 0.8, C.steel, 0, 0, 0, 'z', 'plain', 22).cyl(r * 0.2, 0.96, C.light, 0, 0, 0, 'z', 'plain', 20).bolts(r * 0.235, 8, 0, 0, 0.41);
  return k.put(turned([[r * 0.13, 0], [r * 0.13, 0.03], [r * 0.09, 0.1], [0, 0.13]], 16), C.cyan, 0, 0, 0.48, 'plain', Math.PI / 2, 0, 0, 1.6).done(0);
}
/** Stand of the side fan: from the bracket (y = 0 is the road) up to the ring. */
export function fanStandGeo(r: number, hub: number): THREE.BufferGeometry {
  const k = new Kit(), top = hub - r * 0.7;
  k.box(r * 2.4, 0.34, 2.5, C.steel, 0, -0.5, 0, 'steel', 0.1).box(r * 2.2, 0.26, 2.2, C.dark, 0, -0.22, 0, 'plain', 0.08);
  for (const s of [-1, 1]) {
    k.box(1.3, 0.44, 2.4, C.white, s * r * 0.86, 0.02, 0, 'hazard', 0.06).strut([s * r * 0.95, 0.2, 0], [s * r * 0.66, top + 0.5, 0], 0.86, 1.5, C.steel)
      .lit(0.24, 0.6, 1.56, s * r * 0.82, top * 0.55 + 0.2, 0);
    for (const z of [-1, 1]) k.cyl(0.09, 0.12, C.light, s * (r * 0.86 + 0.45), 0.26, z * 0.95, 'y', 'plain', 6);
  }
  return k.done();
}

/** Trampoline frame, flush with the road: padded rim and springs. `bouncerMatGeo` is the part that gives. */
export function bouncerFrameGeo(W: number, len: number): THREE.BufferGeometry {
  const k = new Kit(), n = Math.round(W / 0.6);
  for (const s of [-1, 1]) {
    k.box(W, 0.08, 0.46, C.yellow, 0, 0.03, s * (len / 2 - 0.23), 'plain', 0.03).box(W * 0.98, 0.085, 0.26, C.white, 0, 0.032, s * (len / 2 - 0.23), 'hazard', 0.02)
      .box(0.44, 0.28, len + 0.1, C.purple, s * (W / 2 + 0.14), 0.02, 0, 'plain', 0.09);
    for (const z of [-1, 1]) k.box(0.62, 0.36, 0.62, C.steel, s * (W / 2 + 0.14), 0.03, z * (len / 2 - 0.2), 'steel', 0.1);
    for (let i = 0; i < n; i++) k.box(0.1, 0.035, 0.42, C.light, W * ((i + 0.5) / n - 0.5), 0.03, s * (len / 2 - 0.6), 'plain', 0.012);
  }
  return k.box(W - 0.1, 0.02, len - 0.7, C.ink, 0, 0.008, 0, 'plain', 0.005).done(0);
}
export function bouncerMatGeo(W: number, len: number): THREE.BufferGeometry {
  const k = new Kit(), d = len - 1.4, n = Math.max(3, Math.round(W / 1.5)), cols = Math.max(3, Math.round(W / 2.2));
  k.box(W - 0.5, 0.04, d, C.blue, 0, 0.045, 0, 'plain', 0.015);
  for (let i = 0; i < cols; i++) k.put(new THREE.PlaneGeometry((W - 0.6) / cols, d - 0.1), C.blue, (W - 0.6) * ((i + 0.5) / cols - 0.5), 0.069, 0, 'cells', -Math.PI / 2);
  for (let i = 0; i < n; i++) {
    const x = (W - 0.7) * ((i + 0.5) / n - 0.5), a = 0.5;
    for (const q of [-0.38, 0.38]) {                                       // arrows pointing along the road
      const sh = new THREE.Shape([[-a, -0.32], [0, 0.18], [a, -0.32], [a, -0.02], [0, 0.48], [-a, -0.02]].map(([px, py]) => new THREE.Vector2(px, py)));
      k.put(new THREE.ShapeGeometry(sh), C.yellow, x, 0.076, q, 'plain', -Math.PI / 2, 0, Math.PI, 1.15);
    }
  }
  return k.done(0);
}

/** Ring bearing a rocker deck turns in: a tall coloured hoop standing across the road, with a motor at its foot. */
export function bearingGeo(W: number, a: number, b: number): THREE.BufferGeometry {
  const k = new Kit(), r = W / 2 + OUT + 0.3, n = 20;
  k.put(turned([[r - 0.3, -0.34], [r + 0.3, -0.34], [r + 0.38, -0.26], [r + 0.38, 0.26], [r + 0.3, 0.34], [r - 0.3, 0.34], [r - 0.38, 0.26], [r - 0.38, -0.26], [r - 0.3, -0.34]], 48), C.steel, 0, 0, 0, 'plain', Math.PI / 2);
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * Math.PI * 2, L = (2 * Math.PI * r) / n;
    k.box(0.6, L - 0.3, 0.9, i % 2 ? a : b, Math.cos(t) * (r + 0.14), Math.sin(t) * (r + 0.14), 0, 'plain', 0.1, t);
    if (i % 2) for (const s of [-1, 1]) k.cyl(0.1, 0.1, C.light, Math.cos(t) * r, Math.sin(t) * r, s * 0.37, 'z', 'plain', 8);
  }
  for (const s of [-1, 1]) k.cyl(0.62, 1.1, C.purple, s * r * 0.5, -r * 0.9, 0, 'z', 'plain', 16).cyl(0.3, 1.24, C.light, s * r * 0.5, -r * 0.9, 0, 'z', 'plain', 12);
  return k.done(0);
}

/** Tilting deck: a big panel of cells in a steel frame with yellow corners. Riding surface at y = 0, rims where the edge blocks would be. */
export function tilterDeckGeo(W: number, len: number, color: number): THREE.BufferGeometry {
  const k = new Kit(), h = len / 2, e = W / 2 + 1.3, nx = Math.round(W / 2.25), nz = Math.round(len / 2.25);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
    k.put(new THREE.PlaneGeometry(W / nx, (len - 1.2) / nz), color, W * ((i + 0.5) / nx - 0.5), 0, (len - 1.2) * ((j + 0.5) / nz - 0.5), 'cells', -Math.PI / 2);
  k.box(2 * e - 0.3, 0.5, len - 0.2, C.dark, 0, -0.42, 0, 'plain', 0.12);
  for (const s of [-1, 1]) {
    k.box(W + 0.2, 0.5, 0.6, C.white, 0, -0.25, s * (h - 0.3), 'hazard', 0.02);                       // the brink, flush with the panel
    // raised rim: a slope of steel up to a coloured rail
    const m = 5;
    for (let i = 0; i < m; i++) { const z = len * ((i + 0.5) / m - 0.5); k.box(1.24, 0.16, len / m - 0.08, C.light, s * (W / 2 + 0.6), 0.09, z, 'steel', 0.04, s * 0.27).box(0.46, 0.66, len / m - 0.12, i % 2 ? C.yellow : C.purple, s * (e + 0.12), 0.2, z, 'plain', 0.12); }
    for (const z of [-1, 1]) k.box(1.5, 0.74, 0.7, C.yellow, s * (W / 2 + 0.72), 0.02, z * (h - 0.36), 'plain', 0.14);
  }
  for (const z of [-0.3, 0.3]) k.box(1.6, 0.7, 2.2, C.steel, 0, -0.9, z * len, 'steel', 0.14);
  return k.done(0);
}
/** Legs of a tilting deck: two robot legs with rams, and beams with the warning lamps beside the deck. */
export function tilterBaseGeo(W: number, len: number): THREE.BufferGeometry {
  const k = new Kit();
  for (const z of [-len * 0.3, len * 0.3]) {
    k.cyl(0.66, 1.9, C.purple, 0, -1.45, z, 'z', 'plain', 18).cyl(0.36, 2.1, C.yellow, 0, -1.45, z, 'z', 'plain', 14)
      .box(1.1, 2.4, 1.2, C.steel, 0, -2.8, z, 'steel', 0.16).box(2.6, 0.5, 2, C.white, 0, -4.2, z, 'hazard', 0.08).box(3, 0.36, 2.3, C.dark, 0, -4.6, z, 'plain', 0.1);
    for (const s of [-1, 1]) k.pipe([s * 1.1, -4, z], [s * W * 0.3, -1.05, z], 0.13, C.light, 12).pipe([s * 1.1, -4, z], [s * W * 0.2, -2.6, z], 0.22, C.orange, 12);
  }
  for (const s of [-1, 1]) {
    k.box(0.56, 0.4, len * 0.86, C.dark, s * (W / 2 + OUT), -0.24, 0, 'plain', 0.1);
    for (const z of [-len * 0.3, len * 0.3]) k.box(W / 2 + OUT, 0.36, 0.6, C.steel, (s * (W / 2 + OUT)) / 2, -3.4, z, 'steel', 0.08).box(0.46, 3.4, 0.6, C.steel, s * (W / 2 + OUT), -1.9, z, 'steel', 0.08).box(0.7, 0.6, 0.8, C.purple, s * (W / 2 + OUT), -3.3, z, 'plain', 0.12);
  }
  return k.box(0.8, 0.7, len * 0.8, C.steel, 0, -1.5, 0, 'steel', 0.12).done(0.15);
}

/** Loose piece of road (`tile`): a framed slab on a scissor lift. `W` × `len` m, riding surface at y = 0.02. */
export function tileGeo(W: number, len: number, color: number): THREE.BufferGeometry {
  const k = new Kit(), w = W - 0.24, d = len - 0.24, r = 0.36, nx = Math.max(1, Math.round((w - 2 * r) / 2.2)), nz = Math.max(1, Math.round((d - 2 * r) / 2.2));
  k.box(w, 0.5, d, C.steel, 0, -0.27, 0, 'steel', 0.07);
  for (const s of [-1, 1]) k.box(w, 0.2, r, color, 0, -0.07, s * (d / 2 - r / 2), 'plain', 0.04).box(r, 0.2, d - 2 * r, color, s * (w / 2 - r / 2), -0.07, 0, 'plain', 0.04);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
    k.put(new THREE.PlaneGeometry((w - 2 * r) / nx, (d - 2 * r) / nz), 0x7d8796, (w - 2 * r) * ((i + 0.5) / nx - 0.5), 0.004, (d - 2 * r) * ((j + 0.5) / nz - 0.5), 'cells', -Math.PI / 2);
  for (const s of [-1, 1]) {
    k.box(w * 0.7, 0.24, 0.06, C.white, 0, -0.32, s * (d / 2), 'hazard', 0.01);
    for (const q of [-1, 1]) k.strut([s * w * 0.3, -2.3, q * d * 0.3], [s * w * 0.3, -0.5, -q * d * 0.3], 0.2, 0.24, C.dark);
  }
  return k.box(w * 0.76, 0.3, d * 0.7, C.steel, 0, -2.4, 0, 'steel', 0.08).done(0);
}
/** Frame a row of tiles drops through: beams with light strips around every hole. */
export function tileFrameGeo(W: number, len: number, cols: number): THREE.BufferGeometry {
  const k = new Kit();
  for (const s of [-1, 1]) k.box(W + 1, 0.3, 0.2, C.steel, 0, -0.9, (s * len) / 2, 'steel', 0.04).lit(W - 0.4, 0.07, 0.24, 0, -0.74, (s * len) / 2);
  for (let i = 0; i <= cols; i++) { const x = W * (i / cols - 0.5); k.box(0.2, 0.3, len, C.steel, x, -0.9, 0, 'steel', 0.04).lit(0.24, 0.07, len - 0.4, x, -0.74, 0); }
  return k.done(0);
}
