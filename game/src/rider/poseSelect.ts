import * as THREE from 'three';
import type { BikeController, BikeControls } from '../bike/BikeController';
import { P, POSES } from './RiderRig';

/**
 * Picks target pose weights from the bike state (TECH_PLAN: "pose clips blended manually per frame by gameplay state").
 * Ground: sit, tuck forward at speed or when pulling away, stand on the run-up to a ramp, lean back when braking or
 * landing, lean into turns, wheelie. Air: stand, leaning with the flip input; stunt poses (superman, no-hander) blend in
 * with the weight Stunts.ts gives them.
 */
const target = new Float32Array(POSES.length);
const _fwd = new THREE.Vector3();

export interface PoseContext {
  bike: BikeController; controls: BikeControls; lean: number; sinceLanding: number;
  /** stunt pose (index into POSES, −1 = none) and its blend weight (Stunts.ts eases it) */
  stuntPose: number; stuntW: number;
}

export function selectPose(c: PoseContext): Float32Array {
  const { bike, controls } = c;
  target.fill(0);
  const v = bike.speed;

  if (bike.mode === 'air') {
    const pitchIn = controls.brake - controls.throttle; // + = nose up
    target[P.ride_stand] = 1;
    if (pitchIn > 0) target[P.ride_lean_back] = 0.8;
    if (pitchIn < 0) target[P.ride_lean_forward] = 0.8;
    if (c.stuntPose >= 0 && c.stuntW > 0) {
      for (let i = 0; i < target.length; i++) target[i] *= 1 - c.stuntW;
      target[c.stuntPose] += c.stuntW;
    }
    return target;
  }

  if (bike.wheelie) { target[P.ride_wheelie] = 1; return target; }

  // turning: lean pose follows the cosmetic lean (0.6 rad ≈ full pose)
  const leanFrac = THREE.MathUtils.clamp(c.lean / 0.6, -1, 1);
  if (leanFrac > 0) target[P.ride_lean_right] = leanFrac; else target[P.ride_lean_left] = -leanFrac;
  const upright = 1 - Math.abs(leanFrac);

  // run-up to a ramp: the bike is pitched nose-up at speed → stand on the pegs
  _fwd.set(0, 0, 1).applyQuaternion(bike.currQuat);
  const climbing = _fwd.y > 0.12 && v > 10;
  if (controls.brake > 0 && v > 5) target[P.ride_lean_back] = upright * 0.8;
  else if (climbing) target[P.ride_stand] = upright;
  else if (v > 24 || (controls.throttle > 0 && v < 8)) target[P.ride_lean_forward] = upright;
  else target[P.ride_sit] = upright;

  let sum = 0;
  for (let i = 0; i < target.length; i++) sum += target[i];
  if (sum < 1e-3) target[P.ride_sit] = 1;
  return target;
}
