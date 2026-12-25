import * as THREE from 'three';
import { RAPIER, type PhysicsWorld } from '../physics/world';
import { BIKE } from './bikeConfig';

/**
 * Wheel-first landings always ride on (user rule, 2026-12-25): whatever the angle, if a wheel reaches the road before the
 * rider does, the bike swings down onto both wheels, along the way it was flying, and keeps riding. Only a landing on the
 * rider (head or chest first) is left to the crash rules.
 *
 * While it is active this replaces the suspension: the lowest wheel stays on the road and the bike turns about it. A bad
 * landing costs a little speed, so a clean one is still the better one.
 */
const R = {
  from: THREE.MathUtils.degToRad(40),   // off the surface: beyond this the suspension and the rider's balance can't do it
  gain: 11, min: 2.5, max: 9,           // rad/s per rad still to go, slowest, fastest
  done: THREE.MathUtils.degToRad(4),
  lose: 0.25,                           // share of the speed lost at `loseAt` or worse
  loseAt: THREE.MathUtils.degToRad(120),
};
/** Rider's head and chest in the air (bike space): height, forward, radius. */
const RIDER = [[1.75, 0.2, 0.12], [1.5, 0.03, 0.14]] as const;
export const COS_RIGHT = Math.cos(R.from);

const _c = new THREE.Vector3(), _hn = new THREE.Vector3(), _hp = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3();
const _f = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _m = new THREE.Matrix4(), _axis = new THREE.Vector3();

export class Righting {
  active = false;
  /** Surface normal under the bike. */
  readonly n = new THREE.Vector3(0, 1, 0);
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(private physics: PhysicsWorld, private body: RAPIER.RigidBody) {}

  private cast(o: THREE.Vector3, d: THREE.Vector3, len: number): boolean {
    this.ray.origin = { x: o.x, y: o.y, z: o.z };
    this.ray.dir = { x: d.x, y: d.y, z: d.z };
    const h = this.physics.world.castRayAndGetNormal(this.ray, len, true, undefined, this.physics.trackOnly, undefined, this.body);
    if (!h) return false;
    _hn.set(h.normal.x, h.normal.y, h.normal.z);
    _hp.copy(o).addScaledVector(d, h.timeOfImpact);
    return true;
  }

  /**
   * In the air: does a wheel (its whole rim, not just the suspension's ray) reach the road during this step, ahead of the
   * rider? Leaves the road's normal in `n`.
   */
  wheelFirst(pos: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3, w: THREE.Vector3, com: THREE.Vector3, dt: number): boolean {
    for (const wh of BIKE.wheels) {
      _c.set(0, wh.restY, wh.z).applyQuaternion(q).add(pos);
      _d.subVectors(_c, com); _f.copy(w).cross(_d).add(v);                       // speed of the hub
      _c.y += 0.7;
      if (!this.cast(_c, _d.set(0, -1, 0), 0.7 + wh.radius * 2 + Math.max(0, -_f.y) * dt)) continue;
      _c.y -= 0.7;
      if (_hn.y < 0.35) continue;                                                // a wall or the front of a landing
      const gap = _d.subVectors(_c, _hp).dot(_hn) - wh.radius;
      if (gap < -wh.radius || gap > Math.max(0, -_f.dot(_hn)) * dt + 0.01) continue;   // under the road / not there yet
      let rider = Infinity, wheel = Infinity;
      for (const [y, z, r] of RIDER) rider = Math.min(rider, _d.set(0, y, z).applyQuaternion(q).add(pos).sub(_hp).dot(_hn) - r);
      for (const o of BIKE.wheels) wheel = Math.min(wheel, _d.set(0, o.restY, o.z).applyQuaternion(q).add(pos).sub(_hp).dot(_hn) - o.radius);
      if (rider < wheel) return false;
      this.n.copy(_hn);
      return true;
    }
    return false;
  }

  /** Take over from a touchdown on a surface with normal `n`, coming in at `v`. */
  start(n: THREE.Vector3, v: THREE.Vector3, q: THREE.Quaternion): void {
    this.active = true;
    this.n.copy(n);
    const off = Math.acos(THREE.MathUtils.clamp(_up.set(0, 1, 0).applyQuaternion(q).dot(n), -1, 1));
    const keep = 1 - R.lose * THREE.MathUtils.clamp((off - R.from) / (R.loseAt - R.from), 0, 1);
    _d.copy(v).addScaledVector(n, -v.dot(n)).multiplyScalar(keep);
    this.body.setLinvel({ x: _d.x, y: _d.y, z: _d.z }, true);
  }

  /** One step (before physics.step()). `com` = centre of mass. Returns false when the bike is on its wheels or left the road. */
  step(q: THREE.Quaternion, com: THREE.Vector3, dt: number): boolean {
    const n = this.n;
    _c.copy(com).addScaledVector(n, 0.5);
    if (!this.cast(_c, _d.copy(n).negate(), 3.5)) return this.active = false;
    if (_hn.dot(n) > 0.6) n.lerp(_hn, 0.5).normalize();
    const lv = this.body.linvel();
    _d.set(lv.x, lv.y, lv.z).addScaledVector(n, -(lv.x * n.x + lv.y * n.y + lv.z * n.z));
    const speed = _d.length();
    // where it should point: the way it moves (or backwards, if it came down that way round)
    _f.set(0, 0, 1).applyQuaternion(q);
    if (speed > 3) {
      const back = _f.dot(_d) < 0 && _up.set(0, 1, 0).applyQuaternion(q).dot(n) > 0.3 ? -1 : 1;
      _f.copy(_d).multiplyScalar(back / speed);
    } else {
      if (Math.abs(_f.dot(n)) > 0.9) _f.set(0, _f.dot(n) < 0 ? 1 : -1, 0).applyQuaternion(q);   // nose straight down / up
      _f.addScaledVector(n, -_f.dot(n)).normalize();
    }
    _l.crossVectors(n, _f);
    _q.setFromRotationMatrix(_m.makeBasis(_l, n, _f));
    _dq.copy(q).invert().premultiply(_q);
    if (_dq.w < 0) _dq.set(-_dq.x, -_dq.y, -_dq.z, -_dq.w);
    const a = 2 * Math.acos(Math.min(1, _dq.w)), s = Math.sqrt(Math.max(0, 1 - _dq.w * _dq.w));
    if (a < R.done || s < 1e-4) { this.active = false; this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); return false; }
    _axis.set(_dq.x / s, _dq.y / s, _dq.z / s);
    const rate = Math.min(a / dt, THREE.MathUtils.clamp(a * R.gain, R.min, R.max));
    this.body.setAngvel({ x: _axis.x * rate, y: _axis.y * rate, z: _axis.z * rate }, true);
    // the lowest wheel stays on the road: height of the centre of mass for the bike's next attitude
    _q.setFromAxisAngle(_axis, rate * dt).multiply(q);
    let low = Infinity;
    for (const wh of BIKE.wheels) low = Math.min(low, _c.set(0, wh.restY - BIKE.comY, wh.z - BIKE.comZ).applyQuaternion(_q).dot(n) - wh.radius);
    const have = _c.subVectors(com, _hp).dot(n);
    const vn = THREE.MathUtils.clamp((-low - have) / dt, -12, 12);
    this.body.setLinvel({ x: _d.x + n.x * vn, y: _d.y + n.y * vn + 9.81 * BIKE.gravityScale * dt, z: _d.z + n.z * vn }, true);
    return true;
  }
}
