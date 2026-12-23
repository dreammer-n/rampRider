import * as THREE from 'three';
import { BIKE, type BikeController, type BikeControls } from '../bike/BikeController';
import type { BikeVisual } from '../bike/BikeVisual';
import { events } from '../core/events';
import type { GameLoop } from '../core/loop';
import { RAPIER, type PhysicsWorld } from '../physics/world';
import type { Ragdoll } from '../rider/Ragdoll';
import type { RiderRig } from '../rider/RiderRig';
import type { Progress } from './Progress';

/**
 * Decides when the rider comes off and runs the crash: ragdoll + tumbling bike, slow motion, auto respawn,
 * tap-to-respawn, a short ghost period afterwards (GAME_DESIGN "Crashes").
 *
 * Crash rules (any one):
 * - landing more than 50° off the surface (bike up vs ground normal at touchdown);
 * - head or chest touching the track;
 * - a collision that changes the bike's velocity by more than 11 m/s in one step (walls, nose-first landings);
 * - rolled past BIKE.rollLimit off the surface while on the ground, or a handlebar end on the ground;
 * - 0.5 s upside down on the ground, or stuck on its side.
 * No auto-righting anywhere: recovery is only via respawn.
 */
export const CRASH = {
  impactDv: 11,
  flippedTime: 0.5,
  slowScale: 0.3,
  slowReal: 1.0,         // seconds of real time at slowScale, then ramp back over rampReal
  rampReal: 0.35,
  autoRespawn: 2.0,      // simulated seconds after the crash
  tapAfter: 0.4,         // earliest tap-to-respawn (simulated seconds)
  ghost: 1.0,            // seconds without crash rules after a respawn
  helmetDv: 6,           // head velocity change (m/s, one step) that knocks the helmet off
  obstacleDv: 5,         // velocity change (m/s, one step) while touching a heavy obstacle: crash
};

const COS_LAND = Math.cos(BIKE.landingMaxAngle);
const _p = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3();
const _pos = { x: 0, y: 0, z: 0 }, _rot = { x: 0, y: 0, z: 0, w: 1 };

export type CrashReason = 'landing' | 'head' | 'impact' | 'flipped' | 'stunt' | 'obstacle' | 'debug';

export class CrashDirector {
  crashed = false;
  reason: CrashReason | null = null;
  t = 0;                 // simulated time since the crash
  ghost = 0;
  private realT = 0;
  private landedBad = false;
  private softLand = 0;  // s left of the wheels-down landing grace (no 'impact' crash)
  private landedPosing = false;
  /** Stunt pose still on at touchdown → crash (set by main from Stunts). */
  isPosing: (() => boolean) | null = null;
  /** A heavy obstacle touches the bike body after the last step (set by main from Obstacles). */
  obstacleTouch: (() => boolean) | null = null;
  /** The bike is caught between closing crusher walls (set by main from Obstacles). */
  squeezed: (() => boolean) | null = null;
  private prevThrottle = 0;
  private headShape = new RAPIER.Ball(0.12);
  private chestShape = new RAPIER.Ball(0.13);
  onCrash: ((reason: CrashReason) => void) | null = null;
  /** M8: while true the crash waits (no auto / tap respawn): the revive prompt is up. */
  hold = false;
  /** GAS / R closed the revive prompt: get up as soon as a tap would be allowed. */
  getUp = false;
  /** M8 shield: return true to cancel this crash (the caller puts the bike back at its last safe state). */
  absorb: ((reason: CrashReason) => boolean) | null = null;

  constructor(
    private physics: PhysicsWorld,
    private bike: BikeController,
    private visual: BikeVisual,
    private rider: RiderRig,
    private ragdoll: Ragdoll,
    private scene: THREE.Scene,
    private loop: GameLoop,
    private prog: Progress,
  ) {
    bike.onLand = (impact) => {
      events.emit('land', { impact });
      // dirt bike: touching down on the wheels (within the landing angle) never crashes, however hard; the suspension
      // and the bottom-out bounce get a short grace window so the chassis hit of a big drop doesn't count as an impact
      if (bike.lastLandingUpDot < COS_LAND) this.landedBad = true;
      else this.softLand = 0.25;
      if (this.isPosing?.()) this.landedPosing = true;
    };
    events.on('respawn', () => this.reset());
  }

  /** Before physics.step(). */
  preStep(): void { this.ragdoll.preStep(); }

  /** After physics.step(): crash rules while riding, ragdoll + respawn while crashed. */
  postStep(dt: number, c: BikeControls, tap: boolean): void {
    const fresh = c.throttle > 0 && this.prevThrottle === 0;
    this.prevThrottle = c.throttle;
    if (this.crashed) {
      this.t += dt;
      const dv = this.ragdoll.postStep(dt);
      if (dv > CRASH.helmetDv && this.t > 0.05) this.ragdoll.detachHelmet(this.scene);
      if (!this.hold && (this.t > CRASH.autoRespawn || (this.t > CRASH.tapAfter && (tap || fresh || this.getUp)))) this.prog.respawn('crash');
      return;
    }
    if (this.ghost > 0) { this.ghost = Math.max(0, this.ghost - dt); this.landedBad = this.landedPosing = false; return; }
    const b = this.bike;
    const soft = this.softLand > 0;
    if (soft) this.softLand = Math.max(0, this.softLand - dt);
    let why: CrashReason | null = null;
    if (this.landedPosing) why = 'stunt';           // still posing at touchdown: that's the cause, even if the angle was bad too
    else if (this.landedBad) why = 'landing';
    else if (this.squeezed?.() || (b.impactDv > CRASH.obstacleDv && this.obstacleTouch?.())) why = 'obstacle';
    else if (this.riderHitsObstacle()) why = 'obstacle';
    else if (b.impactDv > CRASH.impactDv && !soft) why = 'impact';
    else if (b.crashTimer > CRASH.flippedTime) why = 'flipped';
    else if (b.mode === 'ground' && (b.rollAngle > BIKE.rollLimit || b.barsTouch)) why = 'flipped';
    else if (this.bodyTouches()) why = 'head';
    this.landedBad = this.landedPosing = false;
    if (why) this.crash(why);
  }

  /** Head or chest sphere (from the last rendered pose) overlapping the track. Only checked when it can happen. */
  private bodyTouches(): boolean {
    const b = this.bike;
    _w.set(0, 1, 0).applyQuaternion(b.currQuat);
    if (b.mode === 'ground' && _w.y > 0.5) return false; // upright on the wheels: the head is far from the surface
    const W = this.physics.world, f = this.physics.trackOnly;
    for (let i = 0; i < 2; i++) {
      const bone = i === 0 ? this.rider.bones.head : this.rider.bones.chest;
      const ctr = bone.userData.rd_center as number[];
      _p.set(ctr[0], ctr[1], ctr[2]).applyMatrix4(bone.matrixWorld);
      _pos.x = _p.x; _pos.y = _p.y; _pos.z = _p.z;
      if (W.intersectionWithShape(_pos, _rot, i === 0 ? this.headShape : this.chestShape, undefined, f)) return true;
    }
    return false;
  }

  /** Rider's head or chest inside a heavy / moving obstacle (a hammer through the torso). Only near obstacles. */
  private riderHitsObstacle(): boolean {
    if (!this.obstacleTouch || !this.nearObstacle?.()) return false;
    const W = this.physics.world, f = this.physics.obstacleOnly;
    for (let i = 0; i < 2; i++) {
      const bone = i === 0 ? this.rider.bones.head : this.rider.bones.chest;
      const ctr = bone.userData.rd_center as number[];
      _p.set(ctr[0], ctr[1], ctr[2]).applyMatrix4(bone.matrixWorld);
      _pos.x = _p.x; _pos.y = _p.y; _pos.z = _p.z;
      if (W.intersectionWithShape(_pos, _rot, i === 0 ? this.headShape : this.chestShape, undefined, f)) return true;
    }
    return false;
  }

  /** A heavy obstacle within a few metres (cheap gate for the rider shape query). */
  nearObstacle: (() => boolean) | null = null;

  crash(reason: CrashReason): void {
    if (this.crashed) return;
    if (reason !== 'debug' && this.absorb?.(reason)) {
      this.landedBad = this.landedPosing = false;
      this.ghost = CRASH.ghost;
      return;
    }
    const b = this.bike;
    this.crashed = true;
    this.getUp = false;
    this.reason = reason;
    this.t = 0;
    this.realT = 0;
    // the rider leaves the bike: keep the current world pose, then let physics take over
    this.scene.attach(this.rider.root);
    this.rider.springs.reset();
    _c.set(0, 0.62, 0).applyQuaternion(b.currQuat).add(b.currPos); // bike centre of mass
    b.angularVelocity(_w);
    this.ragdoll.start(_p.copy(b.velocity), _w, _c);
    const speed = b.velocity.length();
    b.crash();
    this.onCrash?.(reason);
    events.emit('crash', { reason, speed });
  }

  /**
   * Run one hidden crash during loading (bike at its spawn, 12 steps) so the first real crash doesn't pay for
   * Rapier's first-use allocations and JIT warm-up (measured: a 56 ms step on the first crash at 4x CPU throttle).
   * The caller respawns afterwards.
   */
  warmUp(stepFn: () => void): void {
    this.crash('debug');
    this.ragdoll.detachHelmet(this.scene);
    for (let i = 0; i < 12; i++) { this.ragdoll.preStep(); stepFn(); this.ragdoll.postStep(1 / 60); }
    this.ragdoll.apply(1);
  }

  /** Clear the ghost period (used after the load-time warm-up). */
  clearGhost(): void { this.ghost = 0; }

  /** Real-time update (render): slow motion envelope and the ghost blink. */
  updateReal(frameDt: number, paused: boolean): void {
    if (paused) return;
    if (this.crashed) {
      this.realT += frameDt;
      const k = THREE.MathUtils.clamp((this.realT - CRASH.slowReal) / CRASH.rampReal, 0, 1);
      this.loop.timeScale = CRASH.slowScale + (1 - CRASH.slowScale) * k * k * (3 - 2 * k);
    } else this.loop.timeScale = 1;
    const vis = this.ghost <= 0 || Math.floor(this.ghost * 12) % 2 === 0;
    this.rider.root.visible = vis;
    this.visual.root.visible = vis;
  }

  /** After any respawn: rider back on the bike in the riding pose, ghost period. */
  private reset(): void {
    const wasCrashed = this.crashed;
    this.ragdoll.end();
    if (wasCrashed || this.rider.root.parent !== this.visual.leanPivot) {
      this.rider.resetToRest();
      this.visual.leanPivot.add(this.rider.root);
      this.rider.root.position.set(0, 0, 0);
      this.rider.root.quaternion.identity();
      this.rider.root.updateMatrixWorld(true);
    }
    this.rider.springs.reset();
    this.crashed = false;
    this.reason = null;
    this.loop.timeScale = 1;
    this.landedBad = this.landedPosing = false;
    this.ghost = wasCrashed ? CRASH.ghost : 0;
  }
}
