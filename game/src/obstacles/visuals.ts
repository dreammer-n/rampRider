import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBST } from './kinds';
import { ACCENT_HEX, ACCENT_HI } from '../ui/theme';

/**
 * Obstacle geometry and the one material they share (all code-made, low-poly). The material's texture is a small atlas:
 * four bands – hazard stripes (yellow/black), red/white stripes, wood planks, plain (lightly grained); parts pick a region through
 * their UVs and get their colour from vertex colours, so every obstacle draw uses the same material.
 */
export type Region = 'hazard' | 'redwhite' | 'wood' | 'plain';
const REGION_V: Record<Region, number> = { hazard: 3 / 4, redwhite: 2 / 4, wood: 1 / 4, plain: 0 };
const BAND = 1 / 4;

function atlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d')!;
  // hazard stripes (top, 256×128)
  g.fillStyle = '#f2b705'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#1b1b1b';
  for (let x = -128; x < 256 + 128; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 32, 0); g.lineTo(x - 96, 128); g.lineTo(x - 128, 128); g.fill(); }
  // red / white stripes (second band): the rotating bars
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 128, 256, 128);
  g.fillStyle = '#d8262f';
  for (let x = -128; x < 256 + 128; x += 64) { g.beginPath(); g.moveTo(x, 128); g.lineTo(x + 32, 128); g.lineTo(x - 96, 256); g.lineTo(x - 128, 256); g.fill(); }
  g.save(); g.translate(0, 128);
  // wood planks (third band)
  for (let y = 0; y < 4; y++) {
    const v = 150 + ((y * 37) % 30);
    g.fillStyle = `rgb(${v + 40},${v + 5},${v - 45})`; g.fillRect(0, 128 + y * 32, 256, 32);
    g.fillStyle = 'rgba(60,35,15,0.55)'; g.fillRect(0, 128 + y * 32, 256, 2);
    for (let k = 0; k < 14; k++) { g.fillStyle = 'rgba(90,55,25,0.18)'; g.fillRect((k * 53 + y * 31) % 256, 132 + y * 32, 30 + (k % 3) * 20, 1); }
  }
  g.restore();
  // plain (bottom) with a light grain
  g.fillStyle = '#ffffff'; g.fillRect(0, 384, 256, 128);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + ((i * 7) % 5) * 0.01})`; g.fillRect((i * 97) % 256, 384 + ((i * 61) % 128), 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

let shared: THREE.MeshStandardMaterial | null = null;
export function obstacleMaterial(): THREE.MeshStandardMaterial {
  if (!shared) {
    shared = new THREE.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: 0.6, metalness: 0.15 });
    shared.name = 'obstacles';
  }
  return shared;
}

/** Remaps a geometry's UVs into an atlas region (u repeats `ru` times, v fills the third) and paints it one colour. */
export function paint(geo: THREE.BufferGeometry, color: number, region: Region = 'plain', ru = 1): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const v0 = REGION_V[region];
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, v0 + 0.02 + uv.getY(i) * (BAND - 0.04));
  const col = new THREE.Color(color).convertSRGBToLinear();
  const n = g.getAttribute('position').count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('normal'); return p; }), false)!;
  g.computeVertexNormals();
  return g;
};
const mergeAt = (y: number, parts: THREE.BufferGeometry[]) => merge(parts).translate(0, y, 0);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Hammer arm + head; origin at the pivot, hanging along −Y, head axis along +Z. */
export function hammerSwingGeo(): THREE.BufferGeometry {
  const H = OBST.hammer;
  const arm = paint(new THREE.CylinderGeometry(0.11, 0.11, H.arm, 8).translate(0, -H.arm / 2, 0), 0x9aa1a8);
  const head = paint(new THREE.CylinderGeometry(H.headR, H.headR, H.headHalf * 2, 16, 1).rotateX(Math.PI / 2).translate(0, -H.arm, 0), 0xffffff, 'hazard', 3);
  const capA = paint(new THREE.CylinderGeometry(H.headR * 1.04, H.headR * 1.04, 0.2, 16).rotateX(Math.PI / 2).translate(0, -H.arm, H.headHalf), 0xc0392b);
  const capB = paint(new THREE.CylinderGeometry(H.headR * 1.04, H.headR * 1.04, 0.2, 16).rotateX(Math.PI / 2).translate(0, -H.arm, -H.headHalf), 0xc0392b);
  const hub = paint(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 10).rotateX(Math.PI / 2), 0x30343a);
  return merge([arm, head, capA, capB, hub]);
}

/** Gantry for a hammer over a road of width W: two posts and a beam (static), origin at road centre. */
export function gantryGeo(W: number): THREE.BufferGeometry {
  const H = OBST.hammer, x = W / 2 + 0.55, top = H.pivotY + 0.45;
  const parts: THREE.BufferGeometry[] = [paint(box(2 * x + 0.45, 0.55, 0.6).translate(0, top, 0), 0x2f343b)];
  for (const sx of [-1, 1]) {
    parts.push(
      paint(box(0.42, top - 1.2, 0.42).translate(sx * x, 1.2 + (top - 1.2) / 2, 0), 0x2f343b),          // steel post
      paint(box(0.5, 1.2, 0.5).translate(sx * x, 0.6, 0), 0xffffff, 'hazard', 1),                      // striped foot
      paint(box(1.0, 0.14, 1.5).translate(sx * x, 0.07, 0), 0x55595e),                                 // base plate
      // diagonal braces post → beam
      paint(box(0.14, 2.6, 0.14).rotateZ(sx * 0.62).translate(sx * (x - 0.75), top - 1.05, 0), 0x2f343b),
    );
  }
  parts.push(paint(box(2 * x + 0.47, 0.14, 0.62).translate(0, top - 0.3, 0), 0xffffff, 'hazard', 8)); // striped beam edge
  return merge(parts);
}

/** Spinner bar (origin on the ground under the hub, bar along Z at barY), total length 2L. */
export function spinnerBarGeo(L: number): THREE.BufferGeometry {
  const S = OBST.spinner;
  return mergeAt(S.barY, [
    paint(new THREE.CylinderGeometry(S.barR, S.barR, 2 * L, 10).rotateX(Math.PI / 2), 0xffffff, 'redwhite', 6),
    paint(new THREE.SphereGeometry(S.barR * 1.8, 10, 6).translate(0, 0, L), 0xc0392b),
    paint(new THREE.SphereGeometry(S.barR * 1.8, 10, 6).translate(0, 0, -L), 0xc0392b),
    paint(new THREE.CylinderGeometry(0.36, 0.36, 0.3, 12), 0x30343a),
  ]);
}

export function spinnerPostGeo(): THREE.BufferGeometry {
  const S = OBST.spinner;
  return merge([
    paint(new THREE.CylinderGeometry(S.postR, S.postR * 1.1, S.barY, 12).translate(0, S.barY / 2, 0), 0x2f343b),
    paint(new THREE.CylinderGeometry(0.62, 0.72, 0.32, 16).translate(0, 0.16, 0), 0xffffff, 'hazard', 4),   // striped drum
    paint(new THREE.CylinderGeometry(0.85, 0.9, 0.08, 16).translate(0, 0.04, 0), 0x55595e),
    paint(new THREE.CylinderGeometry(0.2, 0.32, 0.36, 12).translate(0, S.barY + 0.3, 0), 0x2f343b),        // motor cap
  ]);
}

/** Pusher plate (origin at its centre; thickness along X). */
export function pusherPlateGeo(): THREE.BufferGeometry {
  const P = OBST.pusher;
  return merge([
    paint(box(P.plate - 0.16, P.height, P.depth).translate(0, P.height / 2, 0), 0xffffff, 'hazard', 2),
    paint(box(0.08, P.height - 0.2, P.depth - 0.3).translate(P.plate / 2 - 0.04, P.height / 2, 0), 0x1d1d1d),   // rubber bumpers
    paint(box(0.08, P.height - 0.2, P.depth - 0.3).translate(-P.plate / 2 + 0.04, P.height / 2, 0), 0x1d1d1d),
    paint(box(P.plate + 0.06, 0.16, P.depth + 0.06).translate(0, P.height, 0), 0x30343a),
  ]);
}

/** Piston: unit length along +X from the origin (scaled per frame). */
export function pistonGeo(): THREE.BufferGeometry {
  return paint(new THREE.CylinderGeometry(0.11, 0.11, 1, 8).rotateZ(Math.PI / 2).translate(0.5, 0, 0), 0xd5d9de);
}

/** Pusher housing on the road edge (origin at the edge line, extends outward along +X). */
export function pusherHousingGeo(): THREE.BufferGeometry {
  const P = OBST.pusher, d = P.depth + 0.6;
  return merge([
    paint(box(P.housing, P.height + 0.25, d).translate(P.housing / 2, (P.height + 0.25) / 2, 0), 0x2f343b),
    paint(box(0.06, 0.3, d).translate(0.03, 0.15, 0), 0xffffff, 'hazard', 2),
    paint(box(0.06, 0.3, d).translate(0.03, P.height + 0.1, 0), 0xffffff, 'hazard', 2),
    paint(box(P.housing + 0.1, 0.1, d + 0.1).translate(P.housing / 2, P.height + 0.3, 0), 0x55595e),
  ]);
}

/**
 * Spiked roller (axis along Z): a dark drum with rounded ends and rows of steel spikes whose tips sit on the collider
 * radius (OBST.roller.r), hazard bands at the ends. Reads as round and dangerous from any side.
 */
export function rollerGeo(): THREE.BufferGeometry {
  const R = OBST.roller, drum = R.r * 0.68, spike = R.r - drum + 0.04, half = R.half - 0.18;
  const parts: THREE.BufferGeometry[] = [
    paint(new THREE.CylinderGeometry(drum, drum, half * 2, 18, 1, true).rotateX(Math.PI / 2), 0x2b2f36),
    paint(new THREE.SphereGeometry(drum, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1, 0.45).rotateX(Math.PI / 2).translate(0, 0, half), 0x2b2f36),
    paint(new THREE.SphereGeometry(drum, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1, 0.45).rotateX(-Math.PI / 2).translate(0, 0, -half), 0x2b2f36),
    paint(new THREE.CylinderGeometry(drum * 1.02, drum * 1.02, 0.28, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, half - 0.16), 0xffffff, 'hazard', 4),
    paint(new THREE.CylinderGeometry(drum * 1.02, drum * 1.02, 0.28, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, -half + 0.16), 0xffffff, 'hazard', 4),
  ];
  const rows = 4, around = 9;
  for (let r = 0; r < rows; r++) {
    const z = -half + 0.5 + (r * (2 * half - 1)) / (rows - 1);
    for (let k = 0; k < around; k++) {
      const a = ((k + (r % 2) * 0.5) / around) * Math.PI * 2;
      const c = new THREE.ConeGeometry(0.13, spike, 6).translate(0, drum + spike / 2 - 0.02, 0).rotateZ(a).translate(0, 0, z);
      parts.push(paint(c, 0xd5d9de));
    }
  }
  return merge(parts);
}

/** Crusher wall (origin at its centre, thickness along X, the striped face toward the road centre = −X before turning). */
export function crusherPlateGeo(): THREE.BufferGeometry {
  const C = OBST.crusher;
  return merge([
    paint(box(C.plate, C.height - 0.2, C.depth).translate(0, C.height / 2, 0), 0xffffff, 'hazard', 3),
    // steel edge frames front and back (the long faces stay striped: that's what the rider sees closing in)
    paint(box(C.plate + 0.04, C.height, 0.12).translate(0, C.height / 2, C.depth / 2), 0x30343a),
    paint(box(C.plate + 0.04, C.height, 0.12).translate(0, C.height / 2, -C.depth / 2), 0x30343a),
    paint(box(C.plate + 0.08, 0.18, C.depth + 0.08).translate(0, C.height, 0), 0x30343a),
    paint(box(C.plate + 0.08, 0.12, C.depth + 0.08).translate(0, 0.06, 0), 0x30343a),
  ]);
}

/** Crusher housing on the road edge (origin at the edge line, extends outward along +X): a striped steel block. */
export function crusherHousingGeo(): THREE.BufferGeometry {
  const C = OBST.crusher, d = C.depth + 0.8, h = C.height + 0.3;
  return merge([
    paint(box(C.housing, h, d).translate(C.housing / 2, h / 2, 0), 0x2f343b),
    paint(box(C.housing + 0.02, 0.42, d + 0.02).translate(C.housing / 2, h - 0.5, 0), 0xffffff, 'hazard', 3),
    paint(box(0.06, 0.32, d).translate(0.03, 0.16, 0), 0xffffff, 'hazard', 2),
    paint(box(0.06, 0.32, d).translate(0.03, h - 0.2, 0), 0xffffff, 'hazard', 2),
    paint(box(C.housing + 0.12, 0.12, d + 0.12).translate(C.housing / 2, h + 0.06, 0), 0x55595e),
  ]);
}

/** Jersey barrier (lateral along X), origin on the ground. */
export function barrierGeo(): THREE.BufferGeometry {
  const [hx, hy, hz] = OBST.barrier.half;
  const shape = new THREE.Shape();
  shape.moveTo(-hz, 0); shape.lineTo(hz, 0); shape.lineTo(hz * 0.75, hy * 0.35); shape.lineTo(hz * 0.35, hy * 2);
  shape.lineTo(-hz * 0.35, hy * 2); shape.lineTo(-hz * 0.75, hy * 0.35); shape.closePath();
  const body = new THREE.ExtrudeGeometry(shape, { depth: hx * 2, bevelEnabled: false }).translate(0, 0, -hx).rotateY(Math.PI / 2);
  const g = paint(body, 0xc9c7c1);
  // red / white reflector band
  // red / white reflector blocks along the top
  const parts = [g];
  for (let k = 0; k < 6; k++) parts.push(paint(box(hx / 3 - 0.02, 0.26, hz * 0.78).translate(-hx + (k + 0.5) * (hx / 3), hy * 1.5, 0), k % 2 ? 0xffffff : 0xd0312d));
  return merge(parts);
}

export function coneGeo(): THREE.BufferGeometry {
  const C = OBST.cone;
  return merge([
    paint(new THREE.CylinderGeometry(0.03, C.r, C.h * 0.45, 12, 1, true).translate(0, C.h * 0.78, 0), ACCENT_HEX),
    paint(new THREE.CylinderGeometry(C.r * 0.62, C.r * 0.8, C.h * 0.2, 12, 1, true).translate(0, C.h * 0.45, 0), 0xf4f4f4),
    paint(new THREE.CylinderGeometry(C.r * 0.8, C.r, C.h * 0.3, 12, 1, true).translate(0, C.h * 0.2, 0), ACCENT_HEX),
    paint(box(C.r * 2.6, 0.05, C.r * 2.6).translate(0, 0.025, 0), 0x232323),
  ]);
}

export function barrelGeo(): THREE.BufferGeometry {
  const B = OBST.barrel, parts: THREE.BufferGeometry[] = [];
  parts.push(paint(new THREE.CylinderGeometry(B.r, B.r, B.h, 14), 0x1f5fa8).translate(0, B.h / 2, 0));
  for (const y of [0.18, 0.5, 0.82]) parts.push(paint(new THREE.CylinderGeometry(B.r * 1.03, B.r * 1.03, 0.05, 14, 1, true).translate(0, B.h * y, 0), y === 0.5 ? 0xf4f4f4 : 0x163f6e));
  return merge(parts);
}

export function crateGeo(): THREE.BufferGeometry {
  const s = OBST.crate.half * 2;
  return merge([
    paint(box(s, s, s).translate(0, s / 2, 0), 0xffffff, 'wood', 1),
    paint(box(s * 1.02, 0.08, s * 1.02).translate(0, s - 0.04, 0), 0x7a4e24),
    paint(box(s * 1.02, 0.08, s * 1.02).translate(0, 0.04, 0), 0x7a4e24),
  ]);
}

/** Warning lamp (instanced; unlit, its HDR colour per instance: blink, crusher red / green). */
export function lampGeo(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.15, 10, 6);
}
let lampMat: THREE.MeshBasicMaterial | null = null;
export function lampMaterial(): THREE.MeshBasicMaterial {
  if (!lampMat) { lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }); lampMat.name = 'obstacle_lamp'; }
  return lampMat;
}
/** Lamp colours (linear HDR, tone mapped: they read as light). */
export const LAMP = {
  on: new THREE.Color(ACCENT_HI).convertSRGBToLinear().multiplyScalar(2.6),
  off: new THREE.Color(ACCENT_HEX).convertSRGBToLinear().multiplyScalar(0.25),
  red: new THREE.Color(3.2, 0.25, 0.15),
  green: new THREE.Color(0.3, 2.4, 0.9),
};
