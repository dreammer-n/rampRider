import * as THREE from 'three';
import type { BikeController, BikeControls } from '../bike/BikeController';
import type { Track } from '../track/TrackBuilder';
import { A_LAT } from '../track/rideModel';
import { BIKE } from '../bike/bikeConfig';

/**
 * Debug/test driver: follows the centreline at full throttle and lines the bike up with its velocity in the air.
 * Used by the automated screenshot/perf script and as the seed of the M3 track validator.
 */
const _to = new THREE.Vector3(), _fwd = new THREE.Vector3(), _v = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();

const noLane = () => 0;

export function autopilot(track: Track, bike: BikeController, frame: number, out: BikeControls, targetSpeed = 99, lane: (j: number) => number = noLane): BikeControls {
  _fwd.set(0, 0, 1).applyQuaternion(bike.currQuat);
  _right.set(-1, 0, 0).applyQuaternion(bike.currQuat);
  out.throttle = bike.speed < targetSpeed ? 1 : 0;
  out.brake = bike.speed > targetSpeed + 3 ? 1 : 0;
  if (bike.mode === 'air') {
    // pitch the nose to follow the velocity (clean landing); full-range angle (after a flip the bike may be
    // upside down) and a rate term so a spinning bike is caught like a player would, not overshot
    _v.copy(bike.velocity);
    const hv = Math.hypot(_v.x, _v.z) || 1;
    const want = Math.atan2(_v.y, hv);
    const along = (_fwd.x * _v.x + _fwd.z * _v.z) / hv;
    const have = Math.atan2(_fwd.y, along);
    const av = bike.body.angvel();
    const rateUp = av.x * _right.x + av.y * _right.y + av.z * _right.z;
    let d = want - have;
    // aim at where the rotation would stop with full counter-input (w²/2a, 80 % of the authority) plus a little lead
    d = Math.atan2(Math.sin(d), Math.cos(d)) - rateUp * Math.abs(rateUp) / (1.6 * BIKE.air.pitchAcc) - 0.08 * rateUp;
    out.throttle = d < -0.05 ? 1 : 0;
    out.brake = d > 0.05 ? 1 : 0;
    // yaw: line the heading up with the velocity (+ = nose left of it); STEER + yaws right
    const yawErr = Math.atan2(_v.z * _fwd.x - _v.x * _fwd.z, (_v.x * _fwd.x + _v.z * _fwd.z));
    _up.set(0, 1, 0).applyQuaternion(bike.currQuat);
    const wy = av.x * _up.x + av.y * _up.y + av.z * _up.z;
    const e = yawErr + wy * Math.abs(wy) / (1.6 * BIKE.air.yawAcc) + 0.08 * wy;
    out.steer = bike.airTime < 0.25 ? 0 : e > 0.08 ? 1 : e < -0.08 ? -1 : 0; // only in real air, not crest hops
    return out;
  }
  // brake for corners like a player: the corner speed limit within the next ~60 m, reached with ~9 m/s² of braking
  const v = bike.speed;
  for (let i = frame; i < Math.min(track.frames.length - 5, frame + 120); i += 4) {
    const a = track.frames[i], b = track.frames[i + 4];
    if (track.gapFrames.has(i)) continue;
    const k = Math.abs(a.fwd.x * b.fwd.z - a.fwd.z * b.fwd.x) / Math.max(0.1, b.s - a.s);
    if (k < 1e-3) continue;
    const bank = Math.abs(Math.asin(THREE.MathUtils.clamp(b.right.y, -1, 1)));
    const vReq = Math.sqrt((0.8 * A_LAT / Math.cos(bank) + 9.81 * 1.6 * Math.tan(bank)) / k);
    const dist = a.s - track.frames[frame].s;
    if (v * v - vReq * vReq > 2 * 9 * dist) { out.throttle = 0; out.brake = 1; break; }
  }
  // following a planned lane (obstacle sections): a short look-ahead, or it cuts the chicane corners
  const ahead = Math.round(lane === noLane ? 10 + Math.max(0, bike.speed) * 0.9 : 6 + Math.max(0, bike.speed) * 0.4);
  const ja = Math.min(track.frames.length - 1, frame + ahead), f = track.frames[ja];
  _to.subVectors(f.pos, bike.currPos).addScaledVector(f.right, lane(ja));
  const side = _to.dot(_right), fwd = _to.dot(_fwd);
  out.steer = THREE.MathUtils.clamp(Math.atan2(side, Math.max(1, fwd)) * 3, -1, 1);
  return out;
}
