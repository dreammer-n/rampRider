import * as THREE from 'three';
import { rotWorld } from './boneMath';
import { RIDER } from './riderConfig';

/**
 * Landing / bump / acceleration absorption with real seat contact: a procedural layer on top of the blended ride poses,
 * applied before the limb IK (feet stay on the pegs, hands on the grips: knees, hips and elbows bend by themselves).
 *
 * Pelvis height channel (m, along the bike's up axis, measured from where the glutes touch the seat in the current pose):
 * - y = pelvis height above seat contact (state). Seated poses have contact height 0, ride_stand / superman ~0.24 m.
 * - Inertia: the body does not follow the bike's up/down acceleration instantly. absorb.inertia × the bike's
 *   acceleration along its up axis (ground only: touchdowns, bumps, crests, compressions) acts as a pseudo-force, so on
 *   a touchdown the pelvis keeps moving down while the legs (and then the seat) stop it.
 * - Legs: critically damped spring toward the target pose's height (minus a fold proportional to the suspension
 *   compression beyond sag). Going DOWN the legs only let go at up to
 *   seat.dropAcc and brake (at most seat.legBrake) anything faster than the sit speed (seat.maxSitSpeed, raised by
 *   seat.sitPerImpact × the landing impact for ~0.6 s): when the target is seated (stand → sit, a seated landing) they
 *   do not brake near the seat, so the glutes come down onto it, harder after bigger landings.
 * - Seat foam: a stiff spring-damper (seat.freq / seat.zeta), push only, with a hard base at seat.foam metres of
 *   compression. It stops the pelvis within ~20 ms: that deceleration is what the glute / chest springs feel (they react
 *   to the measured bone acceleration; there is no separate jiggle trigger). A light foam lets her bounce a little.
 * - Spine flex forward proportional to the legs' drop below the target (soft-limited to maxDrop), torso pitch from the
 *   longitudinal acceleration (brake → forward), head stabilised (gaze level, no whip; slow ramps followed).
 * Fixed sub-steps (RIDER.subHz): identical at 30 / 60 / 120 fps.
 */
const _axis = new THREE.Vector3(), _q = new THREE.Quaternion(), _rq = new THREE.Quaternion();
const _s = new THREE.Vector3(), _p = new THREE.Vector3();

export interface AbsorbBones { pelvis: THREE.Bone; spine: THREE.Bone; chest: THREE.Bone; head: THREE.Bone; root: THREE.Object3D; }

export class Absorb {
  y = 0;             // m, pelvis height above seat contact (state; < 0 = foam compressed)
  yVel = 0;
  pitch = 0;         // rad, torso pitch from acceleration (+ = forward)
  pitchVel = 0;
  shown = 0;         // m, legs' drop below the target height (+ = down, soft-limited), drives the flex; for graphs
  flex = 0;          // rad, total spine flex applied
  seatComp = 0;      // m, seat foam compression (for graphs)
  seatHit = 0;       // m/s, last contact speed with the seat (for graphs / debug)
  /** m/s², sudden part of the seat's push on the glutes this frame (foam push minus its slow average): the seat acts
   *  directly on the glute tissue, so the glute springs take it as an input (springs.ts). */
  seatKick = 0;
  private seatAvg = 0;
  private lift = 0;          // m, pelvis offset applied to the posed skeleton this frame (posed height − y)
  private comp = 0;          // m, suspension compression beyond sag (input)
  private accel = 0;         // m/s², longitudinal (input)
  private bikePitch = 0;     // rad (input)
  private accUp = 0;         // m/s², bike acceleration along its up axis while on the ground (input)
  private gapTarget = 0;     // m, seat-contact height of the target pose blend (input)
  private gapPosed = 0;      // m, seat-contact height of the eased (displayed) pose blend (input)
  private pitchSlow = 0;
  private headPitch = 0;
  private first = true;
  private wasOn = true;
  private impact = 0;        // m/s, last landing impact (raises the allowed seat-contact speed for a moment)
  private sinceLand = 9;     // s

  /** Per-frame inputs from the bike. */
  setInput(compressionBeyondSag: number, accelLong: number, bikePitch: number, accelUp: number): void {
    this.comp = Math.max(0, compressionBeyondSag);
    this.accUp = accelUp;
    this.accel = accelLong;
    this.bikePitch = bikePitch;
  }

  /** Per-frame inputs from the pose blend: seat-contact height of the target and of the displayed pose (m). */
  setPoseHeights(target: number, posed: number): void {
    this.gapTarget = target;
    this.gapPosed = posed;
  }

  /** Touchdown with `impact` m/s into the surface (the body's motion itself comes from accelUp). */
  land(impact: number): void {
    this.impact = impact;
    this.sinceLand = 0;
  }

  reset(): void {
    this.impact = 0; this.sinceLand = 9;
    this.yVel = this.pitch = this.pitchVel = this.shown = this.flex = this.headPitch = this.lift = this.seatComp = this.seatHit = this.seatKick = this.seatAvg = 0;
    this.y = this.gapTarget;
    this.first = true;
  }

  update(dt: number): void {
    if (this.first) { this.pitchSlow = this.bikePitch; this.y = this.gapTarget; this.first = false; }
    if (dt <= 0) return;
    const A = RIDER.absorb, S = RIDER.seat;
    const w = 4.7 / A.recovery, wp = 4.7 / A.pitchRecovery;
    const ws = 2 * Math.PI * S.freq, cs = 2 * S.zeta * ws;
    const yT = this.gapTarget - A.compGain * this.comp * A.strength;
    const seated = this.gapTarget < S.seatedBelow;
    // harder landings end in a harder sit-down (the legs can't brake all of it); back to normal within ~0.6 s
    this.sinceLand += dt;
    const sitSpeed = S.maxSitSpeed + S.sitPerImpact * this.impact * Math.exp(-this.sinceLand / 0.6);
    const push = -A.inertia * A.strength * this.accUp;                     // pseudo-force in the bike's frame
    const pt = THREE.MathUtils.clamp(-this.accel * A.accelPitch, -A.accelPitchMax, A.accelPitchMax) * A.strength;
    const n = Math.max(1, Math.ceil(dt * RIDER.subHz - 1e-6)), h = dt / n;
    let foamSum = 0;
    for (let i = 0; i < n; i++) {
      const e = yT - this.y;
      let a: number;
      if (e >= 0) a = Math.min(S.legBrake, w * w * e - 2 * w * this.yVel);  // below target: legs push up (critical, force-limited)
      else {
        // above target: let down at up to dropAcc; near a seated target no braking (she sits down onto the seat),
        // but never faster than maxSitSpeed (the legs brake big landings first)
        // moving up away from the pose (rebound, kick from the bike): knee grip + arms hold her down hard
        if (this.yVel > 0) a = Math.max(-S.legBrake, w * w * e - 2 * w * this.yVel);
        else a = Math.max(-S.dropAcc, w * w * e - (seated ? 0 : 2 * w * this.yVel));
        if (this.yVel < -sitSpeed) a = Math.max(a, Math.min(S.legBrake, 2 * w * (-sitSpeed - this.yVel)));
      }
      a += push;
      if (this.y < 0) {
        if (!this.wasOn) { this.seatHit = -this.yVel; this.wasOn = true; }
        const fa = Math.max(0, -ws * ws * this.y - cs * this.yVel);          // foam pushes, never pulls
        a += fa; foamSum += fa;
      } else if (this.y > 0.004) this.wasOn = false;
      this.yVel += a * h;
      this.y += this.yVel * h;
      if (this.y < -S.foam) { this.y = -S.foam; if (this.yVel < 0) this.yVel = 0; } // seat base
      this.pitchVel += (wp * wp * (pt - this.pitch) - 2 * wp * this.pitchVel) * h;
      this.pitch += this.pitchVel * h;
    }
    this.seatComp = Math.max(0, -this.y);
    const foam = foamSum / n;
    this.seatKick = Math.max(0, foam - this.seatAvg);                        // vs the average BEFORE this frame (fps-independent)
    this.seatAvg += (foam - this.seatAvg) * (1 - Math.exp(-dt / 0.3));
    this.lift = this.gapPosed - this.y;
    // pelvis below the displayed pose (legs folding, sitting down hard, foam compression), soft limit for the flex
    const d = this.gapPosed - this.y;
    this.shown = d > 0 ? A.maxDrop * Math.tanh(d / A.maxDrop) : Math.max(d, -0.02);
    this.flex = A.flexPerM * this.shown + this.pitch;
    // fast part of the bike's pitch (dives, kicks on landing) for the head; slow part (ramps) is followed
    this.pitchSlow += (this.bikePitch - this.pitchSlow) * (1 - Math.exp(-A.headStabRate * dt));
    this.headPitch = this.bikePitch - this.pitchSlow;
  }

  /**
   * Apply to the posed skeleton (after applyPose, before IK). Rider root space = bike lean-pivot space:
   * +Y up, +Z forward, +X left; a positive rotation about +X tips the torso forward.
   */
  apply(b: AbsorbBones): void {
    const A = RIDER.absorb;
    if (Math.abs(this.lift) < 1e-5 && Math.abs(this.flex) < 1e-5 && Math.abs(this.headPitch) < 1e-5) return;
    b.pelvis.position.y -= this.lift;
    b.pelvis.position.z -= Math.max(0, this.shown) * 0.25; // hips go back a little as the legs fold
    b.pelvis.updateMatrixWorld(true);
    b.root.matrixWorld.decompose(_p, _rq, _s);
    _axis.set(1, 0, 0).applyQuaternion(_rq);
    if (this.flex !== 0) {
      rotWorld(b.spine, _q.setFromAxisAngle(_axis, this.flex * 0.45));
      rotWorld(b.chest, _q.setFromAxisAngle(_axis, this.flex * 0.55));
    }
    // head: cancel the flex and the fast bike pitch (nose-down pitch = negative bikePitch = +X rotation of the body)
    const head = -A.headStab * (this.flex - this.headPitch);
    if (head !== 0) rotWorld(b.head, _q.setFromAxisAngle(_axis, head));
  }
}
