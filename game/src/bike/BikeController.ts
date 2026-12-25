import * as THREE from 'three';
import { RAPIER, Layer, RIDER_ALL, groups, type PhysicsWorld } from '../physics/world';
import { BIKE, type Surface } from './bikeConfig';
import { COS_RIGHT, Righting } from './righting';

export { BIKE };

/**
 * Arcade raycast bike (TECH_PLAN: "custom arcade raycast vehicle, not a full rigid-body bike"), tuned as a grounded,
 * weighty arcade: real suspension, tyre grip and weight transfer; flips only off big ramps. All values: bikeConfig.ts.
 *
 * One Rapier rigid body (frame capsule; wheel discs, bars and pegs are added when crashed); origin = bike root (ground
 * level between the wheels, forward +Z, up +Y, right −X). Per fixed step:
 * - suspension: one ray per wheel along the bike's up axis → progressive spring, separate compression / rebound
 *   damping, bump stop, inelastic stop at full compression (no ricochet). Forces act at the suspension tops; the tyre
 *   forces act at the contact patches below the centre of mass, so braking dives the fork and throttle squats the rear;
 * - tyres: slip angle → lateral grip curve, longitudinal wheelspin / lock-up, friction circle, per-surface grip;
 * - steering sets a yaw-rate demand limited by the available grip; the rider balances the body perpendicular to the
 *   surface (the visible lean is cosmetic, see BikeVisual); a bike that tips over is put back on its wheels;
 * - air: no inherited pitch spin from crests, no auto-levelling; control ramps in with air time and launch speed;
 * - a landing on a wheel at any angle rides on (righting.ts).
 * Crashed: a free compound body (frame, wheel discs, bars, pegs) that slides with scraping friction.
 */

export type BikeMode = 'ground' | 'air' | 'crashed';

export interface WheelState {
  contact: boolean;
  compression: number;    // m, 0..travel
  prevCompression: number;
  prevRaw: number;        // unclamped stroke last step (m)
  compVel: number;        // m/s, + = compressing
  load: number;           // N, suspension force (= tyre normal load)
  point: THREE.Vector3;
  normal: THREE.Vector3;
  slip: number;           // rad, slip angle
  wheelspin: boolean;
  locked: boolean;
  spin: number;           // accumulated angle (rad)
  spinRate: number;
}

export interface BikeControls { throttle: number; brake: number; steer: number; }

// scratch objects (no per-step allocation)
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3(), _up = new THREE.Vector3(), _right = new THREE.Vector3();
const _n = new THREE.Vector3(), _fG = new THREE.Vector3(), _rG = new THREE.Vector3();
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _tmp = new THREE.Vector3(), _anchor = new THREE.Vector3();
const _pos = new THREE.Vector3(), _com = new THREE.Vector3(), _r = new THREE.Vector3(), _vp = new THREE.Vector3();
const _h = new THREE.Vector3(), _l = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _imp = { x: 0, y: 0, z: 0 }, _pt = { x: 0, y: 0, z: 0 };
const WORLD_UP = new THREE.Vector3(0, 1, 0);

/** Lateral grip vs slip angle: rises to 1 at slipPeak, falls to slideFactor at 3 × slipPeak. */
function latCurve(a: number): number {
  const T = BIKE.tyre, x = a / T.slipPeak;
  if (x <= 1) return x * (2 - x);
  return 1 - (1 - T.slideFactor) * Math.min(1, (x - 1) / 2);
}

export class BikeController {
  readonly body: RAPIER.RigidBody;
  readonly wheels: WheelState[];
  mode: BikeMode = 'ground';
  steer = 0;             // smoothed -1..1
  steerRateMul = 1;      // steering response (settings: sensitivity above 1 answers faster)
  steerAngle = 0;        // rad, for the fork visual
  yawRate = 0;           // rad/s actual yaw rate about the ground normal (+ = right)
  speed = 0;             // m/s along the ground forward axis (signed)
  accelLong = 0;         // m/s², filtered longitudinal acceleration (+ = speeding up)
  surfaceRoll = 0;       // rad, how far the ground normal tilts right of vertical
  rollAngle = 0;         // rad, roll of the body off the surface (world horizontal in the air), pitch excluded
  airTime = 0;
  airControl = 0;        // 0..1 current air control authority
  launchSpeed = 0;       // m/s at take-off
  wheelie = false;
  crashTimer = 0;        // seconds spent upside down / stuck on its side (crash rule)
  lastLandingImpact = 0; // m/s into the surface at the last touchdown
  lastLandingUpDot = 1;  // cos of the angle between the bike's up axis and the surface normal at touchdown
  bottomOut = 0;         // m/s killed by the inelastic stop at full compression this step
  impactDv = 0;          // velocity change caused by collisions during the last step (m/s)
  readonly scrape = { active: false, x: 0, y: 0, z: 0, speed: 0 }; // crashed bike sliding (sparks / sound hook)
  surface: Surface = 'concrete';
  /** Surface under the bike (set by main from the track). */
  surfaceAt: (() => Surface) | null = null;
  onLand: ((impact: number) => void) | null = null;

  // interpolation
  readonly prevPos = new THREE.Vector3();
  readonly currPos = new THREE.Vector3();
  readonly prevQuat = new THREE.Quaternion();
  readonly currQuat = new THREE.Quaternion();

  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private groundNormal = new THREE.Vector3(0, 1, 0);
  private prevGroundN = new THREE.Vector3();
  private lastGroundN = new THREE.Vector3();
  private frame: RAPIER.Collider;
  /** Swinging down onto both wheels after a wheel-first landing at a bad angle. */
  private righting: Righting;
  get isRighting(): boolean { return this.righting.active; }
  private crashParts: RAPIER.Collider[] = [];
  private velAfterPre = new THREE.Vector3();
  private loopV = 0;            // m/s at the last step on a loop (0 = not on one)
  private prevVF = 0;
  private grp = groups(Layer.BIKE, Layer.TRACK | Layer.PROP | Layer.OBSTACLE | RIDER_ALL);
  /** Air control multiplier (stunt poses: the rider has let go, so less control). */
  airControlScale = 1;

  constructor(private physics: PhysicsWorld) {
    const W = physics.world;
    this.body = W.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setCanSleep(false));
    this.righting = new Righting(physics, this.body);
    this.setRidingMass();
    this.frame = W.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.27).setTranslation(0, 0.8, 0)
      .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })
      .setDensity(0).setFriction(0.4).setRestitution(0.05).setCollisionGroups(this.grp), this.body);
    // no hub colliders against the track while riding: the wheels are the suspension rays (a fixed hub shape reaches the
    // ground at full travel on nose-first landings and registered as a collision); the frame capsule catches walls and
    // rails. Wheel-sized bumpers touch only props and obstacles (cones are lower than the frame; barriers stop the wheel).
    for (const wh of BIKE.wheels) W.createCollider(RAPIER.ColliderDesc.ball(wh.radius * 0.92).setTranslation(0, wh.restY, wh.z)
      .setDensity(0).setFriction(0.3).setRestitution(0.05).setCollisionGroups(groups(Layer.BIKE, Layer.PROP | Layer.OBSTACLE)), this.body);
    this.wheels = BIKE.wheels.map(() => ({
      contact: false, compression: 0, prevCompression: 0, prevRaw: 0, compVel: 0, load: 0,
      point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), slip: 0, wheelspin: false, locked: false, spin: 0, spinRate: 0,
    }));
  }

  /** Riding mass / inertia / gravity from the config (also re-applied when the tuning panel changes them). */
  setRidingMass(): void {
    const I = BIKE.inertia;
    this.body.setGravityScale(BIKE.gravityScale, true);
    this.body.setAdditionalMassProperties(BIKE.mass, { x: 0, y: BIKE.comY, z: BIKE.comZ }, { x: I.pitch, y: I.yaw, z: I.roll }, { x: 0, y: 0, z: 0, w: 1 }, true);
  }

  /** Place the bike root at `pos` facing `fwd` on a surface with normal `up`, with forward speed `speed`. */
  teleport(pos: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3, speed = 0): void {
    _right.crossVectors(fwd, up).normalize();
    _tmp.copy(_right).negate(); // local +X = left
    _up.crossVectors(fwd, _tmp).normalize(); // re-orthogonalised up = fwd × left
    _m.makeBasis(_tmp, _up, fwd);
    _q.setFromRotationMatrix(_m);
    this.body.setTranslation({ x: pos.x, y: pos.y + 0.05, z: pos.z }, true);
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setLinvel({ x: fwd.x * speed, y: fwd.y * speed, z: fwd.z * speed }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const w of this.wheels) { w.compression = w.prevCompression = w.compVel = w.load = 0; w.contact = false; }
    // the terrain-rate feed-forward differentiates the ground normal: a stale one (e.g. from a crash site) would read as
    // a huge ground rotation on the first step and spin the bike off the spawn point
    this.groundNormal.copy(up); this.prevGroundN.copy(up); this.lastGroundN.copy(up);
    this.mode = 'ground';
    for (const c of this.crashParts) this.physics.world.removeCollider(c, false);
    this.crashParts.length = 0;
    this.frame.setFriction(0.4);
    this.setRidingMass();
    this.body.setAngularDamping(0);
    this.body.setLinearDamping(0);
    this.righting.active = false;
    this.impactDv = this.bottomOut = this.accelLong = 0;
    this.prevVF = speed;
    this.crashTimer = 0;
    this.airTime = 0;
    this.steer = 0;
    this.scrape.active = false;
    this.readPose();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
  }

  /** What the player holds right now, set each step by the game (null: the controls passed to preStep). */
  pedals: { throttle: number; brake: number } | null = null;
  /** 0..1 at every take-off: how much the bike lines itself up with its flight path (small ramps; 0 = none). */
  airAssist: (() => number) | null = null;
  /** Over a gap: how far (rad, + = to the right) the flight should turn to come down on the road; 0 = leave it alone. */
  flightLine: (() => number) | null = null;
  /** Steep or overhanging road under the bike (loop, wall ride): extra grip (m/s² per unit of tilt) and the share of the
   *  uphill pull taken away; `curve` = 1/radius of the loop (the load beyond a hard landing is carried, or the
   *  suspension bottoms out); `guide` = yaw rate (rad/s, + = right) back to the centre line of a loop, NaN = steer freely.
   *  null on normal road. */
  steep: (() => { stick: number; relief: number; curve: number; guide: number } | null) | null = null;
  private onSteep = false;
  private gasHeldOver = false;
  private brakeHeldOver = false;
  private assist = 0;

  /** Drop test (debug): bike level, `h` metres (wheels' lowest point) above the surface at `pos`, moving at `speed`. */
  dropAt(pos: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3, h: number, speed = 0): void {
    _pos.copy(pos).addScaledVector(up, h + BIKE.droop);
    this.teleport(_pos, fwd, up, speed);
    this.mode = 'air';
    this.launchSpeed = 0;
  }

  private readPose(): void {
    const t = this.body.translation(), r = this.body.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  private impulseAt(dir: THREE.Vector3, J: number, p: THREE.Vector3): void {
    _imp.x = dir.x * J; _imp.y = dir.y * J; _imp.z = dir.z * J;
    _pt.x = p.x; _pt.y = p.y; _pt.z = p.z;
    this.body.applyImpulseAtPoint(_imp, _pt, true);
  }

  /** The rider is off: no more vehicle forces; the bike is a compound body that slides and tumbles to rest. */
  crash(): void {
    if (this.mode === 'crashed') return;
    this.mode = 'crashed';
    this.righting.active = false;
    this.wheelie = false;
    const C = BIKE.crashed, W = this.physics.world, I = C.inertia;
    this.body.setAdditionalMassProperties(C.mass, { x: 0, y: 0.55, z: 0 }, { x: I.pitch, y: I.yaw, z: I.roll }, { x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.setAngularDamping(C.angDamp);
    this.body.setLinearDamping(C.linDamp);
    this.frame.setFriction(C.friction);
    // wheel discs (axis along X), handlebar, footpegs. Created here and removed on teleport: Rapier's CCD still sweeps
    // disabled colliders, and the wheels sit inside the ground under suspension sag (that once slowed the riding
    // bike to ~20 % on banked curves).
    const zRot = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    const mk = (d: RAPIER.ColliderDesc, fr: number) => this.crashParts.push(W.createCollider(
      d.setDensity(0).setFriction(fr).setRestitution(C.restitution).setCollisionGroups(this.grp), this.body));
    for (const wh of BIKE.wheels) mk(RAPIER.ColliderDesc.cylinder(0.055, wh.radius).setTranslation(0, wh.restY, wh.z).setRotation(zRot), C.wheelFriction);
    mk(RAPIER.ColliderDesc.capsule(0.36, 0.035).setTranslation(0, 1.02, 0.56).setRotation(zRot), C.friction);
    mk(RAPIER.ColliderDesc.ball(0.045).setTranslation(0.2, 0.33, -0.12), C.friction);
    mk(RAPIER.ColliderDesc.ball(0.045).setTranslation(-0.2, 0.33, -0.12), C.friction);
  }

  /** Apply forces for this step. Call before physics.step(). */
  preStep(c: BikeControls, dt: number): void {
    const B = BIKE, S = B.susp, body = this.body;
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.bottomOut = 0;
    if (this.mode === 'crashed') {
      for (const ws of this.wheels) { ws.contact = false; ws.load = 0; ws.spinRate *= 1 - 0.8 * dt; ws.spin = (ws.spin + ws.spinRate * dt) % (Math.PI * 2); }
      this.steer *= 1 - 3 * dt;
      this.steerAngle = this.steer * 0.4;
      this.speed = this.velocity.length();
      return;
    }
    const r = body.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    _fwd.set(0, 0, 1).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    _right.crossVectors(_fwd, _up);
    const t = body.translation();
    _pos.set(t.x, t.y, t.z);
    _com.set(0, B.comY, B.comZ).applyQuaternion(_q).add(_pos);
    let lv = body.linvel(), av = body.angvel();
    _v.set(lv.x, lv.y, lv.z);
    _w.set(av.x, av.y, av.z);
    const half = B.mass / 2;
    const vPreX = _v.x, vPreY = _v.y, vPreZ = _v.z; // velocity before the suspension acts (landing impact)

    // ---- wheel-first landing at a bad angle: the bike comes down onto both wheels before anything else
    if (this.righting.active) { this.rideOut(c, dt); return; }
    if (this.mode === 'air' && _up.y < 0.8 && this.righting.wheelFirst(_pos, _q, _v, _w, _com, dt)) {
      _n.copy(this.righting.n);
      if (_up.dot(_n) < COS_RIGHT) {
        this.lastLandingImpact = Math.max(0, -_v.dot(_n));
        this.lastLandingUpDot = _up.dot(_n);
        this.onLand?.(this.lastLandingImpact);
        this.righting.start(_n, _v, _q);
        this.rideOut(c, dt);
        return;
      }
    }

    // ---- suspension
    let contacts = 0;
    _n.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      const def = B.wheels[i], ws = this.wheels[i];
      const travel = S.travel[i];
      const maxLen = B.anchorY - def.restY + B.droop; // anchor → wheel centre at full extension
      _anchor.set(0, B.anchorY, def.z).applyQuaternion(_q).add(_pos);
      this.ray.origin = { x: _anchor.x, y: _anchor.y, z: _anchor.z };
      this.ray.dir = { x: -_up.x, y: -_up.y, z: -_up.z };
      const hit = this.physics.world.castRayAndGetNormal(this.ray, maxLen + def.radius, true, undefined, this.physics.trackOnly, undefined, body);
      ws.prevCompression = ws.compression;
      ws.wheelspin = ws.locked = false;
      if (hit && hit.normal.x * _up.x + hit.normal.y * _up.y + hit.normal.z * _up.z > 0.2) {
        const raw = maxLen - (hit.timeOfImpact - def.radius);
        const x = THREE.MathUtils.clamp(raw, 0, travel);
        // compression speed: the measured stroke change while in contact; on touchdown the hub's approach speed
        // (the first contact has no previous stroke, and its speed is what the dampers must take)
        _r.subVectors(_anchor, _com);
        let cv: number;
        // (from the unclamped stroke: past full travel the body has sunk in, and the rebound out of it must be damped)
        if (ws.contact) cv = (raw - ws.prevRaw) / dt;
        else { _vp.copy(_w).cross(_r).add(_v); cv = Math.max(0, -_vp.dot(_up)); }
        ws.compression = x;
        ws.prevRaw = raw;
        ws.compVel = cv;
        ws.contact = true;
        ws.point.copy(_anchor).addScaledVector(_up, -hit.timeOfImpact);
        ws.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        // spring (progressive) + damping (compression low / high speed, slower rebound) + bump stop
        const lz = def.z - B.comZ, mEff = 1 / (1 / B.mass + (lz * lz) / B.inertia.pitch); // bike mass felt at this end
        let F = S.k[i] * x + S.k3[i] * x * x * x;
        let Fd = cv >= 0 ? S.compLow[i] * Math.min(cv, S.compKnee) + S.compHigh[i] * Math.max(0, cv - S.compKnee) : S.rebound[i] * cv;
        const into = x - (travel - S.bumpZone);
        if (into > 0) { F += S.bumpK * into * into; Fd += S.bumpC * Math.max(0, cv); }
        // compression damping can at most stop the stroke within one step (no overshoot / kick-back at 60 Hz on hard
        // touchdowns); rebound damping is stable as is (rebound·dt / mEff ≈ 0.6)
        const FdMax = Math.abs(cv) * mEff / dt;
        if (Fd > FdMax) Fd = FdMax;
        F = Math.max(0, F + Fd);
        ws.load = F;
        this.impulseAt(_up, F * dt, _anchor);
        // fully compressed and still moving into the ground: inelastic stop at this end (the frame bottoms out)
        if (raw >= travel) {
          const lv1 = body.linvel(), av1 = body.angvel();
          _vp.set(av1.x, av1.y, av1.z).cross(_r).add(_tmp.set(lv1.x, lv1.y, lv1.z));
          const vn = _vp.dot(_up);
          if (vn < 0) {
            this.impulseAt(_up, -vn * mEff, _anchor);
            this.bottomOut = Math.max(this.bottomOut, -vn);
            ws.load += -vn * mEff / dt;
          }
        }
        _n.add(ws.normal);
        contacts++;
      } else {
        ws.contact = false;
        ws.load = 0;
        ws.compVel = 0;
        ws.compression = Math.max(0, ws.compression - dt * 3);
      }
    }
    lv = body.linvel(); av = body.angvel();
    _v.set(lv.x, lv.y, lv.z);
    _w.set(av.x, av.y, av.z);

    this.steer += (c.steer - this.steer) * Math.min(1, B.steerRate * this.steerRateMul * dt);
    const wasAir = this.mode === 'air';

    if (contacts > 0) {
      _n.normalize();
      if (wasAir) this.groundNormal.copy(_n); // fresh normal on touchdown (the smoothed one is still the lip's)
      else this.groundNormal.lerp(_n, 0.5).normalize();
      this.prevGroundN.copy(wasAir ? this.groundNormal : this.lastGroundN);
      this.lastGroundN.copy(this.groundNormal);
      _n.copy(this.groundNormal);
      if (wasAir) {
        this.lastLandingImpact = Math.max(0, -(vPreX * _n.x + vPreY * _n.y + vPreZ * _n.z));
        this.lastLandingUpDot = _up.dot(_n);
        this.onLand?.(this.lastLandingImpact);
      }
      // too far off the road for the suspension (landing), or falling over while riding: onto the wheels again
      if (wasAir ? _up.dot(_n) < COS_RIGHT : this.rollAngle > B.balanceLimit || !this.wheelie && _up.dot(_n) < 0.5) {
        this.righting.start(_n, _tmp.set(vPreX, vPreY, vPreZ), _q);
        this.rideOut(c, dt);
        return;
      }
      this.mode = 'ground';
      this.airTime = 0;
      this.surface = this.surfaceAt ? this.surfaceAt() : 'concrete';
      const grip = B.surfaces[this.surface] ?? 1;
      _fG.copy(_fwd).addScaledVector(_n, -_fwd.dot(_n)).normalize();
      _rG.crossVectors(_fG, _n);
      const vF = _v.dot(_fG);
      this.speed = vF;
      const m = B.mass;
      const sp = Math.min(1, Math.abs(vF) / 32);
      const maxA = B.steerMaxLow + (B.steerMaxHigh - B.steerMaxLow) * Math.sqrt(sp);
      this.steerAngle = this.steer * maxA;

      // ---- longitudinal demands (impulses along each wheel's heading)
      const rear = this.wheels[1], front = this.wheels[0];
      // GAS + BRAKE at speed = wheelie: never brakes, not even while the rear wheel is off the ground for a moment
      const both = c.throttle > 0 && c.brake > 0 && vF > 4;
      this.wheelie = both && rear.contact;
      // the suspension pushes along the bike's up axis, which leans back in a wheelie: its backward part braked the
      // bike (≈ 8 m/s² at 32°). The ground can only push along its normal, so that part is taken out again
      if (this.wheelie) {
        const back = -_up.dot(_fG) * (rear.load + (front.contact ? front.load : 0)) * dt;
        if (back > 0) { _imp.x = _fG.x * back; _imp.y = _fG.y * back; _imp.z = _fG.z * back; body.applyImpulse(_imp, true); }
      }
      let jDrive = 0, jBrakeF = 0, jBrakeR = 0;
      if (c.throttle > 0) jDrive = m * B.accel * c.throttle * Math.max(0, 1 - vF / B.vmax) * dt;
      if (c.brake > 0 && !both) {
        if (vF > 0.5) {
          const jb = Math.min(vF * m, m * B.brakeDecel * c.brake * dt);
          jBrakeF = -jb * B.brakeFront; jBrakeR = -jb * (1 - B.brakeFront);
        } else if (c.throttle === 0) jDrive = -m * B.accel * 0.4 * c.brake * Math.max(0, 1 + vF / B.reverseMax) * dt;
      }
      // a wheel in the air can't brake or drive: its share goes nowhere (no traction)
      if (!front.contact) jBrakeF = 0;
      let lossF = Math.sign(vF) * Math.min(Math.abs(vF), B.rollResist * dt);
      if (c.throttle === 0 && c.brake === 0) lossF += Math.sign(vF) * Math.min(Math.abs(vF), B.engineBrake * dt);

      // ---- tyres: per wheel at the contact patch, inside the friction circle
      let rearDeficit = 0;
      for (let i = 0; i < 2; i++) {
        const ws = this.wheels[i];
        if (!ws.contact) { ws.slip = 0; continue; }
        const steer = i === 0 ? this.steerAngle : 0;
        // wheel heading in the ground plane (+ steer = right = −X side) and its lateral axis
        _h.copy(_fG).multiplyScalar(Math.cos(steer)).addScaledVector(_rG, Math.sin(steer));
        _l.crossVectors(_h, _n);
        _r.subVectors(ws.point, _com);
        _vp.copy(_w).cross(_r).add(_v);
        const vL = _vp.dot(_h), vS = _vp.dot(_l);
        ws.slip = Math.atan2(Math.abs(vS), Math.max(Math.abs(vL), 2));
        const cap = B.tyre.mu * grip * ws.load * dt;               // peak friction impulse this step
        const capLong = B.tyre.longMu * grip * ws.load * dt;
        let jx = i === 1 ? jDrive + jBrakeR : jBrakeF;
        if (Math.abs(jx) > capLong) {
          if (i === 1 && jx > 0) ws.wheelspin = true; else ws.locked = true;
          jx = Math.sign(jx) * capLong * 0.9;
        }
        const want = Math.abs(vS) * half;
        const latCap = Math.sqrt(Math.max(0, cap * cap - jx * jx)) * latCurve(ws.slip) * (ws.locked ? 0.5 : 1);
        const jy = -Math.sign(vS) * Math.min(want, latCap);
        if (i === 1 && want > 0) rearDeficit = Math.max(0, 1 - latCap / want);
        // drive / brake act at the contact patch (pitch torque = weight transfer); lateral at the axle height on the
        // centre line, where it yaws the bike but doesn't fight the rider's balance
        if (jx !== 0) this.impulseAt(_h, jx, ws.point);
        if (jy !== 0) { _tmp.copy(ws.point).addScaledVector(_n, B.wheels[i].radius); this.impulseAt(_l, jy, _tmp); }
      }
      if (lossF !== 0) { const j = -lossF * m; _imp.x = _fG.x * j; _imp.y = _fG.y * j; _imp.z = _fG.z * j; body.applyImpulse(_imp, true); }

      // ---- yaw / pitch / roll
      lv = body.linvel(); av = body.angvel();
      _v.set(lv.x, lv.y, lv.z);
      _w.set(av.x, av.y, av.z);
      // steering demand, limited by the lateral acceleration the tyres can give (banks add normal load → more grip);
      // a spinning rear lets the tail step out a little (power slide)
      const loadSum = front.load + rear.load;
      const aMax = Math.max(2, B.tyre.mu * grip * loadSum / m);
      let yawT = (vF * Math.tan(this.steerAngle)) / B.wheelBase;
      if (rear.wheelspin) yawT *= 1 + B.tyre.rearPowerSlide * rearDeficit;
      const vAbs = Math.max(1, Math.abs(vF));
      yawT = THREE.MathUtils.clamp(yawT, -aMax / vAbs, aMax / vAbs);
      // steep road (used again below); a loop holds the bike near its centre line: the rider can still drift, not slide off
      const st = this.steep?.() ?? null;
      this.onSteep = !!st;
      if (st && !Number.isNaN(st.guide)) yawT = yawT * 0.3 + st.guide;
      const wYaw = _w.dot(_n), wPitch = _w.dot(_rG);
      const yawNew = wYaw + (-yawT - wYaw) * B.yawFollow;
      this.yawRate = -yawNew;
      _tmp.crossVectors(_fG, WORLD_UP);
      this.surfaceRoll = _tmp.lengthSq() > 1e-6 ? Math.atan2(_n.dot(_tmp.normalize()), _n.y) : 0;
      _tmp.crossVectors(_up, _n);
      const rollErr = _tmp.dot(_fG);
      // within balanceLimit the rider holds the bike up (rate-limited); beyond it gravity tips it over (falls faster the
      // further it leans) until righting.ts puts it back on its wheels
      // the surface's own roll rate under the bike (bank twisting in / out) is followed directly, like the pitch rate
      // below: without it the rate-limited balance lagged the twist, unloaded both wheels and launched the bike off the
      // exit of the banked curve
      const gRoll = !wasAir && this.prevGroundN.lengthSq() > 0 ? _tmp.crossVectors(this.prevGroundN, _n).dot(_fG) / dt : 0;
      let rollNew: number;
      if (this.rollAngle < B.balanceLimit) rollNew = gRoll + THREE.MathUtils.clamp(rollErr * B.balanceGain, -B.balanceRate, B.balanceRate);
      else rollNew = _w.dot(_fG) - Math.sign(rollErr) * (9.81 * B.gravityScale / B.comY) * Math.sin(this.rollAngle) * dt;
      // both wheels down: pitch motion relative to the ground (the surface's own pitch rate under the bike) is damped:
      // the rider and the two contact patches soak up the pitch rebound of nose- or tail-first landings
      let pitchNew = wPitch;
      if (!wasAir && !this.wheelie) {
        const gRate = this.prevGroundN.lengthSq() > 0 ? _tmp.crossVectors(this.prevGroundN, _n).dot(_rG) / dt : 0;
        const k = front.contact && rear.contact ? B.pitchGroundDamp : B.pitchGroundDamp * 0.4; // one wheel: weaker
        pitchNew = gRate + (wPitch - gRate) * Math.exp(-k * dt);
      }
      if (this.wheelie) {
        const pitch = Math.atan2(_fwd.dot(_n), _fwd.dot(_fG));
        pitchNew += (THREE.MathUtils.clamp((B.wheelieAngle - pitch) * 7, -3, 3) - pitchNew) * 0.6;
      }
      _w.set(0, 0, 0).addScaledVector(_n, yawNew).addScaledVector(_rG, pitchNew).addScaledVector(_fG, rollNew);
      body.setAngvel({ x: _w.x, y: _w.y, z: _w.z }, true);

      // steep road (loop, wall ride): pressed into the surface the more it leans over, as long as the bike really rides;
      // too slow and it still falls off
      if (st && vF > 8) {
        // (the lift is for riders who come in slow: a fast one would leave the loop faster than they entered it)
        const relief = st.relief * THREE.MathUtils.clamp((36 - vF) / 10, 0, 1);
        const j = (st.stick * (1 - _n.y) - Math.max(0, vF * vF * st.curve - 30)) * m * dt, up = _fG.y > 0 ? relief * _fG.y * 9.81 * B.gravityScale * m * dt : 0;
        body.applyImpulse({ x: -_n.x * j + _fG.x * up, y: -_n.y * j + _fG.y * up, z: -_n.z * j + _fG.z * up }, true);
        // turning a fast bike round a tight loop in 1/60 s steps adds speed out of nothing (44 m/s became 74): the loop
        // may only give what the engine and gravity give
        if (st.curve > 0) {
          const lv = body.linvel(), v = Math.hypot(lv.x, lv.y, lv.z), last = this.loopV || v;
          const a = B.accel * Math.max(0, 1 - vF / B.vmax) - 9.81 * B.gravityScale * _fG.y * (_fG.y > 0 ? 1 - relief : 1);
          this.loopV = Math.min(v, Math.sqrt(Math.max(64, last * last + 2 * a * last * dt)));
          const k = this.loopV / v;
          if (k < 1) body.setLinvel({ x: lv.x * k, y: lv.y * k, z: lv.z * k }, true);
        } else this.loopV = 0;
      } else this.loopV = 0;

      // aero drag
      const sp3 = _v.length();
      if (sp3 > 0.01) {
        const dd = Math.min(sp3, B.drag * sp3 * sp3 * dt) * m / sp3;
        body.applyImpulse({ x: -_v.x * dd, y: -_v.y * dd, z: -_v.z * dd }, true);
      }
      this.accelLong += ((vF - this.prevVF) / dt - this.accelLong) * Math.min(1, 10 * dt);
      this.prevVF = vF;
    } else {
      // ---- air
      const A = B.air;
      if (!wasAir) {
        this.gasHeldOver = this.brakeHeldOver = true;   // cleared below unless the pedal is really down
        this.assist = this.airAssist?.() ?? 0;
        // take-off: the rider absorbs the crest, the bike keeps its attitude (no pitch / yaw spin from the hill shape)
        this.launchSpeed = _v.length();
        _w.set(0, 0, 0);
      }
      this.mode = 'air';
      this.airTime += dt;
      this.wheelie = false;
      this.speed = _v.dot(_fwd);
      this.prevVF = this.speed;
      this.steerAngle = this.steer * 0.25;
      this.yawRate = 0;
      this.accelLong *= 1 - Math.min(1, 4 * dt);
      const kT = THREE.MathUtils.clamp((this.airTime - A.controlDelay) / A.controlRamp, 0, 1);
      const kV = THREE.MathUtils.clamp((this.launchSpeed - A.controlMinSpeed) / (A.controlFullSpeed - A.controlMinSpeed), 0, 1);
      this.airControl = kT * kV;
      // local axes: pitch about right (nose up = +), yaw about up (+ = left), roll about forward
      let wPitch = _w.dot(_right), wYaw = _w.dot(_up), wRoll = _w.dot(_fwd);
      // a pedal held since before the take-off doesn't flip the bike: let go and press again (2026-12-23). `pedals` = what
      // the player really holds (c is zeroed while a stunt pose runs, which must not count as letting go)
      const held = this.pedals ?? c;
      if (!(held.throttle > 0)) this.gasHeldOver = false;
      if (!(held.brake > 0)) this.brakeHeldOver = false;
      const pitchIn = (this.brakeHeldOver ? 0 : c.brake) - (this.gasHeldOver ? 0 : c.throttle); // BRAKE = nose up (back flip), GAS = nose down (front flip)
      this.airControl *= this.airControlScale;
      if (pitchIn !== 0 && this.airControl > 0) wPitch = THREE.MathUtils.clamp(wPitch + pitchIn * A.pitchAcc * this.airControl * dt, -A.pitchRateMax, A.pitchRateMax);
      else wPitch *= Math.exp(-A.pitchDamp * dt);
      // small ramps: hands off, the nose follows the flight path; the first pitch input or spin ends it for this flight
      if (pitchIn !== 0 || Math.abs(wYaw) > 1.5) this.assist = 0;
      if (this.assist > 0 && this.airTime > A.controlDelay) {
        const off = Math.atan2(_v.dot(_up), _v.dot(_fwd));
        const over = Math.sign(off) * Math.max(0, Math.abs(off) - A.assistSlack);
        if (Math.abs(off) < 1.2) wPitch += (THREE.MathUtils.clamp(over * A.assistGain, -A.assistRateMax, A.assistRateMax) - wPitch) * (1 - Math.exp(-A.assistFollow * this.assist * dt));
      }
      if (c.steer !== 0 && this.airControl > 0) wYaw = THREE.MathUtils.clamp(wYaw - c.steer * A.yawAcc * this.airControl * dt, -A.yawRateMax, A.yawRateMax);
      else {
        wYaw *= Math.exp(-A.yawDamp * dt);
        // a take-off a few degrees off line is 10 m off after two seconds: with the steering left alone, bike and flight
        // turn gently back toward the road ahead (2026-12-25)
        const off = this.flightLine?.() ?? 0;
        if (off !== 0) {
          const a = -THREE.MathUtils.clamp(off, -0.25, 0.25) * (1 - Math.exp(-A.lineUp * dt)), lv = body.linvel(), cs = Math.cos(a), sn = Math.sin(a), q = body.rotation();
          body.setLinvel({ x: lv.x * cs + lv.z * sn, y: lv.y, z: -lv.x * sn + lv.z * cs }, true);
          const hy = Math.sin(a / 2), hw = Math.cos(a / 2);        // the same turn about the vertical, in front of the bike's own rotation
          body.setRotation({ x: hw * q.x + hy * q.z, y: hw * q.y + hy * q.w, z: hw * q.z - hy * q.x, w: hw * q.w - hy * q.y }, true);
        }
      }
      wRoll *= Math.exp(-A.rollDamp * dt); // damping only: nothing levels the bike
      _w.set(0, 0, 0).addScaledVector(_right, wPitch).addScaledVector(_up, wYaw).addScaledVector(_fwd, wRoll);
      body.setAngvel({ x: _w.x, y: _w.y, z: _w.z }, true);
      const sp3 = _v.length();
      if (sp3 > 0.01) {
        const dd = Math.min(sp3, A.drag * sp3 * sp3 * dt) * B.mass / sp3;
        body.applyImpulse({ x: -_v.x * dd, y: -_v.y * dd, z: -_v.z * dd }, true);
      }
    }

    const lv2 = body.linvel();
    this.velAfterPre.set(lv2.x, lv2.y, lv2.z);

    this.spinWheels(c, dt);
  }

  /** One step of coming down onto both wheels (righting.ts); the suspension takes over again when it is done. */
  private rideOut(c: BikeControls, dt: number): void {
    const n = this.righting.n, on = this.righting.step(_q, _com, dt);
    const lv = this.body.linvel();
    this.mode = 'ground';
    this.airTime = 0;
    this.wheelie = false;
    this.steer *= 1 - 6 * dt;
    this.groundNormal.copy(n); this.prevGroundN.copy(n); this.lastGroundN.copy(n);
    for (let i = 0; i < 2; i++) {
      const ws = this.wheels[i], def = BIKE.wheels[i];
      _r.set(0, def.restY, def.z).applyQuaternion(_q).add(_pos);
      ws.point.copy(_r).addScaledVector(n, -def.radius);
      ws.normal.copy(n);
      ws.contact = !on || _up.dot(n) > 0.9;
      ws.compression = ws.prevCompression = ws.prevRaw = BIKE.droop;
      ws.compVel = ws.load = 0;
    }
    this.speed = this.prevVF = Math.hypot(lv.x, lv.y, lv.z) * (_fwd.x * lv.x + _fwd.y * lv.y + _fwd.z * lv.z < 0 && _up.dot(n) > 0.3 ? -1 : 1);
    this.velAfterPre.set(lv.x, lv.y, lv.z);
    this.spinWheels(c, dt);
  }

  /** Wheel spin (visual). */
  private spinWheels(c: BikeControls, dt: number): void {
    for (let i = 0; i < 2; i++) {
      const ws = this.wheels[i], def = BIKE.wheels[i];
      if (ws.locked) ws.spinRate = 0;
      else if (ws.wheelspin) ws.spinRate = (Math.max(0, this.speed) + 10) / def.radius;
      else if (ws.contact) ws.spinRate = this.speed / def.radius;
      else if (i === 1 && c.throttle > 0) ws.spinRate += (60 - ws.spinRate) * dt * 2;
      else ws.spinRate *= 1 - 0.4 * dt;
      ws.spin = (ws.spin + ws.spinRate * dt) % (Math.PI * 2);
    }
  }

  /**
   * Read back the pose after physics.step() and measure the crash inputs (impactDv, crashTimer) and rollAngle; the CrashDirector decides what counts as a crash. Crashed: scrape detection for sparks / sound.
   */
  postStep(dt: number): void {
    this.readPose();
    const lv = this.body.linvel();
    if (this.mode === 'crashed') { this.detectScrape(lv); return; }
    _v.set(lv.x, lv.y + 9.81 * BIKE.gravityScale * dt, lv.z);
    _v.sub(this.velAfterPre);
    // a wheel at full travel: the hub / frame touching the ground along the suspension axis is bottoming out (judged
    // by the landing-speed rule), not a collision: the change along the surface normal is ignored
    if (this.wheels[0].compression >= BIKE.susp.travel[0] - 1e-3 || this.wheels[1].compression >= BIKE.susp.travel[1] - 1e-3) {
      const along = _v.dot(this.groundNormal);
      if (along > 0) _v.addScaledVector(this.groundNormal, -along);
    }
    this.impactDv = _v.length();
    _up.set(0, 1, 0).applyQuaternion(this.currQuat);
    const upright = _up.dot(WORLD_UP);
    // roll only (pitch excluded): angle of the bike's side axis out of the surface plane (world horizontal in the air)
    _right.set(1, 0, 0).applyQuaternion(this.currQuat);
    this.rollAngle = Math.asin(Math.min(1, Math.abs(_right.dot(this.mode === 'ground' ? this.groundNormal : WORLD_UP))));
    const slow = Math.hypot(lv.x, lv.y, lv.z) < 2.5;
    const stuck = this.mode === 'air' && slow && this.airTime > 0.6;
    if (upright < -0.1 && this.mode === 'ground' && !this.onSteep || upright < 0.35 && stuck) this.crashTimer += dt;
    else this.crashTimer = Math.max(0, this.crashTimer - dt);
  }

  private detectScrape(lv: { x: number; y: number; z: number }): void {
    const sp = Math.hypot(lv.x, lv.y, lv.z);
    this.scrape.active = false;
    if (sp < 1.5) return;
    _com.set(0, 0.55, 0).applyQuaternion(this.currQuat).add(this.currPos);
    this.ray.origin = { x: _com.x, y: _com.y, z: _com.z };
    this.ray.dir = { x: 0, y: -1, z: 0 };
    // the frame's lowest point is within ~0.45 m of the body centre when the bike lies on its side or back
    _up.set(0, 1, 0).applyQuaternion(this.currQuat);
    if (Math.abs(_up.y) > 0.75) return; // upright on the wheel discs: rolling, not scraping
    const hit = this.physics.world.castRay(this.ray, 0.6, true, undefined, this.physics.trackOnly, undefined, this.body);
    if (!hit) return;
    this.scrape.active = true;
    this.scrape.x = _com.x; this.scrape.y = _com.y - hit.timeOfImpact + 0.03; this.scrape.z = _com.z;
    this.scrape.speed = sp;
  }

  /** Boost pad / perfect-landing bonus: adds `dv` m/s along the bike's forward axis (ground only), up to `cap` m/s. */
  boost(dv: number, cap: number): void {
    if (this.mode !== 'ground') return;
    _fwd.set(0, 0, 1).applyQuaternion(this.currQuat);
    const lv = this.body.linvel();
    const vF = lv.x * _fwd.x + lv.y * _fwd.y + lv.z * _fwd.z;
    const add = Math.max(0, Math.min(dv, cap - vF));
    if (add <= 0) return;
    this.body.setLinvel({ x: lv.x + _fwd.x * add, y: lv.y + _fwd.y * add, z: lv.z + _fwd.z * add }, true);
  }

  /** Interpolated root transform for rendering. */
  interpolate(alpha: number, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    pos.lerpVectors(this.prevPos, this.currPos, alpha);
    quat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
  }

  get velocity(): THREE.Vector3 {
    const v = this.body.linvel();
    return _v.set(v.x, v.y, v.z);
  }

  /** Angular velocity (world, rad/s). */
  angularVelocity(out: THREE.Vector3): THREE.Vector3 {
    const w = this.body.angvel();
    return out.set(w.x, w.y, w.z);
  }
}
