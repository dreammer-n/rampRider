import * as THREE from 'three';
import { whiteMap } from '../scene/whiteMap';
import { Rng } from '../core/rng';
import type { Frame } from '../track/path';
import type { Bill, SectionInfo } from '../track/elements';
import { EARN, MAGNET_RADIUS, PICKUP_RADIUS } from './economyConfig';

/**
 * Cash bills on the track (M8 economy: ~1 each, ~30 per level). Placed in short lines on the ridden centreline,
 * deterministically from the level seed: never over jump gaps, in half-pipes or obstacle sections, near the start or
 * past the finish. One instanced draw. Picked up by distance to the bike (bigger radius with the COIN MAGNET power-up,
 * which also pulls bills in). No effect on times.
 */
const GROUP = 5, STEP = 5;           // bills per line, frames between bills (0.5 m per frame)
const HEIGHT = 0.9;                  // m above the road
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);

function billTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9fcf7f'; g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#5e9a4c'; g.lineWidth = 4; g.strokeRect(6, 6, 116, 52);
  g.fillStyle = '#7fb866'; g.beginPath(); g.ellipse(64, 32, 16, 11, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f6f2e4'; g.fillRect(52, 0, 24, 64);           // paper band
  g.fillStyle = '#4f8f45'; g.fillRect(52, 0, 3, 64); g.fillRect(73, 0, 3, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class TrackCash {
  readonly group = new THREE.Group();
  /** bills picked up this run */
  taken = 0;
  /** COIN MAGNET power-up on for this run */
  magnet = false;
  readonly total: number;
  private mesh: THREE.InstancedMesh | null = null;
  private pos: Float32Array;         // home position per bill
  private cur: Float32Array;         // drawn position (pulled by the magnet)
  private state: Uint8Array;         // 0 waiting, 1 pulled, 2 taken
  private frameOf: Int32Array;
  private time = 0;
  onTake: (() => void) | null = null;

  /** Seeded lines of bills on the straights (levels without hand-placed ones). */
  private static lines(frames: Frame[], gap: Uint8Array, sections: SectionInfo[], finishFrame: number, seed: number): Bill[] {
    const rng = new Rng(seed ^ 0x5ca5), rnd = () => rng.next();
    const end = (finishFrame > 0 ? finishFrame : frames.length) - 40;
    const blocked = (f: number) => {
      for (let k = f - 30; k <= f + GROUP * STEP + 30; k += 5) if (k >= 0 && k < gap.length && gap[k]) return true;
      for (const s of sections) if (f + GROUP * STEP > s.f0 - 30 && f < s.f1 + 30) return true;
      return false;
    };
    const candidates: number[] = [];
    for (let f = 80; f < end - GROUP * STEP; f += 10) if (!blocked(f)) candidates.push(f);
    const lines = Math.round(EARN.trackCashPerLevel / GROUP);
    const starts: number[] = [];
    for (let tries = 0; tries < 400 && starts.length < lines && candidates.length; tries++) {
      const f = candidates[Math.floor(rnd() * candidates.length)];
      if (starts.every((o) => Math.abs(o - f) > 90)) starts.push(f);
    }
    starts.sort((a, b) => a - b);
    return starts.flatMap((f0) => Array.from({ length: GROUP }, (_, q) => ({ frame: f0 + q * STEP, x: 0, y: HEIGHT })));
  }

  constructor(frames: Frame[], gap: Uint8Array, sections: SectionInfo[], finishFrame: number, seed: number, placed?: Bill[]) {
    const bills = placed ?? TrackCash.lines(frames, gap, sections, finishFrame, seed), n = bills.length;
    this.total = n;
    this.pos = new Float32Array(n * 3);
    this.cur = new Float32Array(n * 3);
    this.state = new Uint8Array(n);
    this.frameOf = new Int32Array(n);
    bills.forEach((b, i) => {
      const f = frames[b.frame];
      _p.copy(f.pos).addScaledVector(f.right, b.x).addScaledVector(f.up, b.y);
      this.pos.set([_p.x, _p.y, _p.z], i * 3);
      this.frameOf[i] = b.frame;
    });
    this.cur.set(this.pos);
    if (n) {
      const tex = billTexture();
      const white = whiteMap();   // same shader as the bill faces
      const side = new THREE.MeshStandardMaterial({ map: white, emissiveMap: white, color: 0x86b56d, roughness: 0.7, emissive: 0x1c3314 });
      const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18 });
      side.name = top.name = 'track_cash';
      // box faces: +x −x +y −y +z −z → the bill face on ±y
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.14, 0.26), [side, side, top, top, side, side], n);
      this.mesh.name = 'track_cash';
      this.mesh.castShadow = false;
      this.write();
      this.mesh.computeBoundingSphere();
      this.group.add(this.mesh);
    }
  }

  reset(): void {
    this.taken = 0;
    this.state.fill(0);
    this.cur.set(this.pos);
    this.write();
  }

  /** After a respawn: bills behind the bike stay as they are, ones in flight to the magnet go home. */
  respawned(): void {
    for (let i = 0; i < this.state.length; i++) if (this.state[i] === 1) { this.state[i] = 0; for (let a = 0; a < 3; a++) this.cur[i * 3 + a] = this.pos[i * 3 + a]; }
  }

  /** Fixed step: pick-ups near the bike (`at` = bike centre, `frame` = its track frame). */
  step(at: THREE.Vector3, frame: number, dt: number, riding: boolean): void {
    if (!this.mesh || !riding) return;
    const R = this.magnet ? MAGNET_RADIUS : PICKUP_RADIUS;
    for (let i = 0; i < this.state.length; i++) {
      if (this.state[i] === 2 || Math.abs(this.frameOf[i] - frame) > 40) continue;
      const j = i * 3;
      const dx = at.x - this.cur[j], dy = at.y + 0.6 - this.cur[j + 1], dz = at.z - this.cur[j + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < PICKUP_RADIUS * 0.75 || (this.state[i] === 0 && !this.magnet && d < R)) { this.take(i); continue; }
      if (this.magnet && d < R) {
        this.state[i] = 1;
        const k = Math.min(1, dt * 9);
        this.cur[j] += dx * k; this.cur[j + 1] += dy * k; this.cur[j + 2] += dz * k;
      }
    }
  }

  private take(i: number): void {
    this.state[i] = 2;
    this.taken++;
    this.onTake?.();
  }

  get coins(): number { return this.taken * EARN.trackCash; }

  /** Render: spin and bob. */
  update(dt: number): void {
    if (!this.mesh) return;
    this.time += dt;
    this.write();
  }

  private write(): void {
    const m = this.mesh;
    if (!m) return;
    for (let i = 0; i < this.state.length; i++) {
      const j = i * 3;
      if (this.state[i] === 2) _s.setScalar(0); else _s.setScalar(1);
      _q.setFromAxisAngle(_y, this.time * 2.4 + i * 0.7);
      _p.set(this.cur[j], this.cur[j + 1] + Math.sin(this.time * 3 + i) * 0.08, this.cur[j + 2]);
      m.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    m.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    if (!this.mesh) return;
    this.mesh.geometry.dispose();
    for (const mat of this.mesh.material as THREE.Material[]) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
  }
}
