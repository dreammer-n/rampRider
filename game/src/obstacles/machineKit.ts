import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Modelling kit of the machines (code-made; one shared material, one 1024² atlas drawn on a canvas): bevelled parts whose
 * edges are painted brighter (worn metal, reads as solid at speed), panels of irregular cells, brushed steel, hazard stripes.
 * Local axes: x = left (the anchor basis of Machines.ts), y up, z along the road.
 */
export type Region = 'plain' | 'hazard' | 'cells' | 'steel';
const REGION: Record<Region, [number, number]> = { plain: [0, 0], steel: [0, 0], hazard: [0.5, 0], cells: [0, 0.5] };
const SPAN = 0.5 - 0.004, INSET = 0.002;
export const C = {
  steel: 0x566274, dark: 0x232932, light: 0x8f9cae, purple: 0x6a2fd0, yellow: 0xf5a800, orange: 0xf46a08, blue: 0x0f7fe8, green: 0x4fbf12, red: 0xdf2c18, white: 0xffffff, cyan: 0x25d8ff, ink: 0x15181e,
};

const hash = (n: number): number => { const x = Math.sin(n * 91.7 + 3.1) * 47453.5453; return x - Math.floor(x); };

function atlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), H = 512;
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  // (canvas y runs down, v runs up: steel = bottom left, hazard = bottom right, cells = top left)
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 1024);
  // ---- brushed steel: streaks, a sunk panel line, a few scratches; the bottom left corner stays pure white ('plain')
  g.save(); g.beginPath(); g.rect(0, H, H, H); g.clip();
  for (let i = 0; i < 220; i++) { const v = hash(i); g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.25 * v})` : `rgba(70,80,95,${0.05 + 0.13 * v})`; g.fillRect(hash(i + 300) * H - 60, H + hash(i + 600) * H, 90 + 260 * hash(i + 900), 1 + 3 * hash(i + 1200)); }
  g.strokeStyle = 'rgba(30,36,46,0.5)'; g.lineWidth = 7; g.strokeRect(44, H + 44, H - 88, H - 88);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 4; g.strokeRect(51, H + 51, H - 102, H - 102);
  g.fillStyle = '#fff'; g.fillRect(0, 2 * H - 24, 24, 24);
  g.restore();
  // ---- hazard stripes: warm yellow with a lit upper edge, scuffed
  g.save(); g.beginPath(); g.rect(H, H, H, H); g.clip();
  g.fillStyle = '#ffb400'; g.fillRect(H, H, H, H);
  const w = H / 6;
  for (let x = -H; x < 2 * H; x += 2 * w) { g.fillStyle = '#17191f'; g.beginPath(); g.moveTo(H + x, 2 * H); g.lineTo(H + x + w, 2 * H); g.lineTo(H + x + w + H, H); g.lineTo(H + x + H, H); g.fill(); }
  for (let i = 0; i < 46; i++) { g.fillStyle = `rgba(${i % 2 ? '255,230,170' : '20,20,24'},${0.12 + 0.2 * hash(i)})`; g.fillRect(H + hash(i + 40) * H, H + hash(i + 80) * H, 8 + 50 * hash(i + 120), 2 + 3 * hash(i + 160)); }
  g.restore();
  // ---- cells: a honeycomb with every corner pulled aside. Tiles in both directions (6 × 5 cells), grey: tinted by the part
  g.save(); g.beginPath(); g.rect(0, 0, H, H); g.clip();
  g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, H, H);
  const NX = 6, NY = 5, dx = H / NX, dy = H / NY, r = dx / 1.5;
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  const corner = (x: number, y: number): [number, number] => {
    const k = Math.round((mod(x + 1, H) - 1) * 0.5) * 131 + Math.round((mod(y + 1, H) - 1) * 0.5) * 7;
    return [x + (hash(k) - 0.5) * 34, y + (hash(k + 0.5) - 0.5) * 34];
  };
  for (let i = -1; i <= NX; i++) for (let j = -1; j <= NY; j++) {
    const cx = i * dx, cy = (j + (mod(i, 2) ? 0.5 : 0)) * dy, id = mod(i, NX) * 13 + mod(j, NY) * 5, P: [number, number][] = [];
    for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; P.push(corner(cx + Math.cos(a) * r, cy + (Math.abs(Math.sin(a)) < 0.1 ? 0 : Math.sign(Math.sin(a)) * dy / 2))); }
    const mx = P.reduce((s, p) => s + p[0], 0) / 6, my = P.reduce((s, p) => s + p[1], 0) / 6;
    // rounded polygon, shrunk toward its middle and shifted
    const cell = (k: number, oy: number, fill: string | CanvasGradient) => {
      const Q = P.map(([x, y]) => [mx + (x - mx) * k, my + (y - my) * k + oy]);
      g.beginPath();
      for (let q = 0; q < 6; q++) { const a = Q[q], b = Q[(q + 1) % 6], m0 = [(Q[(q + 5) % 6][0] + a[0]) / 2, (Q[(q + 5) % 6][1] + a[1]) / 2]; if (!q) g.moveTo(m0[0] * 0.5 + a[0] * 0.5, m0[1] * 0.5 + a[1] * 0.5); g.quadraticCurveTo(a[0], a[1], a[0] * 0.55 + b[0] * 0.45, a[1] * 0.55 + b[1] * 0.45); g.lineTo(a[0] * 0.45 + b[0] * 0.55, a[1] * 0.45 + b[1] * 0.55); }
      g.closePath(); g.fillStyle = fill; g.fill();
    };
    const t = Math.round(222 + 22 * hash(id)), up = g.createLinearGradient(0, my - r * 0.8, 0, my + r * 0.8);
    up.addColorStop(0, '#ffffff'); up.addColorStop(0.35, `rgb(${t},${t},${t})`); up.addColorStop(1, `rgb(${t - 48},${t - 48},${t - 48})`);
    cell(0.95, 3, '#a2a2a2'); cell(0.89, 0, up); cell(0.62, 1, `rgba(${t + 10},${t + 10},${t + 10},0.65)`);
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

let mat: THREE.MeshStandardMaterial | null = null;
export function machineMaterial(): THREE.MeshStandardMaterial {
  if (!mat) { mat = new THREE.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: 0.42, metalness: 0.1 }); mat.name = 'machines'; }
  return mat;
}
let glow: THREE.MeshBasicMaterial | null = null;
export function glowMaterial(): THREE.MeshBasicMaterial { if (!glow) { glow = new THREE.MeshBasicMaterial({ color: 0xffffff }); glow.name = 'machine_glow'; } return glow; }
let air: THREE.MeshBasicMaterial | null = null;
export function airMaterial(): THREE.MeshBasicMaterial { if (!air) { air = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }); air.name = 'machine_air'; } return air; }

/** Paints a geometry one colour and maps its uv (0..1) into a region of the atlas. Bevels (`userData.edge`) come out brighter. */
export function paint(geo: THREE.BufferGeometry, color: number, region: Region = 'plain', gain = 1): THREE.BufferGeometry {
  const edge = geo.userData.edge as number[] | undefined, g = geo.index ? geo.toNonIndexed() : geo, uv = g.getAttribute('uv') as THREE.BufferAttribute, [u0, v0] = REGION[region];
  const flat = region === 'plain', col = new THREE.Color(color), n = uv.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const e = edge?.[i] ?? 0;
    if (flat || e) uv.setXY(i, 0.012, 0.012); else uv.setXY(i, u0 + INSET + uv.getX(i) * SPAN, v0 + INSET + uv.getY(i) * SPAN);
    // a bevel: the part's own colour, lifted toward white
    c[i * 3] = (col.r + (1 - col.r) * 0.16 * e) * gain; c[i * 3 + 1] = (col.g + (1 - col.g) * 0.16 * e) * gain; c[i * 3 + 2] = (col.b + (1 - col.b) * 0.16 * e) * gain;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.userData = {};
  return g;
}

/** Flat polygons with a normal, uv and an "is a bevel" flag per corner. */
class Faces {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; edge: number[] = [];
  tri(p: number[][], n: number[][], uv: number[][], e: number): void { for (let i = 0; i < 3; i++) { this.pos.push(p[i][0], p[i][1], p[i][2]); this.nor.push(n[i][0], n[i][1], n[i][2]); this.uv.push(uv[i][0], uv[i][1]); this.edge.push(e); } }
  geo(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.userData.edge = this.edge;
    return g;
  }
}

/** Box with bevelled edges (44 triangles, flat faces); uv 0..1 over each side, u along the longer horizontal axis. */
export function bevelBox(w: number, h: number, d: number, b = 0.06): THREE.BufferGeometry {
  const H = [w / 2, h / 2, d / 2], k = Math.min(b, w / 2.2, h / 2.2, d / 2.2), F = new Faces();
  const V = (s: number[], face: number): THREE.Vector3 => new THREE.Vector3(...[0, 1, 2].map((a) => s[a] * (H[a] - (a === face ? 0 : k))) as [number, number, number]);
  const poly = (p: THREE.Vector3[], e: number) => {
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize(), mid = p.reduce((m, q) => m.add(q), new THREE.Vector3());
    if (n.dot(mid) < 0) { p.reverse(); n.negate(); }
    const ax = Math.abs(n.x) > 0.8 ? 0 : Math.abs(n.y) > 0.8 ? 1 : 2, N = n.toArray();
    const U = (q: THREE.Vector3): number[] => { const c = [q.x / w + 0.5, q.y / h + 0.5, q.z / d + 0.5]; return [ax === 0 ? c[2] : c[0], ax === 1 ? c[2] : c[1]]; };
    for (let i = 1; i < p.length - 1; i++) F.tri([p[0], p[i], p[i + 1]].map((q) => q.toArray()), [N, N, N], [U(p[0]), U(p[i]), U(p[i + 1])], e);
  };
  const S = [-1, 1];
  for (let a = 0; a < 3; a++) {
    const b1 = (a + 1) % 3, c1 = (a + 2) % 3;
    const mk = (sa: number, sb: number, sc: number) => { const s = [0, 0, 0]; s[a] = sa; s[b1] = sb; s[c1] = sc; return s; };
    for (const sa of S) poly([V(mk(sa, -1, -1), a), V(mk(sa, 1, -1), a), V(mk(sa, 1, 1), a), V(mk(sa, -1, 1), a)], 0);
    // the four edges parallel to axis a
    for (const sb of S) for (const sc of S) poly([V(mk(-1, sb, sc), b1), V(mk(1, sb, sc), b1), V(mk(1, sb, sc), c1), V(mk(-1, sb, sc), c1)], 1);
  }
  for (const x of S) for (const y of S) for (const z of S) poly([V([x, y, z], 0), V([x, y, z], 1), V([x, y, z], 2)], 1);
  return F.geo();
}

/** Round part about the y axis from a profile [radius, y] running bottom to top; round across, sharp along the profile.
 * `wrap` = how often the texture repeats around. Short slanted steps count as bevels. */
export function turned(profile: [number, number][], seg = 18, wrap = 1): THREE.BufferGeometry {
  const F = new Faces(), per = Math.max(1, Math.round(seg / wrap)), N = per * wrap;
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], dr = r1 - r0, dy = y1 - y0, L = Math.hypot(dr, dy);
    if (L < 1e-5) continue;
    const nr = dy / L, ny = -dr / L, e = Math.abs(dr) > 0.01 && Math.abs(dy) > 0.01 && L < 0.2 ? 1 : 0, cap = Math.abs(dy) < 1e-4, big = Math.max(r0, r1);
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p = [[r0 * c0, y0, r0 * s0], [r0 * c1, y0, r0 * s1], [r1 * c1, y1, r1 * s1], [r1 * c0, y1, r1 * s0]], n = [[nr * c0, ny, nr * s0], [nr * c1, ny, nr * s1], [nr * c1, ny, nr * s1], [nr * c0, ny, nr * s0]];
      const u0 = (k % per) / per, u1 = u0 + 1 / per, flat = (q: number[]) => [q[0] / big / 2 + 0.5, q[2] / big / 2 + 0.5];
      const t = cap ? p.map(flat) : [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
      if (r1 > 1e-4) F.tri([p[0], p[3], p[2]], [n[0], n[3], n[2]], [t[0], t[3], t[2]], e);
      if (r0 > 1e-4) F.tri([p[0], p[2], p[1]], [n[0], n[2], n[1]], [t[0], t[2], t[1]], e);
    }
  }
  return F.geo();
}
/** Solid cylinder with chamfered rims (`r2` = radius at the top). */
export const rod = (r: number, len: number, seg = 18, r2 = r, b = Math.min(0.05, r * 0.25, len * 0.25), wrap = 1): THREE.BufferGeometry =>
  turned([[0, -len / 2], [r - b, -len / 2], [r, -len / 2 + b], [r2, len / 2 - b], [r2 - b, len / 2], [0, len / 2]], seg, wrap);

/** Shows only a part of the texture (shares of it), so that cells keep their size on narrow parts. */
export function crop(g: THREE.BufferGeometry, su: number, sv: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.min(1, su), uv.getY(i) * Math.min(1, sv));
  return g;
}

const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0);
/** Collects painted parts of one model. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  put(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, region: Region = 'plain', rx = 0, ry = 0, rz = 0, gain = 1): this {
    this.parts.push(paint(g, color, region, gain).applyMatrix4(_m.compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one)));
    return this;
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, region: Region = 'plain', b = 0.06, rz = 0, rx = 0): this { return this.put(bevelBox(w, h, d, b), color, x, y, z, region, rx, 0, rz); }
  /** cylinder along an axis */
  cyl(r: number, len: number, color: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', region: Region = 'plain', seg = 18, r2 = r, wrap = 1): this {
    const g = rod(r, len, seg, r2, undefined, wrap);
    return this.put(region === 'cells' ? crop(g, 1, len / 2.4) : g, color, x, y, z, region, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0);
  }
  /** box from point a to point b (`w` across x, `d` across z) */
  strut(a: [number, number, number], b: [number, number, number], w: number, d: number, color: number, region: Region = 'steel', bev = 0.06): this {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    this.parts.push(paint(bevelBox(w, L, d, bev), color, region).applyMatrix4(_m.compose(A.clone().add(B).multiplyScalar(0.5), _q.setFromUnitVectors(_y, B.sub(A).normalize()), _one)));
    return this;
  }
  /** round rod from point a to point b */
  pipe(a: [number, number, number], b: [number, number, number], r: number, color: number, seg = 10): this {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    this.parts.push(paint(rod(r, L, seg), color).applyMatrix4(_m.compose(A.clone().add(B).multiplyScalar(0.5), _q.setFromUnitVectors(_y, B.sub(A).normalize()), _one)));
    return this;
  }
  /** bright strip: reads as light, needs no lamp */
  lit(w: number, h: number, d: number, x: number, y: number, z: number, color = C.cyan): this { return this.put(bevelBox(w, h, d, 0.02), color, x, y, z, 'plain', 0, 0, 0, 1.7); }
  /** panel of cells across x, both faces (z = ± t / 2), texture repeated every ~2.2 m */
  panel(w: number, h: number, t: number, color: number, x: number, y: number, z: number, cell = 2.2): this {
    const nx = Math.max(1, Math.round(w / cell)), ny = Math.max(1, Math.round(h / cell));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (const s of [-1, 1])
      this.put(new THREE.PlaneGeometry(w / nx, h / ny), color, x + w * ((i + 0.5) / nx - 0.5), y + h * ((j + 0.5) / ny - 0.5), z + (s * t) / 2, 'cells', 0, s < 0 ? Math.PI : 0);
    return this;
  }
  /** raised dark chevron pointing to `dir` (± x) on both faces of a panel (z = ± t / 2) */
  chevron(size: number, dir: number, x: number, y: number, z: number, t: number, color = C.ink, n = 2): this {
    const a = size / 2, th = size * 0.3, step = size * 0.44;
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const sh = new THREE.Shape(), o = (i - (n - 1) / 2) * step - a * 0.55;
      const pts = [[o, a], [o + th, a], [o + th + a * 0.8, 0], [o + th, -a], [o, -a], [o + a * 0.8, 0]].map(([px, py]) => new THREE.Vector2(px * dir * s, py));
      if (dir * s < 0) pts.reverse();
      sh.setFromPoints(pts.reverse());
      this.put(new THREE.ShapeGeometry(sh), color, x, y, z + s * (t / 2 + 0.018), 'plain', 0, s < 0 ? Math.PI : 0);
    }
    return this;
  }
  /** a ring of bolts facing ±z or ±x */
  bolts(r: number, n: number, x: number, y: number, z: number, axis: 'x' | 'z' = 'z', size = 0.055): this {
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; this.put(new THREE.CylinderGeometry(size, size, 0.09, 6), C.light, axis === 'z' ? x + c : x, y + s, axis === 'z' ? z : z + c, 'plain', axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0); }
    return this;
  }
  /** `shade`: bakes a soft gradient from the foot (darker) to the top; only for models that stay upright */
  done(shade = 0.3): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!; this.parts = [];
    if (shade > 0) {
      const p = g.getAttribute('position') as THREE.BufferAttribute, c = g.getAttribute('color') as THREE.BufferAttribute;
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < p.count; i++) { y0 = Math.min(y0, p.getY(i)); y1 = Math.max(y1, p.getY(i)); }
      for (let i = 0; i < p.count; i++) { const k = 1 - shade * (1 - Math.min(1, (p.getY(i) - y0) / Math.min(3, y1 - y0 || 1))) ** 1.5; c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); }
    }
    return g;
  }
}
