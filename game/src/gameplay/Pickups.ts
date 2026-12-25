import * as THREE from 'three';
import { events } from '../core/events';
import type { Frame } from '../track/path';
import type { BoostPad, Ring } from '../track/elements';

/**
 * Boost pads and stunt rings (M4), one instanced draw each. There are no coin pickups on the track: coins are earned
 * with stunts and perfect landings (decisions log).
 * - Boost pads: chevron decals (scrolling texture) flat on the road; crossing one on the ground fires once per pass.
 * - Stunt rings: glowing hoops at the apex of big jumps; flying through the hoop (crossing its plane inside the radius)
 *   counts once per run and turns the ring mint. Look (UI style, minimal): an unlit coral hoop that pulses
 *   gently, a thin white inner halo and a faint glow filling the hoop so it reads from far away (3 instanced draws).
 */
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3(), _x = new THREE.Vector3();
// unlit HDR colours (tone mapped): ring waiting / passed
const RING_ON = [1.15, 0.2, 0.03], RING_DONE = [0.03, 0.75, 0.26];   // solid colours: brighter ones wash out to pink / white

/** Radial glow for the inside of a ring: clear centre, soft light toward the rim. */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.62, 'rgba(255,255,255,0.05)');
  gr.addColorStop(0.9, 'rgba(255,255,255,0.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function chevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d3b66'; g.fillRect(0, 0, 64, 128);
  g.fillStyle = '#22e1ff';
  for (const y0 of [8, 72]) { g.beginPath(); g.moveTo(4, y0 + 40); g.lineTo(32, y0 + 8); g.lineTo(60, y0 + 40); g.lineTo(60, y0 + 54); g.lineTo(32, y0 + 22); g.lineTo(4, y0 + 54); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class Pickups {
  readonly group = new THREE.Group();
  ringsPassed = 0;
  private ringMesh: THREE.InstancedMesh | null = null;
  private ringParts: THREE.InstancedMesh[] = [];
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private time = 0;
  private ringSide: Float32Array;
  private ringDone: Uint8Array;
  private padMesh: THREE.InstancedMesh | null = null;
  private padTex: THREE.CanvasTexture | null = null;
  private padIn = -1;
  private owned: THREE.Material[] = [];

  constructor(frames: Frame[], private rings: Ring[], private pads: BoostPad[]) {
    this.ringSide = new Float32Array(rings.length);
    this.ringDone = new Uint8Array(rings.length);
    if (rings.length) {
      const rm = new THREE.MeshBasicMaterial({ color: 0xffffff });
      rm.name = 'ring';
      this.ringMat = rm;
      const halo = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.8, 1.8), transparent: true, opacity: 0.55, depthWrite: false });
      const glowTex = glowTexture();
      const glow = new THREE.MeshBasicMaterial({ color: 0xffffff, map: glowTex, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending });   // additive: one pass looks the same as back + front
      this.owned.push(rm, halo, glow);
      this.ringMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.085, 10, 48), rm, rings.length);
      this.ringMesh.name = 'rings';
      this.ringMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(rings.length * 3), 3);
      const haloMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.84, 0.016, 4, 48), halo, rings.length);
      haloMesh.name = 'ring_halos';
      const glowMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 40), glow, rings.length);
      glowMesh.name = 'ring_glows';
      // the glow takes the ring's colour too
      glowMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(rings.length * 3), 3);
      this.ringParts = [this.ringMesh, haloMesh, glowMesh];
      rings.forEach((r, i) => {
        _q.setFromUnitVectors(_z, _d.set(r.dir[0], r.dir[1], r.dir[2]).normalize());
        _s.setScalar(r.r);
        _m.compose(_p.set(r.pos[0], r.pos[1], r.pos[2]), _q, _s);
        for (const m of this.ringParts) m.setMatrixAt(i, _m);
      });
      this.paintRings();
      _s.set(1, 1, 1);
      for (const m of this.ringParts) { m.computeBoundingSphere(); this.group.add(m); }
    }
    if (pads.length) {
      this.padTex = chevronTexture();
      this.padTex.repeat.set(1, 2);
      const pm = new THREE.MeshStandardMaterial({ map: this.padTex, emissive: 0xffffff, emissiveMap: this.padTex, emissiveIntensity: 0.9, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
      pm.name = 'boost';
      this.owned.push(pm);
      this.padMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI), pm, pads.length);
      this.padMesh.name = 'boost_pads';
      this.padMesh.receiveShadow = true;
      pads.forEach((b, i) => {
        const f = frames[b.frame];
        _x.copy(f.right).negate();
        _q.setFromRotationMatrix(_m.makeBasis(_x, f.up, f.fwd));
        _p.copy(f.pos).addScaledVector(f.right, b.x).addScaledVector(f.up, 0.03);
        this.padMesh!.setMatrixAt(i, _m.compose(_p, _q, _s.set(b.w, 1, b.len)));
      });
      _s.set(1, 1, 1);
      this.padMesh.computeBoundingSphere();
      this.group.add(this.padMesh);
    }
  }

  /** Restart: every ring back. */
  reset(): void {
    this.ringsPassed = 0;
    this.ringDone.fill(0);
    this.ringSide.fill(0);
    this.paintRings();
    this.padIn = -1;
  }

  /**
   * Fixed step. `chest` = rider chest point (world), `frame` = bike's track frame, `lateral` = offset from the
   * centreline, `onGround`. Returns the boost pad hit this step (or −1).
   */
  step(chest: THREE.Vector3, frame: number, lateral: number, onGround: boolean, riding: boolean): number {
    if (!riding) return -1;
    for (let i = 0; i < this.rings.length; i++) {
      if (this.ringDone[i]) continue;
      const r = this.rings[i];
      _c.set(chest.x - r.pos[0], chest.y - r.pos[1], chest.z - r.pos[2]);
      if (_c.lengthSq() > 100) { this.ringSide[i] = 0; continue; }
      const side = _c.x * r.dir[0] + _c.y * r.dir[1] + _c.z * r.dir[2];
      const prev = this.ringSide[i];
      this.ringSide[i] = side;
      if (prev < 0 && side >= 0) {
        const radial = Math.sqrt(Math.max(0, _c.lengthSq() - side * side));
        if (radial < r.r - 0.15) {
          this.ringDone[i] = 1;
          this.ringsPassed++;
          this.paintRings();
          events.emit('ring', {});
        }
      }
    }
    // boost pads: once per pass
    let inside = -1, hit = -1;
    if (onGround) for (let i = 0; i < this.pads.length; i++) {
      const b = this.pads[i], half = Math.round(b.len);   // b.len m = 2·b.len frames: ±b.len/2 m
      if (frame < b.frame - half || frame > b.frame + half) continue;
      if (Math.abs(lateral - b.x) > b.w / 2 + 0.3) continue;
      inside = i;
    }
    if (inside >= 0 && inside !== this.padIn) { hit = inside; events.emit('boost', {}); }
    this.padIn = inside;
    return hit;
  }

  /** Ring colours from their state (waiting coral / passed mint); the glow is a dimmer copy. */
  private paintRings(): void {
    if (!this.ringMesh) return;
    const ring = this.ringMesh.instanceColor!, glow = this.ringParts[2].instanceColor!;
    for (let i = 0; i < this.rings.length; i++) {
      const c = this.ringDone[i] ? RING_DONE : RING_ON;
      ring.setXYZ(i, c[0], c[1], c[2]);
      glow.setXYZ(i, c[0] * 0.35, c[1] * 0.35, c[2] * 0.35);
    }
    ring.needsUpdate = glow.needsUpdate = true;
  }

  /** Render: pad chevron scroll, ring pulse. */
  update(dt: number): void {
    if (this.padTex) this.padTex.offset.y = (this.padTex.offset.y - dt * 1.6) % 1;
    if (this.ringMat) {
      this.time += dt;
      this.ringMat.color.setScalar(0.85 + 0.2 * Math.sin(this.time * 4.2));
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
    for (const m of this.owned) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
  }
}
