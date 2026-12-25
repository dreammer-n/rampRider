import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { Track } from './TrackBuilder';
import { noise, rgb, tint, type Look, type RGB } from './look';

/**
 * What stands around a short level (2026-12-25): towers that carry the road down into the clouds and hot-air balloons
 * in the level's two colours. They give the eye something to measure height and speed by. One mesh in the track's own
 * material (vertex colours): one draw call, no collider, always well clear of the road.
 */
const TOWER_EVERY = 64, TOWER_DEEP = 90, CLEAR = 24;
const STEEL = rgb(0x7f8b9c), STEEL2 = rgb(0x647082), ROPE = rgb(0x5b4632), BASKET = rgb(0x9b6a3a);

class Mesh {
  pos: number[] = []; uv: number[] = []; col: number[] = []; nor: number[] = [];
  private n = new THREE.Vector3(); private e = new THREE.Vector3();
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, col: RGB, out: THREE.Vector3): void {
    const n = this.n.subVectors(c, a).cross(this.e.subVectors(d, b)).normalize(), flip = n.dot(out) < 0;
    if (flip) n.negate();
    for (const p of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) { this.pos.push(p.x, p.y, p.z); this.uv.push(0.3, 0.3); this.col.push(...col); this.nor.push(n.x, n.y, n.z); }
  }
  /** Upright box between y0 and y1; size and shift may differ at both ends. */
  box(o: THREE.Vector3, x: THREE.Vector3, z: THREE.Vector3, y0: number, y1: number, w0: number, w1: number, d0: number, d1: number, c: RGB, sx0 = 0, sx1 = 0): void {
    const P = (s: number, t: number, top: boolean) => o.clone().addScaledVector(x, (top ? sx1 : sx0) + (s * (top ? w1 : w0)) / 2).addScaledVector(z, (t * (top ? d1 : d0)) / 2).setY(o.y + (top ? y1 : y0));
    for (const s of [-1, 1]) {
      this.quad(P(s, -1, false), P(s, 1, false), P(s, 1, true), P(s, -1, true), tint(c, 0.86), x.clone().multiplyScalar(s));
      this.quad(P(-1, s, false), P(1, s, false), P(1, s, true), P(-1, s, true), c, z.clone().multiplyScalar(s));
    }
    this.quad(P(-1, -1, true), P(1, -1, true), P(1, 1, true), P(-1, 1, true), tint(c, 1.1), UP);
    this.quad(P(-1, -1, false), P(1, -1, false), P(1, 1, false), P(-1, 1, false), tint(c, 0.6), DOWN);
  }
}
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);

/** Profile of a balloon's envelope: height and radius (shares of its radius), from the mouth to the crown. */
const ENV: [number, number][] = [[-1.32, 0.2], [-1.05, 0.42], [-0.7, 0.72], [-0.3, 0.94], [0.1, 1], [0.45, 0.89], [0.74, 0.66], [0.94, 0.34], [1, 0.02]];
function balloon(m: Mesh, at: THREE.Vector3, r: number, a: RGB, b: RGB, turn: number, style: number): void {
  const N = 14, P = (i: number, k: number) => { const t = turn + (k / N) * Math.PI * 2; return new THREE.Vector3(at.x + Math.cos(t) * ENV[i][1] * r, at.y + ENV[i][0] * r, at.z + Math.sin(t) * ENV[i][1] * r); };
  for (let i = 0; i < ENV.length - 1; i++) for (let k = 0; k < N; k++) {
    const p = P(i, k), q = P(i, k + 1), u = P(i + 1, k + 1), v = P(i + 1, k), c = style === 0 ? k % 2 : style === 1 ? (i === 3 || i === 4 ? 1 : 0) : (k + i) % 2;
    m.quad(p, q, u, v, tint(c ? a : b, 0.92 + 0.1 * noise(k)), p.clone().add(u).multiplyScalar(0.5).sub(at));
  }
  const x = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), z = new THREE.Vector3(-x.z, 0, x.x), s = r * 0.17;
  m.box(at, x, z, -1.95 * r, -1.68 * r, s * 1.6, s * 2, s * 1.6, s * 2, BASKET);
  m.box(at, x, z, -1.68 * r, -1.64 * r, s * 2.2, s * 2.2, s * 2.2, s * 2.2, a);
  for (const p of [-1, 1]) for (const q of [-1, 1]) m.box(at.clone().addScaledVector(z, q * s), x, z, -1.66 * r, -1.28 * r, 0.12, 0.12, 0.12, 0.12, ROPE, p * s, p * s * 1.1);
}

export function buildScenery(track: Track, look: Look, seed: number): THREE.Mesh | null {
  const m = new Mesh(), F = track.frames, A = rgb(look.a), B = rgb(look.b), rng = new Rng(seed * 31 + 7), p = new THREE.Vector3();
  // ---- towers under straight, level road; never through another part of the road below
  let next = 30, no = 0;
  for (let i = 0; i < F.length; i++) {
    const f = F[i], sg = track.segments[f.seg];
    if (f.s < next || f.up.y < 0.97 || sg.section === 'none' || sg.loop || sg.split || track.gapFrames.has(Math.min(F.length - 1, i + 8))) continue;
    if (F.some((g, k) => Math.abs(k - i) > 60 && g.pos.y < f.pos.y + 4 && Math.hypot(g.pos.x - f.pos.x, g.pos.z - f.pos.z) < 16)) { next = f.s + 10; continue; }
    next = f.s + TOWER_EVERY;
    const x = new THREE.Vector3(f.right.x, 0, f.right.z).normalize(), z = new THREE.Vector3(-x.z, 0, x.x), hw = f.width / 2, c = no++ % 2 ? A : B, o = f.pos.clone();
    m.box(o, x, z, -2, -0.78, hw * 1.5, hw * 2.3, 1.5, 2.2, STEEL2);
    for (const s of [-1, 1]) {
      m.box(o, x, z, -TOWER_DEEP, -2, 2.2, 1.1, 2.2, 1.1, STEEL, s * hw * 1.15, s * hw * 0.62);
      m.box(o, x, z, -5.2, -4, 1.42, 1.4, 1.42, 1.4, c, s * (hw * 0.62 + 0.09), s * (hw * 0.62 + 0.07));
    }
    for (let y = -13; y > -TOWER_DEEP; y -= 15) { const w = hw * (1.24 + (1.06 * -y) / TOWER_DEEP); m.box(o, x, z, y, y + 1, w, w, 0.8, 0.8, STEEL2); }
  }
  // ---- balloons beside the road, near enough to rush past, never in the way
  const want = Math.max(5, Math.round(track.length / 170));
  for (let k = 0, tries = 0; k < want && tries < 400; tries++) {
    const f = F[Math.floor(((k + 0.2 + 0.6 * rng.next()) / want) * F.length)], r = rng.range(6, 11), side = (k + (tries >> 3)) % 2 ? 1 : -1;
    p.copy(f.pos).addScaledVector(f.right, side * rng.range(CLEAR + r, 95)); p.y += rng.range(-14, 26);
    const free = CLEAR + r;
    if (F.some((g) => g.pos.distanceToSquared(p) < free * free)) continue;
    balloon(m, p, r, k % 3 === 2 ? rgb(0xffffff) : A, B, rng.next() * 6, k % 3); k++;
  }
  if (!m.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g);
  mesh.name = 'scenery'; mesh.receiveShadow = true;
  return mesh;
}
