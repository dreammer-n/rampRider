import * as THREE from 'three';
import { useVariantDepth } from '../scene/depthMaterials';
import type { Frame, Segment } from './path';
import { TUBE, type Track } from './TrackBuilder';

/**
 * Honeycomb pipe look (2026-12-15): around a run of tube segments (a closed round cross-section, TrackBuilder) a
 * see-through shell of small, dense hex cells, held by yellow rings every 12 m, four long beams and a thick portal at
 * each end of the run. The shell is drawn only (the collider is TrackBuilder's closed pipe); the sky shows through
 * the cells all round the yellow floor strip. Built once per level: one transparent shell mesh and one structure
 * mesh for all pipes.
 */
type P2 = [number, number];
const R = TUBE.radius;       // wall radius (TrackBuilder's pipe)
const STEP = 10;             // degrees between outline points (TrackBuilder uses 180° / 18 too)
const RING_EVERY = 12;       // m
const HEX = 0.36;            // m across one texture tile (3 hex radii): cells ~0.2 m wide

let shellMat: THREE.MeshBasicMaterial | null = null;
let frameMat: THREE.MeshStandardMaterial | null = null;

function hexCanvas(): HTMLCanvasElement {
  const r = 64, w = 3 * r, h = Math.round(Math.sqrt(3) * r);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(232,244,255,0.12)';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,184,0,1)';
  g.lineWidth = 22;
  g.lineJoin = 'round';
  const hex = (cx: number, cy: number) => {
    g.beginPath();
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6) * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  };
  const dy = (Math.sqrt(3) / 2) * r;
  for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h], [1.5 * r, dy], [1.5 * r, dy - h], [1.5 * r, dy + h]]) hex(x, y);
  return c;
}

function materials(): [THREE.MeshBasicMaterial, THREE.MeshStandardMaterial] {
  if (!shellMat) {
    const t = new THREE.CanvasTexture(hexCanvas());
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    shellMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    shellMat.name = 'tube_shell';
    frameMat = new THREE.MeshStandardMaterial({ color: 0xffae00, roughness: 0.45, metalness: 0.1 });
    frameMat.name = 'tube_frame';
  }
  return [shellMat, frameMat!];
}

/** Tiny stand-ins using the pipe's materials: compiled ahead of the first level that has one (main.ts). */
export function tubeSample(): THREE.Group {
  const g = new THREE.Group(), [sm, fm] = materials();
  for (const mat of [sm, fm]) {
    const geo = new THREE.PlaneGeometry(0.01, 0.01), m = new THREE.Mesh(geo, mat);
    if (mat === sm) geo.deleteAttribute('normal');   // like the real shell: the same shader variant
    else { geo.deleteAttribute('uv'); m.receiveShadow = true; }
    g.add(m);
  }
  return g;
}

/** Closed outline of the tube (lateral x, height y): floor, right wall up and over, top, left wall down. */
function profile(F: number): { pts: P2[]; nrm: P2[] } {
  const pts: P2[] = [[-F, 0], [0, 0], [F, 0]];
  for (let a = STEP; a <= 180; a += STEP) { const t = (a * Math.PI) / 180; pts.push([F + R * Math.sin(t), R * (1 - Math.cos(t))]); }
  pts.push([0, 2 * R]);
  for (let a = 180; a >= STEP; a -= STEP) { const t = (a * Math.PI) / 180; pts.push([-F - R * Math.sin(t), R * (1 - Math.cos(t))]); }
  pts.push([-F, 0]);
  // outward normals: away from the nearest arc centre (floor: down, top: up)
  const nrm = pts.map(([x, y]): P2 => {
    if (Math.abs(x) <= F + 1e-6) return [0, y > R ? 1 : -1];
    const cx = Math.sign(x) * F, dx = x - cx, dy = y - R, l = Math.hypot(dx, dy);
    return [dx / l, dy / l];
  });
  return { pts, nrm };
}

class Quads {
  pos: number[] = []; uv: number[] = []; idx: number[] = [];
  add(p: THREE.Vector3[], n: THREE.Vector3, uv?: [number, number][]): void {
    const e1 = p[1].clone().sub(p[0]), e2 = p[2].clone().sub(p[0]);
    const flip = e1.cross(e2).dot(n) < 0, b = this.pos.length / 3;
    for (let i = 0; i < 4; i++) { this.pos.push(p[i].x, p[i].y, p[i].z); this.uv.push(...(uv ? uv[i] : [0, 0])); }
    if (flip) this.idx.push(b, b + 2, b + 1, b, b + 3, b + 2); else this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const at = (f: Frame, x: number, y: number) => f.pos.clone().addScaledVector(f.right, x).addScaledVector(f.up, y);

export interface TubeDecor { group: THREE.Group; triangles: number; tubes: number; }

export function buildTubes(track: Track): TubeDecor | null {
  const F = track.frames, segs = track.segments;
  const shell = new THREE.BufferGeometry(), sPos: number[] = [], sUv: number[] = [], sIdx: number[] = [];
  const frame = new Quads();
  let tubes = 0;
  const isTube = (i: number) => (segs[F[i].seg] as Segment).style === 'tube';
  for (let i = 0; i < F.length; i++) {
    if (!isTube(i)) continue;
    // one run = consecutive tube segments (the pipe's straights and bends): one shell, portals only at its ends
    const i0 = i;
    while (i + 1 < F.length && isTube(i + 1)) i++;
    const i1 = i;
    if (i1 - i0 < 4) continue;
    tubes++;
    const { pts, nrm } = profile(F[i0].width / 2);   // = the collider's floor (frame width)
    const lat: number[] = [0];
    for (let k = 1; k < pts.length; k++) lat.push(lat[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const off = (k: number, d: number): P2 => [pts[k][0] + nrm[k][0] * d, pts[k][1] + nrm[k][1] * d];

    // ---- shell: rows every 2 m (gentle bends only), just outside the collider surface
    const rows: number[] = [];
    for (let i = i0; i <= i1; i += 4) rows.push(i);
    if (rows[rows.length - 1] !== i1) rows.push(i1);
    const base = sPos.length / 3, nc = pts.length;
    for (const i of rows) {
      const f = F[i];
      for (let k = 0; k < nc; k++) {
        const [x, y] = off(k, k <= 2 ? -0.01 : 0.03), p = at(f, x, y);
        sPos.push(p.x, p.y, p.z); sUv.push(lat[k] / HEX, f.s / (HEX / Math.sqrt(3)));
      }
    }
    for (let r = 0; r < rows.length - 1; r++)
      for (let k = 0; k < nc - 1; k++) {
        const a = base + r * nc + k, b = a + nc;
        sIdx.push(a, a + 1, b, a + 1, b + 1, b);
      }

    // ---- rings: a 0.3 m square tube round the outline every 8 m (thicker portals at both ends)
    const ringAt = (i: number, d0: number, d1: number, t: number) => {
      const f = F[i];
      for (let k = 0; k < nc - 1; k++) {
        const a0 = off(k, d0), a1 = off(k + 1, d0), b0 = off(k, d1), b1 = off(k + 1, d1);
        const P = (q: P2, z: number) => at(f, q[0], q[1]).addScaledVector(f.fwd, z);
        const nOut = f.right.clone().multiplyScalar(nrm[k][0] + nrm[k + 1][0]).addScaledVector(f.up, nrm[k][1] + nrm[k + 1][1]).normalize();
        frame.add([P(b0, -t), P(b1, -t), P(b1, t), P(b0, t)], nOut);
        frame.add([P(a0, -t), P(a1, -t), P(a1, t), P(a0, t)], nOut.clone().negate());
        frame.add([P(a0, t), P(a1, t), P(b1, t), P(b0, t)], f.fwd);
        frame.add([P(a0, -t), P(a1, -t), P(b1, -t), P(b0, -t)], f.fwd.clone().negate());
      }
    };
    const len = F[i1].s - F[i0].s;
    ringAt(i0 + 1, -0.2, 0.6, 0.45);
    ringAt(i1 - 1, -0.2, 0.6, 0.45);
    for (let m = RING_EVERY; m < len - 4; m += RING_EVERY) ringAt(Math.min(i1, i0 + Math.round(m / 0.5)), -0.12, 0.2, 0.14);

    // ---- four long beams along the shell (60° and 125° round each wall)
    const k60 = 2 + 60 / STEP, k120 = 2 + 120 / STEP;
    const beamK = [k60, k120, nc - 1 - k60, nc - 1 - k120]; // profile indices: arc points at 60° / 120° on both sides
    for (const k of beamK) {
      for (let r = 0; r < rows.length - 1; r++) {
        const A = F[rows[r]], B = F[rows[r + 1]];
        const n = (f: Frame) => f.right.clone().multiplyScalar(nrm[k][0]).addScaledVector(f.up, nrm[k][1]);
        const side = (f: Frame) => n(f).cross(f.fwd).normalize();
        const corner = (f: Frame, d: number, w: number) => at(f, ...off(k, d)).addScaledVector(side(f), w);
        const q = (d0: number, w0: number, d1: number, w1: number, nn: THREE.Vector3) => frame.add([corner(A, d0, w0), corner(B, d0, w0), corner(B, d1, w1), corner(A, d1, w1)], nn);
        q(0.32, -0.12, 0.32, 0.12, n(A)); q(0.08, -0.12, 0.08, 0.12, n(A).negate());
        q(0.08, 0.12, 0.32, 0.12, side(A)); q(0.08, -0.12, 0.32, -0.12, side(A).negate());
      }
    }
  }
  if (!tubes) return null;
  const [sm, fm] = materials();
  const group = new THREE.Group();
  group.name = 'tubes';
  shell.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
  shell.setIndex(sIdx);
  shell.computeBoundingSphere();
  const shellMesh = new THREE.Mesh(shell, sm);
  shellMesh.name = 'tube_shell'; shellMesh.renderOrder = 2;
  group.add(shellMesh);
  const gf = frame.geometry();
  if (gf) { const m = new THREE.Mesh(gf, fm); m.name = 'tube_frame'; m.castShadow = true; useVariantDepth(m); m.receiveShadow = true; group.add(m); }
  return { group, triangles: sIdx.length / 3 + (gf ? gf.index!.count / 3 : 0), tubes };
}
