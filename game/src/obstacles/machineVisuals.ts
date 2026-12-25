import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, OUT } from './machineKinds';

/**
 * Geometry kit and models of the machines (code-made; one shared material, one 512² atlas drawn on a canvas):
 * bevelled steel frames, purple joints, coloured scale panels, striped feet. Local axes: x = left (the anchor basis of
 * Machines.ts), y up, z along the road. Models that point sideways are built pointing to +x and turned by the runtime.
 */
type Region = 'plain' | 'hazard' | 'scales' | 'chevron';
const REGION: Record<Region, [number, number]> = { plain: [0, 0], hazard: [0.5, 0], scales: [0, 0.5], chevron: [0.5, 0.5] };
export const C = {
  steel: 0x4a5462, dark: 0x262c36, light: 0x9fabb9, purple: 0x7a45d6, yellow: 0xf7b51c, orange: 0xf6821f, blue: 0x2b9df2, green: 0x68cf30, red: 0xe8412f, white: 0xffffff,
};

function atlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!, H = 256;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 512);
  // (canvas y runs down, v runs up: plain = bottom left, hazard = bottom right, scales = top left, chevron = top right)
  // hazard stripes
  g.save(); g.beginPath(); g.rect(H, H, H, H); g.clip();
  g.fillStyle = '#f7b51c'; g.fillRect(H, H, H, H); g.fillStyle = '#1b1e24';
  for (let x = -H; x < 2 * H; x += 85.33) { g.beginPath(); g.moveTo(H + x, H * 2); g.lineTo(H + x + 42.6, H * 2); g.lineTo(H + x + 42.6 + H, H); g.lineTo(H + x + H, H); g.fill(); }
  g.restore();
  // scales: rounded cells with a lit top edge and dark seams (grey: tinted by the part's colour)
  g.save(); g.beginPath(); g.rect(0, 0, H, H); g.clip();
  g.fillStyle = '#8d8d8d'; g.fillRect(0, 0, H, H);
  const r = 23, dx = r * 1.5, dy = r * Math.sqrt(3);
  const hex = (x: number, y: number, q: number) => { g.beginPath(); for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); };
  for (let i = -1; i < 9; i++) for (let j = -1; j < 8; j++) {
    const x = i * dx + 6, y = j * dy + (i % 2 ? dy / 2 : 0), k = ((i * 7 + j * 13) % 5 + 5) % 5;
    hex(x, y + 1.5, r - 2.6); g.fillStyle = '#b9b9b9'; g.fill();
    hex(x, y, r - 4.2); g.fillStyle = `rgb(${226 + k * 6},${226 + k * 6},${226 + k * 6})`; g.fill();
    hex(x, y - 3, r - 11); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fill();
  }
  g.restore();
  // chevrons (dark on white), pointing to +u
  g.fillStyle = '#23272f';
  for (const x of [36, 112]) { g.beginPath(); g.moveTo(H + x, 34); g.lineTo(H + x + 44, 34); g.lineTo(H + x + 108, 128); g.lineTo(H + x + 44, 222); g.lineTo(H + x, 222); g.lineTo(H + x + 64, 128); g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
let mat: THREE.MeshStandardMaterial | null = null;
export function machineMaterial(): THREE.MeshStandardMaterial {
  if (!mat) { mat = new THREE.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: 0.48, metalness: 0.12 }); mat.name = 'machines'; }
  return mat;
}
let glow: THREE.MeshBasicMaterial | null = null;
export function glowMaterial(): THREE.MeshBasicMaterial { if (!glow) { glow = new THREE.MeshBasicMaterial({ color: 0xffffff }); glow.name = 'machine_glow'; } return glow; }
let air: THREE.MeshBasicMaterial | null = null;
export function airMaterial(): THREE.MeshBasicMaterial { if (!air) { air = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }); air.name = 'machine_air'; } return air; }

/** Paints a geometry one colour and maps its uv (0..1) into a region of the atlas. */
export function paint(geo: THREE.BufferGeometry, color: number, region: Region = 'plain'): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo, uv = g.getAttribute('uv') as THREE.BufferAttribute, [u0, v0] = REGION[region];
  const flat = region === 'plain';
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + 0.01 + (flat ? 0.2 : uv.getX(i) * 0.48), v0 + 0.01 + (flat ? 0.2 : uv.getY(i) * 0.48));
  const col = new THREE.Color(color), n = uv.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** Box with bevelled edges (44 triangles, flat faces); uv 0..1 over each side, u along the longer horizontal axis. */
export function bevelBox(w: number, h: number, d: number, b = 0.06): THREE.BufferGeometry {
  const H = [w / 2, h / 2, d / 2], k = Math.min(b, w / 2.2, h / 2.2, d / 2.2);
  const V = (s: number[], face: number): THREE.Vector3 => new THREE.Vector3(...[0, 1, 2].map((a) => s[a] * (H[a] - (a === face ? 0 : k))) as [number, number, number]);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const poly = (p: THREE.Vector3[]) => {
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize(), mid = p.reduce((m, q) => m.add(q), new THREE.Vector3());
    if (n.dot(mid) < 0) { p.reverse(); n.negate(); }
    const ax = Math.abs(n.x) > 0.8 ? 0 : Math.abs(n.y) > 0.8 ? 1 : 2;
    for (let i = 1; i < p.length - 1; i++) for (const q of [p[0], p[i], p[i + 1]]) {
      pos.push(q.x, q.y, q.z); nor.push(n.x, n.y, n.z);
      const c = [q.x / w + 0.5, q.y / h + 0.5, q.z / d + 0.5];
      uv.push(ax === 0 ? c[2] : c[0], ax === 1 ? c[2] : c[1]);
    }
  };
  const S = [-1, 1];
  for (let a = 0; a < 3; a++) {
    const b1 = (a + 1) % 3, c1 = (a + 2) % 3;
    const mk = (sa: number, sb: number, sc: number) => { const s = [0, 0, 0]; s[a] = sa; s[b1] = sb; s[c1] = sc; return s; };
    for (const sa of S) poly([V(mk(sa, -1, -1), a), V(mk(sa, 1, -1), a), V(mk(sa, 1, 1), a), V(mk(sa, -1, 1), a)]);
    // the four edges parallel to axis a
    for (const sb of S) for (const sc of S) poly([V(mk(-1, sb, sc), b1), V(mk(1, sb, sc), b1), V(mk(1, sb, sc), c1), V(mk(-1, sb, sc), c1)]);
  }
  for (const x of S) for (const y of S) for (const z of S) poly([V([x, y, z], 0), V([x, y, z], 1), V([x, y, z], 2)]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1);
/** Collects painted parts of one model. */
class Kit {
  parts: THREE.BufferGeometry[] = [];
  put(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, region: Region = 'plain', rx = 0, ry = 0, rz = 0): this {
    this.parts.push(paint(g, color, region).applyMatrix4(_m.compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one)));
    return this;
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, region: Region = 'plain', b = 0.06, rz = 0, rx = 0): this { return this.put(bevelBox(w, h, d, b), color, x, y, z, region, rx, 0, rz); }
  /** cylinder along an axis */
  cyl(r: number, len: number, color: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', region: Region = 'plain', seg = 18, r2 = r): this {
    return this.put(new THREE.CylinderGeometry(r2, r, len, seg), color, x, y, z, region, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0);
  }
  /** a ring of bolts facing ±z */
  bolts(r: number, n: number, x: number, y: number, z: number, axis: 'x' | 'z' = 'z'): this {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; this.cyl(0.05, 0.08, C.light, axis === 'z' ? x + c : x, y + s, axis === 'z' ? z : z + c, axis, 'plain', 6); }
    return this;
  }
  done(): THREE.BufferGeometry { const g = mergeGeometries(this.parts, false)!; this.parts = []; return g; }
}

/** Steel foot on a bracket beside the road (x = distance of the foot from the road's middle, mirrored by the sign). */
function foot(k: Kit, x: number, d = 1.5): void {
  const s = Math.sign(x);
  k.box(1.5, 0.34, d * 0.72, C.steel, x - s * 0.45, -0.42, 0)                      // bracket under the edge blocks
    .box(1.15, 0.26, d, C.dark, x, 0.05, 0)
    .box(0.98, 0.42, d * 0.78, C.white, x, 0.36, 0, 'hazard')
    .box(0.8, 0.14, d * 0.62, C.light, x, 0.62, 0);
}

/** Portal of two posts and a beam over the road (slider, gate, hammers). */
export function portalGeo(W: number, h: number, kind: 'slider' | 'gate' | 'hammers'): THREE.BufferGeometry {
  const k = new Kit(), x = W / 2 + OUT, two = kind === 'gate';
  for (const s of [-1, 1]) {
    foot(k, s * x, two ? 2.1 : 1.5);
    for (const z of two ? [-0.55, 0.55] : [0]) {
      k.box(0.4, h - 0.5, 0.44, C.steel, s * x, 0.6 + (h - 0.5) / 2, z)
        .box(0.12, h - 1.5, 0.48, C.light, s * (x - 0.12), 0.7 + (h - 0.5) / 2, z, 'plain', 0.03)
        .box(0.56, 0.7, 0.6, C.purple, s * x, h * 0.42, z, 'plain', 0.1);
    }
    k.box(0.74, 0.74, two ? 1.8 : 0.8, C.purple, s * x, h + 0.1, 0, 'plain', 0.14).bolts(0.2, 4, s * x, h + 0.1, two ? 0.92 : 0.42);
    if (kind === 'hammers') k.box(0.2, 2.6, 0.24, C.steel, s * (x - 0.95), h - 0.85, 0, 'plain', 0.05, s * 0.75);
  }
  if (kind === 'slider') {
    for (const y of [h + 0.25, h - 0.15]) k.cyl(0.085, 2 * x, C.light, 0, y, 0, 'x', 'plain', 10);
    k.box(W + 1.2, 0.05, 0.52, C.dark, 0, 0.02, 0, 'plain', 0.02);                 // floor rail, flush with the road
  } else if (kind === 'gate') {
    for (const z of [-0.55, 0.55]) k.box(2 * x, 0.42, 0.3, C.steel, 0, h + 0.1, z);
    k.box(W * 0.8, 0.44, 1.5, C.yellow, 0, h + 0.12, 0, 'plain', 0.1).box(W * 0.76, 0.24, 1.54, C.white, 0, h + 0.12, 0, 'hazard', 0.03)
      .box(W * 0.78, 0.66, 0.96, C.dark, 0, h + 0.7, 0, 'plain', 0.1)
      .box(W + 1.2, 0.05, 0.6, C.dark, 0, 0.02, 0, 'plain', 0.02);
  } else {
    k.box(2 * x - 0.5, 0.62, 0.62, C.steel, 0, h + 0.1, 0, 'plain', 0.12).box(W * 0.42, 0.66, 0.66, C.white, 0, h + 0.1, 0, 'hazard', 0.05);
  }
  return k.done();
}

/** Sliding panel, `w` m wide, centred on its own middle, hanging from the rail at y = `rail`. Chevrons on both faces. */
export function sliderPanelGeo(w: number, rail: number, color: number): THREE.BufferGeometry {
  const k = new Kit(), h = M.slider.h, y = h / 2 + 0.12, t = M.slider.t;
  k.box(w - 0.24, h - 0.24, t * 0.6, color, 0, y, 0, 'scales', 0.04);
  for (const s of [-1, 1]) {
    k.box(0.24, h, t, C.steel, s * (w / 2 - 0.12), y, 0).box(w, 0.24, t, C.steel, 0, y + s * (h / 2 - 0.12), 0)
      .box(0.34, 0.34, t + 0.08, C.light, s * (w / 2 - 0.15), y + h / 2 - 0.15, 0).box(0.34, 0.34, t + 0.08, C.light, s * (w / 2 - 0.15), y - h / 2 + 0.15, 0)
      .box(0.24, rail - h + 0.3, 0.2, C.dark, s * w * 0.3, (rail + h) / 2 + 0.05, 0).box(0.5, 0.42, 0.4, C.purple, s * w * 0.3, rail + 0.05, 0, 'plain', 0.08);
  }
  // hazard skirt low on the panel: this is what a wheel would hit
  k.box(w - 0.5, 0.36, t + 0.03, C.white, 0, 0.48, 0, 'hazard', 0.03);
  return k.done();
}
/** Arrow plate of a slider: a separate part, turned so that it always points at the open half. */
export const sliderSignGeo = (): THREE.BufferGeometry => new Kit().box(1.75, 1.2, M.slider.t + 0.06, C.white, 0, 0, 0, 'chevron', 0.05).done();

/** Leaf of a gate door: its inner edge at x = 0, reaching outward to +x by `w`. The inner leaf has the bumper that meets the other door. */
export function doorGeo(w: number, inner: boolean): THREE.BufferGeometry {
  const k = new Kit(), h = M.gate.h, t = M.gate.t, color = inner ? C.orange : C.blue;
  k.box(w - 0.3, h * 0.62, t * 0.55, color, w / 2, h * 0.5, 0, 'scales', 0.04);
  for (const y of [0.34, h - 0.16]) k.box(w, 0.4, t, C.yellow, w / 2, y, 0, 'plain', 0.07).box(w * 0.5, 0.26, t + 0.03, C.white, w / 2, y, 0, 'hazard', 0.02);
  k.box(0.3, h + 0.1, t + 0.1, C.steel, 0.15, h / 2 + 0.1, 0).box(0.12, h - 0.3, t + 0.16, C.dark, 0.02, h / 2 + 0.1, 0, 'plain', 0.03)
    .box(0.28, h, t, C.steel, w - 0.14, h / 2 + 0.1, 0);
  if (inner) k.box(0.2, h - 0.1, t + 0.2, C.white, 0.1, h / 2 + 0.1, 0, 'hazard', 0.05);
  for (const z of inner ? [-1, 1] : []) k.put(new THREE.PlaneGeometry(1.1, 1.0), C.white, w * 0.55, h * 0.5, z * (t * 0.275 + 0.02), 'chevron', 0, z > 0 ? 0 : Math.PI, z > 0 ? Math.PI : 0);
  return k.done();
}

/** Hammer: pivot at the origin, hanging along −y. */
export function hammerGeo(color: number): THREE.BufferGeometry {
  const H = M.hammers, k = new Kit(), y = -H.arm, L = H.headHalf * 2;
  k.cyl(0.42, 0.9, C.purple, 0, 0, 0, 'z').cyl(0.2, 1.0, C.light, 0, 0, 0, 'z').bolts(0.3, 6, 0, 0, 0.46)
    .cyl(0.13, H.arm - 0.9, C.light, 0, -H.arm / 2 + 0.05, 0, 'y', 'plain', 12)
    .box(0.4, 0.9, 0.44, C.steel, 0, -0.75, 0).box(0.52, 0.62, 0.62, C.yellow, 0, y + H.headR + 0.22, 0, 'plain', 0.1);
  k.cyl(H.headR * 0.96, L * 0.8, color, 0, y, 0, 'z', 'scales', 24);
  for (const s of [-1, 1]) k.cyl(H.headR, 0.26, s > 0 ? C.purple : C.red, 0, y, s * (H.headHalf - 0.16), 'z', 'plain', 24)
    .cyl(H.headR * 0.86, 0.1, C.dark, 0, y, s * (H.headHalf + 0.0), 'z', 'plain', 24, H.headR * 0.86).bolts(H.headR * 0.55, 8, 0, y, s * (H.headHalf + 0.05));
  return k.done();
}

/** Crossbar tower (static): column, collars and a bracketed base. */
export function towerGeo(): THREE.BufferGeometry {
  const k = new Kit(), X = M.crossbar;
  k.box(2.1, 0.36, 2.1, C.steel, 0, -0.32, 0).cyl(0.95, 0.24, C.dark, 0, -0.02, 0, 'y', 'plain', 24).cyl(0.82, 0.34, C.white, 0, 0.26, 0, 'y', 'hazard', 24)
    .cyl(0.46, 3.9, C.steel, 0, 2.1, 0, 'y', 'plain', 20);
  for (const y of [0.55, 1.62, 2.35, 3.65]) k.cyl(0.58, 0.2, C.light, 0, y, 0, 'y', 'plain', 20);
  return k.cyl(0.52, 0.5, C.dark, 0, 4.1, 0, 'y', 'plain', 20, 0.34).cyl(X.post * 0.5, 0.3, C.purple, 0, 4.45, 0, 'y', 'plain', 20, 0.2).done();
}
/** Crossbar arms: two low ones along ±z (they sweep the road) and two high ones across, over the rider's head. */
export function armsGeo(L: number): THREE.BufferGeometry {
  const k = new Kit(), X = M.crossbar;
  for (const [y, up] of [[X.armY, 0], [X.upperY, 1]] as const) {
    k.cyl(0.64, 0.52, C.steel, 0, y, 0, 'y', 'plain', 20).cyl(0.68, 0.14, C.purple, 0, y, 0, 'y', 'plain', 20);
    for (const s of [-1, 1]) {
      const len = up ? L * 0.55 : L, c = (s > 0) !== !!up ? C.orange : C.green, ax = up ? 'x' : 'z', at = (d: number): [number, number, number] => up ? [s * d, y, 0] : [0, y, s * d];
      k.cyl(0.27, 0.7, C.yellow, ...at(0.8), ax, 'plain', 14).cyl(X.armR, len - 1.1, c, ...at((len + 1.1) / 2), ax, 'plain', 14);
      for (let d = 2.2; d < len - 0.6; d += 1.5) k.cyl(X.armR + 0.035, 0.16, C.dark, ...at(d), ax, 'plain', 14);
      k.cyl(X.armR + 0.08, 0.5, C.dark, ...at(len - 0.22), ax, 'plain', 14);
    }
  }
  return k.done();
}

/** Pillar: base at the origin, M.pillar.h tall. */
export function pillarGeo(color: number): THREE.BufferGeometry {
  const k = new Kit(), a = M.pillar.half, h = M.pillar.h;
  k.box(a * 2 - 0.16, h - 0.5, a * 2 - 0.16, color, 0, h / 2, 0, 'scales', 0.03);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(0.2, h - 0.1, 0.2, C.light, x * (a - 0.1), h / 2, z * (a - 0.1), 'plain', 0.05);
  return k.box(a * 2 + 0.06, 0.3, a * 2 + 0.06, C.steel, 0, h - 0.15, 0, 'plain', 0.09).box(a * 1.3, 0.1, a * 1.3, C.dark, 0, h + 0.03, 0, 'plain', 0.04)
    .box(a * 2 + 0.05, 0.42, a * 2 + 0.05, C.white, 0, 0.36, 0, 'hazard', 0.03).box(a * 2 + 0.02, 0.2, a * 2 + 0.02, C.steel, 0, h * 0.62, 0, 'plain', 0.04).done();
}
/** Flush socket a pillar comes out of. */
export function socketGeo(): THREE.BufferGeometry {
  const k = new Kit(), a = M.pillar.half + 0.24;
  for (const s of [-1, 1]) k.box(a * 2 + 0.2, 0.04, 0.24, C.white, 0, 0.018, s * a, 'hazard', 0.01).box(0.24, 0.04, a * 2 - 0.2, C.white, s * a, 0.018, 0, 'hazard', 0.01);
  return k.box(a * 2 - 0.2, 0.025, a * 2 - 0.2, C.dark, 0, 0.012, 0, 'plain', 0.008).done();
}

/** Drum: axis along z through the origin; the bearings (`cradle`) don't turn. */
export function drumGeo(): THREE.BufferGeometry {
  const k = new Kit(), D = M.drum, n = 3, w = (D.half * 2 - 0.5) / n;
  for (let i = 0; i < n; i++) k.cyl(D.r - 0.03, w - 0.06, i % 2 ? C.orange : C.blue, 0, 0, -D.half + 0.25 + (i + 0.5) * w, 'z', 'scales', 28);
  for (let i = 0; i <= n; i++) k.cyl(D.r - 0.02, 0.08, C.dark, 0, 0, -D.half + 0.25 + i * w, 'z', 'plain', 28);
  for (const s of [-1, 1]) k.cyl(D.r, 0.24, C.orange, 0, 0, s * (D.half - 0.12), 'z', 'plain', 28).cyl(D.r * 0.6, 0.06, C.dark, 0, 0, s * (D.half + 0.02), 'z', 'plain', 20).bolts(D.r * 0.8, 8, 0, 0, s * (D.half + 0.02));
  return k.done();
}
export function cradleGeo(): THREE.BufferGeometry {
  const k = new Kit(), D = M.drum;
  for (const s of [-1, 1]) {
    const z = s * (D.half + 0.26);
    k.box(1.3, 0.24, 0.3, C.yellow, 0, 0.2 - D.r, z, 'plain', 0.07).box(0.34, D.r - 0.1, 0.24, C.steel, 0, -D.r / 2 + 0.05, z).cyl(0.27, 0.34, C.purple, 0, 0, z, 'z');
    for (const x of [-0.45, 0.45]) k.cyl(0.13, 0.2, C.dark, x, 0.13 - D.r, z, 'z', 'plain', 12);
  }
  return k.done();
}
/** Two rails across the road for a drum. */
export function railsGeo(W: number): THREE.BufferGeometry {
  const k = new Kit(), z = M.drum.half + 0.26;
  for (const s of [-1, 1]) {
    k.box(W + 0.4, 0.04, 0.5, C.dark, 0, 0.015, s * z, 'plain', 0.01).box(W + 0.4, 0.05, 0.09, C.light, 0, 0.03, s * z, 'plain', 0.02);
    for (const e of [-1, 1]) k.box(0.3, 0.6, 0.6, C.white, e * (W / 2 + 0.55), 0.42, s * z, 'hazard', 0.06);
  }
  return k.done();
}

/** Ball: six coloured panels, dark seams, steel caps. */
export function ballGeo(): THREE.BufferGeometry {
  const r = M.ball.r, k = new Kit(), cols = [C.orange, C.blue, C.yellow, C.purple, C.green, C.orange, C.blue, C.yellow];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) k.put(new THREE.SphereGeometry(r, 8, 8, (i * Math.PI) / 2, Math.PI / 2, (j * Math.PI) / 2, Math.PI / 2), cols[(i + j * 5) % 8]);
  const ring = () => new THREE.TorusGeometry(r, 0.055, 6, 36);
  k.put(ring(), C.dark).put(ring(), C.dark, 0, 0, 0, 'plain', 0, Math.PI / 2).put(ring(), C.dark, 0, 0, 0, 'plain', Math.PI / 2);
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) k.cyl(0.26, 0.12, C.light, x * r, y * r, z * r, x ? 'x' : y ? 'y' : 'z', 'plain', 12);
  return k.done();
}

/** Painted ring where a ball lands. */
export const bounceMarkGeo = (): THREE.BufferGeometry => {
  const k = new Kit();
  for (const [r0, r1, c] of [[0.62, 0.8, C.yellow], [0, 0.3, C.orange]] as const) k.put(new THREE.RingGeometry(r0, r1, 28), c, 0, 0.025, 0, 'plain', -Math.PI / 2);
  return k.done();
};

/** Fan housing: ring about the z axis (the wind blows along +z), centred at the origin. */
export function fanRingGeo(r: number): THREE.BufferGeometry {
  const k = new Kit(), d = 1.5, pts = [[r, -d / 2], [r + 0.42, -d / 2 - 0.05], [r + 0.5, -d / 2 + 0.2], [r + 0.42, -d / 2 + 0.32], [r + 0.42, d / 2 - 0.32], [r + 0.5, d / 2 - 0.2], [r + 0.42, d / 2 + 0.05], [r, d / 2], [r, -d / 2]];
  k.put(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 36), C.steel, 0, 0, 0, 'plain', Math.PI / 2);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; k.box(0.12, 0.42 * r, d * 0.5, i % 3 ? C.purple : C.orange, Math.cos(a) * (r + 0.44), Math.sin(a) * (r + 0.44), 0, 'scales', 0.03, a); }
  // guard: a cross and two thin hoops on the blowing side
  for (const a of [0.4, 0.4 + Math.PI / 2]) k.box(2 * r, 0.09, 0.09, C.light, 0, 0, d / 2 - 0.05, 'plain', 0.02, a);
  for (const q of [0.45, 0.78]) k.put(new THREE.TorusGeometry(r * q, 0.04, 5, 36), C.light, 0, 0, d / 2 - 0.05);
  return k.bolts(r + 0.2, 12, 0, 0, d / 2 + 0.03).done();
}
export function fanBladesGeo(r: number): THREE.BufferGeometry {
  const k = new Kit();
  for (let i = 0; i < 5; i++) {
    const g = bevelBox(r * 0.42, r * 0.72, 0.09, 0.03).toNonIndexed(), p = g.getAttribute('position');
    for (let j = 0; j < p.count; j++) p.setX(j, p.getX(j) * (0.62 + 0.38 * (p.getY(j) / (r * 0.72) + 0.5)));   // wider toward the tip
    k.put(g.rotateY(0.55).translate(0, r * 0.58, 0).rotateZ((i / 5) * Math.PI * 2), C.orange);
  }
  return k.cyl(r * 0.24, 0.6, C.steel, 0, 0, 0, 'z', 'plain', 20).cyl(r * 0.15, 0.72, C.light, 0, 0, 0, 'z', 'plain', 20).done();
}
/** Stand of the side fan: from the bracket (y = 0 is the road) up to the ring. */
export function fanStandGeo(r: number, hub: number): THREE.BufferGeometry {
  const k = new Kit(), top = hub - r * 0.82;
  k.box(r * 2.1, 0.4, 1.9, C.steel, 0, -0.42, 0).box(r * 1.9, 0.3, 1.6, C.dark, 0, -0.1, 0);
  for (const s of [-1, 1]) k.box(0.95, Math.max(0.7, top + 0.5), 1.1, C.yellow, s * r * 0.72, top / 2, 0, 'plain', 0.12).box(0.7, 0.34, 1.16, C.white, s * r * 0.72, 0.3, 0, 'hazard', 0.03);
  return k.done();
}

/** Trampoline frame, flush with the road: padded rim and springs. `bouncerMatGeo` is the part that gives. */
export function bouncerFrameGeo(W: number, len: number): THREE.BufferGeometry {
  const k = new Kit(), n = Math.round(W / 0.75);
  for (const s of [-1, 1]) {
    k.box(W, 0.07, 0.42, C.yellow, 0, 0.03, s * (len / 2 - 0.21), 'plain', 0.03).box(W * 0.98, 0.075, 0.2, C.white, 0, 0.032, s * (len / 2 - 0.21), 'hazard', 0.02)
      .box(0.34, 0.2, len, C.purple, s * (W / 2 + 0.1), 0.0, 0, 'plain', 0.05);
    for (let i = 0; i < n; i++) k.box(0.09, 0.03, 0.42, C.light, W * ((i + 0.5) / n - 0.5), 0.03, s * (len / 2 - 0.58), 'plain', 0.01);
  }
  return k.box(W - 0.1, 0.02, len - 0.7, C.dark, 0, 0.008, 0, 'plain', 0.005).done();
}
export function bouncerMatGeo(W: number, len: number): THREE.BufferGeometry {
  const k = new Kit(), d = len - 1.4, n = Math.max(3, Math.round(W / 1.5));
  k.box(W - 0.5, 0.04, d, C.blue, 0, 0.045, 0, 'plain', 0.015);
  for (let i = 0; i < n; i++) k.put(new THREE.PlaneGeometry(d * 0.86, (W - 0.7) / n - 0.12), C.yellow, (W - 0.7) * ((i + 0.5) / n - 0.5), 0.07, 0, 'chevron', -Math.PI / 2, 0, -Math.PI / 2);
  return k.done();
}

/** Ring bearing a rocker deck turns in: a tall coloured hoop standing across the road. */
export function bearingGeo(W: number, a: number, b: number): THREE.BufferGeometry {
  const k = new Kit(), r = W / 2 + OUT + 0.3, n = 20;
  k.put(new THREE.TorusGeometry(r, 0.3, 8, 44), C.steel);
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * Math.PI * 2; k.box(0.5, (2 * Math.PI * r) / n - 0.35, 0.78, i % 2 ? a : b, Math.cos(t) * (r + 0.1), Math.sin(t) * (r + 0.1), 0, 'plain', 0.09, t); }
  return k.done();
}
/** Cradle under a tilting deck: a keel with a hub and two rams. */
export function tilterBaseGeo(W: number, len: number): THREE.BufferGeometry {
  const k = new Kit();
  for (const z of [-len * 0.3, len * 0.3]) {
    k.cyl(0.55, 1.6, C.purple, 0, -1.35, z, 'z').box(1.3, 2.2, 0.9, C.steel, 0, -2.6, z, 'plain', 0.14).box(1.9, 0.5, 1.5, C.dark, 0, -3.8, z, 'plain', 0.1).box(1.94, 0.3, 1.54, C.white, 0, -3.35, z, 'hazard', 0.04);
    for (const s of [-1, 1]) k.cyl(0.17, W * 0.36, C.light, s * W * 0.17, -2.5, z, 'y', 'plain', 12);
  }
  // side beams on arms from the keel: they carry the warning lamps, clear of the tipping deck
  for (const s of [-1, 1]) {
    k.box(0.5, 0.34, len * 0.86, C.dark, s * (W / 2 + OUT), -0.2, 0, 'plain', 0.08);
    for (const z of [-len * 0.3, len * 0.3]) k.box(W / 2 + OUT, 0.3, 0.5, C.steel, (s * (W / 2 + OUT)) / 2, -3.0, z, 'plain', 0.07).box(0.34, 3.0, 0.5, C.steel, s * (W / 2 + OUT), -1.6, z, 'plain', 0.07);
  }
  return k.box(0.7, 0.6, len * 0.8, C.steel, 0, -1.4, 0, 'plain', 0.1).done();
}
