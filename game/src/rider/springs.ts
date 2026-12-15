import * as THREE from 'three';
import { rotWorld, wpos, wquat } from './boneMath';
import { RIDER, type SpringGroup } from './riderConfig';
import type { RiderRig } from './RiderRig';

/**
 * Spring bones: soft tissue (chest_soft_L/R, glute_soft_L/R) and the ponytail (hair_tail_1/2).
 *
 * Each spring is a damped oscillator on the offset `o` of the bone's tail from its animated tail position T:
 *   o'' = −ω²·o − 2ζω·o' − a_T (+ gravity change vs the bind frame) (+ air drag / flutter for the hair)
 * a_T is the measured acceleration of the animated tail (bike landings, bumps, the absorb layer, the ragdoll), clamped.
 * Values come from riderConfig.ts (they override the GLB's spring_* properties). Fixed sub-steps at RIDER.subHz make the
 * motion independent of the frame rate; past the max offset the outward velocity is removed (a firm stop, no bounce).
 * Hair is pushed out of the spring_collide bones' rd_* colliders (+ pad), never further out than the animated pose.
 *
 * Tail lengths come from the data: the child bone's head when there is one, otherwise the extent of the skinned
 * vertices that the bone owns.
 */
const GRAV = new THREE.Vector3(0, -9.81, 0);

interface Col { bone: THREE.Bone; a: THREE.Vector3; b: THREE.Vector3; r: number; rr: number; seg: boolean; }
export interface Spring {
  bone: THREE.Bone; group: SpringGroup; len: number; cols: Col[];
  o: THREE.Vector3; ov: THREE.Vector3;            // offset from the animated tail and its velocity
  tPrev: THREE.Vector3; vPrev: THREE.Vector3;     // animated tail position / velocity last frame
  aF: THREE.Vector3;                              // low-passed tail acceleration
  frames: number; offset: number;                 // frames since reset; |o| (m) for graphs
}

const _head = new THREE.Vector3(), _T = new THREE.Vector3(), _vT = new THREE.Vector3(), _aT = new THREE.Vector3(), _gx = new THREE.Vector3();
const _a = new THREE.Vector3(), _p = new THREE.Vector3(), _cp = new THREE.Vector3(), _cp2 = new THREE.Vector3(), _wind = new THREE.Vector3();
const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _rq = new THREE.Quaternion();
const _seg = new THREE.Line3();
const _up = new THREE.Vector3();

export function tailLength(rig: RiderRig, bone: THREE.Bone): number {
  const child = bone.children.find((c) => (c as THREE.Bone).isBone);
  if (child) return child.position.length();
  // extent along +Y of the vertices this bone dominates, in bind space
  let best = 0;
  rig.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || /_LOD1/.test(m.name)) return;
    const ji = m.skeleton.bones.indexOf(bone);
    if (ji < 0) return;
    const pos = m.geometry.attributes.position, sk = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    const toBone = new THREE.Matrix4().multiplyMatrices(m.skeleton.boneInverses[ji], m.bindMatrix);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (sk.getComponent(i, k) === ji) w = sw.getComponent(i, k);
      if (w < 0.5) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(toBone);
      if (v.y > best) best = v.y;
    }
  });
  return best > 0.01 ? best : 0.08;
}

const groupOf = (name: string): SpringGroup => (/^hair/.test(name) ? 'hair' : /^chest/.test(name) ? 'chest' : 'glute');

export class SpringBones {
  readonly list: Spring[] = [];
  /** Largest soft-tissue / hair offset this frame (cm), for the debug graphs. */
  softCm = 0;
  hairCm = 0;
  private resetPending = true;
  private time = 0;

  constructor(private rig: RiderRig) {
    for (const b of rig.boneList) {
      const u = b.userData;
      if (u.spring_stiffness === undefined) continue; // the GLB marks spring bones; the values come from RIDER
      const cols: Col[] = ((u.spring_collide as string[] | undefined) ?? []).map((n) => {
        const cb = rig.bones[n], cu = cb.userData;
        return { bone: cb, a: new THREE.Vector3(), b: new THREE.Vector3(), r: cu.rd_radius ?? 0.05, rr: 0, seg: cu.rd_shape !== 'sphere' };
      });
      this.list.push({
        bone: b, group: groupOf(b.name), len: tailLength(rig, b), cols,
        o: new THREE.Vector3(), ov: new THREE.Vector3(), tPrev: new THREE.Vector3(), vPrev: new THREE.Vector3(), aF: new THREE.Vector3(), frames: 0, offset: 0,
      });
    }
  }

  reset(): void { this.resetPending = true; }

  /** Collider of a bone in world space (capsule segment or sphere centre). */
  private updateCol(c: Col): void {
    const u = c.bone.userData, ctr = u.rd_center ?? [0, 0, 0];
    if (!c.seg) { c.a.set(ctr[0], ctr[1], ctr[2]).applyMatrix4(c.bone.matrixWorld); return; }
    const h = (u.rd_length ?? 0) / 2;
    c.a.set(ctr[0], ctr[1] - h, ctr[2]).applyMatrix4(c.bone.matrixWorld);
    c.b.set(ctr[0], ctr[1] + h, ctr[2]).applyMatrix4(c.bone.matrixWorld);
  }

  private closest(c: Col, p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    if (!c.seg) return out.copy(c.a);
    return _seg.set(c.a, c.b).closestPointToPoint(p, true, out);
  }

  /** Advance by `dt` seconds of simulated time (0 = paused). Call with the bones posed and matrices current. */
  update(dt: number): void {
    const reset = this.resetPending;
    this.resetPending = false;
    this.softCm = this.hairCm = 0;
    if (dt <= 0 && !reset) return;
    // gravity relative to the bind frame: the baked poses already contain the resting sag
    wquat(this.rig.root, _rq);
    _gx.copy(GRAV).applyQuaternion(_rq).negate().add(GRAV);
    // seat contact pushes straight on the glute tissue (rider-root up axis)
    const kick = this.rig.absorb.seatKick * RIDER.seat.tissueGain;
    _up.set(0, 1, 0).applyQuaternion(_rq);
    const n = Math.max(1, Math.ceil(dt * RIDER.subHz - 1e-6)), h = dt / n;
    this.time += dt;

    for (const S of this.list) {
      const b = S.bone;
      _T.set(0, S.len, 0).applyMatrix4(b.matrixWorld);
      if (reset || dt <= 0 || S.tPrev.distanceToSquared(_T) > 4) {
        S.o.set(0, 0, 0); S.ov.set(0, 0, 0); S.tPrev.copy(_T); S.vPrev.set(0, 0, 0); S.aF.set(0, 0, 0); S.frames = 0; S.offset = 0;
        continue;
      }
      const hair = S.group === 'hair';
      const P = RIDER[S.group];
      const w = 2 * Math.PI * P.freq, c = 2 * P.zeta * w, k = w * w, max = P.maxCm / 100;
      // measured acceleration of the animated tail (needs two frames of history). Low-passed (the rendered pose is
      // interpolated between 60 Hz physics steps, so the raw estimate spikes at high frame rates), then clamped.
      _vT.subVectors(_T, S.tPrev).divideScalar(dt);
      if (S.frames >= 1) {
        _aT.subVectors(_vT, S.vPrev).divideScalar(dt);
        S.aF.lerp(_aT, 1 - Math.exp(-dt / (hair ? RIDER.hairAccelFilter : RIDER.accelFilter)));
        _aT.copy(S.aF);
        const lim = hair ? RIDER.hairAccelClamp : RIDER.softAccelClamp;
        if (_aT.lengthSq() > lim * lim) _aT.setLength(lim);
        if (!hair) _aT.multiplyScalar(RIDER.softGain);
      } else _aT.set(0, 0, 0);
      S.frames++;
      S.tPrev.copy(_T); S.vPrev.copy(_vT);
      // external acceleration on the particle in the tail's moving frame
      _a.copy(_gx).sub(_aT);
      if (S.group === 'glute' && kick > 0) _a.addScaledVector(_up, kick);
      if (hair) {
        // air drag on the tip (still air: relative wind = −velocity) + speed-scaled flutter
        const sp = _vT.length();
        _wind.copy(_vT).multiplyScalar(-RIDER.hairWind);
        _a.add(_wind);
        const fl = RIDER.hairFlutter * sp / 10, t = this.time;
        _a.x += fl * Math.sin(t * 13.1 + 0.7) * 0.6; _a.y += fl * Math.sin(t * 9.7) ; _a.z += fl * Math.sin(t * 7.3 + 1.9) * 0.6;
      }
      // hair: colliders (neck / chest / head) once per frame; the allowed radius never exceeds the animated pose's
      if (hair) for (const col of S.cols) { this.updateCol(col); col.rr = Math.min(col.r + RIDER.hairPad, _T.distanceTo(this.closest(col, _T, _cp2))); }
      for (let i = 0; i < n; i++) {
        // semi-implicit Euler: stable for ω·h ≪ 2 (ω ≤ 2π·10 at 240 Hz → 0.26)
        S.ov.x += (_a.x - k * S.o.x - c * S.ov.x) * h;
        S.ov.y += (_a.y - k * S.o.y - c * S.ov.y) * h;
        S.ov.z += (_a.z - k * S.o.z - c * S.ov.z) * h;
        if (hair) S.ov.addScaledVector(S.ov, -RIDER.hairWind * h);
        S.o.addScaledVector(S.ov, h);
        const len = S.o.length();
        if (len > max) {
          // firm stop: clamp, and remove the outward velocity (no bounce back)
          S.o.multiplyScalar(max / len);
          const vr = S.ov.dot(S.o) / max;
          if (vr > 0) S.ov.addScaledVector(S.o, -vr / max);
        }
        if (hair) {
          // push the tip out of the colliders and remove the velocity into them (inelastic contact)
          for (const col of S.cols) {
            _p.copy(_T).add(S.o);
            this.closest(col, _p, _cp);
            const d = _p.distanceTo(_cp);
            if (d < col.rr && d > 1e-6) {
              _wind.subVectors(_p, _cp).divideScalar(d); // contact normal
              _p.copy(_cp).addScaledVector(_wind, col.rr);
              S.o.subVectors(_p, _T);
              const vn = S.ov.dot(_wind);
              if (vn < 0) S.ov.addScaledVector(_wind, -vn);
            }
          }
        }
      }
      S.offset = S.o.length();
      if (hair) this.hairCm = Math.max(this.hairCm, S.offset * 100);
      else this.softCm = Math.max(this.softCm, S.offset * 100);
      wpos(b, _head);
      _d1.subVectors(_T, _head).normalize();
      _d2.copy(_T).add(S.o).sub(_head).normalize();
      rotWorld(b, _q.setFromUnitVectors(_d1, _d2));
    }
  }
}
