import * as THREE from 'three';
import type { BikeController } from '../bike/BikeController';

/**
 * Genre-standard chase camera: smooth follow behind/above along the travel direction, look-ahead,
 * FOV widens with speed, pulls back and frames the bike in the air. Two distances (C toggles).
 * Portrait screens keep a minimum horizontal FOV so the track stays readable.
 */
const MODES = [
  { name: 'near', dist: 5.2, height: 1.9, look: 1.1 },
  { name: 'far', dist: 8.5, height: 3.0, look: 1.0 },
] as const;

const _dir = new THREE.Vector3(), _want = new THREE.Vector3(), _target = new THREE.Vector3(), _fwd = new THREE.Vector3();
const _vel = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  mode = 0;
  private heading = new THREE.Vector3(0, 0, 1);
  private lookAt = new THREE.Vector3();
  private air = 0;
  private aspect = 1;
  private fovBase = 60;
  /** Extra FOV (degrees) that decays over ~0.6 s: boost pads, perfect-landing bonus. */
  private kickFov = 0;
  kick(deg: number): void { this.kickFov = Math.max(this.kickFov, deg); }
  private first = true;
  private dist = 6;
  private height = 2;
  private camY = 0;
  private crashDir = new THREE.Vector3();

  constructor() {
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 4000);
  }

  get modeName(): string { return MODES[this.mode].name; }

  toggle(): void { this.mode = (this.mode + 1) % MODES.length; }

  resize(w: number, h: number): void {
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    // portrait: keep ~50° horizontal FOV but never more than 76° vertical (the bike must stay big); 58° vertical in landscape
    const minH = THREE.MathUtils.degToRad(50);
    const vForH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(minH / 2) / this.aspect));
    this.fovBase = THREE.MathUtils.clamp(Math.max(58, vForH), 58, 76);
    this.camera.updateProjectionMatrix();
  }

  snap(): void { this.first = true; }

  /**
   * Crash camera: follows the ragdoll's pelvis with some lag from where the chase camera was, keeps a readable
   * distance and looks at the body (GAME_DESIGN: "camera follows the body").
   */
  startCrash(): void {
    // swing 40° to the side of the travel direction so the tumbling bike doesn't hide the rider
    this.crashDir.copy(this.heading).negate().applyAxisAngle(UP, THREE.MathUtils.degToRad(40));
  }

  updateCrash(target: THREE.Vector3, dt: number): void {
    const d = 6, h = 3.4;
    _want.copy(target).addScaledVector(this.crashDir, d);
    _want.y = target.y + h;
    const k = 1 - Math.exp(-dt * 3);
    this.camera.position.lerp(_want, k);
    this.camY = this.camera.position.y;
    this.lookAt.lerp(target, 1 - Math.exp(-dt * 8));
    this.camera.lookAt(this.lookAt);
    this.camera.fov += (this.fovBase + 4 - this.camera.fov) * (1 - Math.exp(-dt * 3));
    this.camera.updateProjectionMatrix();
  }

  update(bike: BikeController, bikePos: THREE.Vector3, bikeQuat: THREE.Quaternion, dt: number): void {
    const m = MODES[this.mode];
    const v = _vel.copy(bike.velocity);
    const speed = v.length();
    _fwd.set(0, 0, 1).applyQuaternion(bikeQuat);

    // heading: travel direction when moving, bike forward otherwise; flattened, so flips don't spin the camera
    _dir.copy(speed > 3 ? v : _fwd);
    if (bike.mode === 'air') _dir.copy(v);
    _dir.y = 0;
    if (_dir.lengthSq() < 1e-4) _dir.set(_fwd.x, 0, _fwd.z);
    _dir.normalize();
    const kH = this.first ? 1 : 1 - Math.exp(-dt * (bike.mode === 'air' ? 1.5 : 4));
    this.heading.lerp(_dir, kH).normalize();

    this.air += ((bike.mode === 'air' ? 1 : 0) - this.air) * (1 - Math.exp(-dt * 2));
    const portrait = this.aspect < 1 ? 1 : 0;
    const wantDist = m.dist * (1 + 0.2 * portrait) + Math.min(speed, 40) * 0.02 + this.air * 2.2;
    const wantHeight = m.height + this.air * 1.0 + portrait * 0.5;
    const kD = this.first ? 1 : 1 - Math.exp(-dt * 3);
    this.dist += (wantDist - this.dist) * kD;
    this.height += (wantHeight - this.height) * kD;

    // horizontal position is rigidly tied to the bike (no lag → the bike keeps its size on screen);
    // only the height is smoothed so bumps and landings don't shake the view
    _want.copy(bikePos).addScaledVector(this.heading, -this.dist);
    const wantY = bikePos.y + this.height;
    this.camY = this.first ? wantY : this.camY + (wantY - this.camY) * (1 - Math.exp(-dt * 8));
    this.camera.position.set(_want.x, Math.max(this.camY, bikePos.y + 0.6), _want.z);

    // look slightly ahead of the bike along its velocity
    _target.copy(bikePos).addScaledVector(UP, m.look).addScaledVector(v, 0.08 * (1 - this.air * 0.6));
    const kL = this.first ? 1 : 1 - Math.exp(-dt * 12);
    this.lookAt.lerp(_target, kL);
    this.camera.lookAt(this.lookAt);

    this.kickFov *= Math.exp(-dt / 0.6);
    const fov = Math.min(this.fovBase + Math.min(speed, 40) * 0.22 + this.air * 3, 84) + this.kickFov;
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * (this.kickFov > 0.5 ? 8 : 3)));
    this.camera.updateProjectionMatrix();
    this.first = false;
  }
}
