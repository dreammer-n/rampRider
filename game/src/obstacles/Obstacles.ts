import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAPIER, Layer, RIDER_ALL, groups, type PhysicsWorld } from '../physics/world';
import { useVariantDepth } from '../scene/depthMaterials';
import type { Frame } from '../track/path';
import {
  OBST, capsules, crusherExt, crusherWarn, hammerAngle, isLight, isMoving, plateOf, pusherFace, rollerArc, rollerCentre, segSegDist2, spinnerAngle,
  MAX_CAPS, type ObstacleKind, type ObstacleSpec,
} from './kinds';
import type { LightKind } from './kinds';
import { isMachine } from './machineKinds';
import { FIXED_DT } from '../core/loop';
import {
  barrelGeo, barrierGeo, coneGeo, crateGeo, gantryGeo, hammerSwingGeo, obstacleMaterial, pistonGeo, pusherHousingGeo,
  pusherPlateGeo, rollerGeo, spinnerBarGeo, spinnerPostGeo, lampGeo, lampMaterial, crusherPlateGeo, crusherHousingGeo, LAMP,
} from './visuals';

/**
 * Obstacles at runtime (M4): Rapier bodies + instanced visuals for one level.
 * - Moving (hammer, spinner, pusher, roller): kinematic bodies driven by the level clock (kinds.ts), so their timing is
 *   the same in every run of the level. Visuals use the same functions at the interpolated render time.
 * - Heavy static (barriers, gantry posts, pusher housings): fixed colliders; their visuals are one merged mesh.
 * - Light props (cones, barrels, crates): dynamic bodies created asleep; the bike knocks them away. Only awake
 *   ones update their instance; they fall asleep again when still. Reset on restart (and ahead of a respawn point).
 * Draw calls: one per kind present (all share one material) + one for the static parts.
 */
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _l = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _k = new THREE.Vector3();
const _lv = { x: 0, y: 0, z: 0 }, _av = { x: 0, y: 0, z: 0 };
/** Light prop: centre height above its base and its radius for the bike-knock test (m). */
const PROP_SHAPE: Record<LightKind, [number, number]> = {
  cone: [OBST.cone.h / 2, OBST.cone.r + 0.05], barrel: [OBST.barrel.h / 2, OBST.barrel.r], crate: [OBST.crate.half, OBST.crate.half * 1.25],
};
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _t = { x: 0, y: 0, z: 0 }, _r = { x: 0, y: 0, z: 0, w: 1 };
const caps = new Float32Array(MAX_CAPS * 7);
const _rc = [0, 0];

interface Anchor { pos: THREE.Vector3; q: THREE.Quaternion; right: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; s: number; }
interface Moving { spec: ObstacleSpec; a: Anchor; body: RAPIER.RigidBody; im: THREE.InstancedMesh; idx: number; im2?: THREE.InstancedMesh; idx2?: number; }
interface Prop { spec: ObstacleSpec; body: RAPIER.RigidBody; im: THREE.InstancedMesh; idx: number; p0: THREE.Vector3; q0: THREE.Quaternion; moved: boolean; gone: boolean; disturbed: boolean; pv: THREE.Vector3; cool: number; hit: boolean; pos: THREE.Vector3; hc: number; hr: number; }
interface Heavy { spec: ObstacleSpec; a: Anchor; near: number; passed: boolean; touch: boolean; }

/**
 * Sound hooks (M6), read by the audio system; the payload is reused (no allocation). One material sound per contact,
 * nothing continuous (no slide / roll / pass sounds: kept clean on purpose):
 *  impact: a light prop's velocity jumped (hit by the bike, another prop, the ground) – speed = the jump (m/s);
 *  hit:    the bike (or the crashed bike) touches a heavy obstacle – speed = bike speed.
 */
export interface ObstacleSoundEvent { type: 'impact' | 'hit'; kind: ObstacleKind; speed: number; x: number; y: number; z: number; }

export const NEAR_MISS = { clearance: 0.9, minSpeed: 12 };

export class Obstacles {
  readonly group = new THREE.Group();
  /** Level clock (s since the level started, countdown included): drives every moving obstacle. */
  clock = 0;
  readonly heavy: Heavy[] = [];
  triangles = 0;
  private moving: Moving[] = [];
  private props: Prop[] = [];
  private bodies: RAPIER.RigidBody[] = [];
  private colliders: RAPIER.Collider[] = [];
  private lamps: THREE.InstancedMesh | null = null;
  /** Per lamp: index into `moving` of the crusher it warns for, or −1 (blinks). */
  private lampOwner: Int16Array = new Int16Array(0);
  private grpHeavy = groups(Layer.OBSTACLE, Layer.BIKE | RIDER_ALL | Layer.PROP);
  private grpProp = groups(Layer.PROP, Layer.TRACK | Layer.PROP | Layer.OBSTACLE | RIDER_ALL); // not BIKE: see knock()
  /** Closest clearance (m, surface to surface) between the bike and a heavy obstacle after the last step. */
  nearest = Infinity;
  onNearMiss: ((clearance: number) => void) | null = null;
  onSound: ((e: ObstacleSoundEvent) => void) | null = null;
  /** The bike knocked a light prop (mass kg), once per prop until it is reset. */
  onPropHit: ((mass: number) => void) | null = null;
  private se: ObstacleSoundEvent = { type: 'impact', kind: 'cone', speed: 0, x: 0, y: 0, z: 0 };

  constructor(private physics: PhysicsWorld, private frames: Frame[], readonly specs: ObstacleSpec[]) {
    const W = physics.world, mat = obstacleMaterial();
    const counts = new Map<string, number>();
    for (const o of specs) counts.set(o.kind, (counts.get(o.kind) ?? 0) + 1);
    const ims = new Map<string, THREE.InstancedMesh>();
    const used = new Map<string, number>();
    const inst = (key: string, geo: () => THREE.BufferGeometry, n: number) => {
      let im = ims.get(key);
      if (!im) {
        const g = geo();
        im = new THREE.InstancedMesh(g, mat, n);
        im.name = 'obst_' + key;
        im.castShadow = true; im.receiveShadow = true;
        im.frustumCulled = false; // instances spread over the whole level and move
        useVariantDepth(im);
        ims.set(key, im); used.set(key, 0);
        this.group.add(im);
        this.triangles += ((g.index ? g.index.count : g.getAttribute('position').count) / 3) * n;
      }
      const i = used.get(key)!; used.set(key, i + 1);
      return { im, idx: i };
    };
    const statics: THREE.BufferGeometry[] = [];
    const addStatic = (geo: THREE.BufferGeometry, a: Anchor, x: number, y = 0, yaw = 0) => {
      _p.copy(a.pos).addScaledVector(a.right, x).addScaledVector(a.up, y);
      _q.copy(a.q).multiply(_q2.setFromAxisAngle(Y, yaw));
      statics.push(geo.applyMatrix4(_m.compose(_p, _q, _s)));
    };
    const lampPos: THREE.Vector3[] = [], owners: number[] = [];
    const lamp = (a: Anchor, x: number, y: number, z = 0, owner = -1) => { lampPos.push(a.pos.clone().addScaledVector(a.right, x).addScaledVector(a.up, y).addScaledVector(a.fwd, z)); owners.push(owner); };
    const fixedBody = (a: Anchor) => {
      const b = W.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(a.pos.x, a.pos.y, a.pos.z).setRotation({ x: a.q.x, y: a.q.y, z: a.q.z, w: a.q.w }));
      this.bodies.push(b);
      return b;
    };
    const col = (d: RAPIER.ColliderDesc, b: RAPIER.RigidBody, grp = this.grpHeavy, fr = 0.5) => {
      const c = W.createCollider(d.setCollisionGroups(grp).setFriction(fr).setRestitution(0.1), b);
      this.colliders.push(c);
      return c;
    };
    const rotX = (() => { const q = new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2); return { x: q.x, y: q.y, z: q.z, w: q.w }; })();

    for (const o of specs) {
      if (o.kind === 'void' || isMachine(o.kind)) continue;           // the open middle of a split path: nothing to build
      const a = this.anchor(o.frame);
      if (isLight(o.kind)) {
        // body origin on the ground at the prop's base (local x = left in body space)
        _p.copy(a.pos).addScaledVector(a.right, o.x).addScaledVector(a.up, 0.01 + (o.y ?? 0));
        _q.copy(a.q).multiply(_q2.setFromAxisAngle(Y, o.yaw));
        const b = W.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(_p.x, _p.y, _p.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
          .setCanSleep(true).setSleeping(true).setLinearDamping(0.15).setAngularDamping(0.4));
        this.bodies.push(b);
        let d: RAPIER.ColliderDesc, geo: () => THREE.BufferGeometry, mass: number;
        switch (o.kind) {
          case 'cone': d = RAPIER.ColliderDesc.cone(OBST.cone.h / 2, OBST.cone.r).setTranslation(0, OBST.cone.h / 2, 0); geo = coneGeo; mass = OBST.cone.mass; break;
          case 'barrel': d = RAPIER.ColliderDesc.cylinder(OBST.barrel.h / 2, OBST.barrel.r).setTranslation(0, OBST.barrel.h / 2, 0); geo = barrelGeo; mass = OBST.barrel.mass; break;
          default: d = RAPIER.ColliderDesc.cuboid(OBST.crate.half, OBST.crate.half, OBST.crate.half).setTranslation(0, OBST.crate.half, 0); geo = crateGeo; mass = OBST.crate.mass; break;
        }
        col(d.setMass(mass), b, this.grpProp, 0.6);
        const { im, idx } = inst(o.kind, geo, counts.get(o.kind)!);
        im.setMatrixAt(idx, _m.compose(_p, _q, _s));
        this.props.push({ spec: o, body: b, im, idx, p0: _p.clone(), q0: _q.clone(), moved: false, gone: false, disturbed: false, pv: new THREE.Vector3(), cool: 0, hit: false, pos: _p.clone(), hc: PROP_SHAPE[o.kind as LightKind][0], hr: PROP_SHAPE[o.kind as LightKind][1] });
        continue;
      }
      this.heavy.push({ spec: o, a, near: Infinity, passed: false, touch: false });
      if (o.kind === 'barrier') {
        const [hx, hy, hz] = OBST.barrier.half, b = fixedBody(a);
        _q2.setFromAxisAngle(Y, o.yaw);
        col(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(-o.x, hy, 0).setRotation({ x: _q2.x, y: _q2.y, z: _q2.z, w: _q2.w }), b);
        addStatic(barrierGeo(), a, o.x, 0, o.yaw);
        continue;
      }
      if (!isMoving(o.kind)) continue;
      const body = W.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(a.pos.x, a.pos.y, a.pos.z));
      this.bodies.push(body);
      let m: Moving;
      switch (o.kind) {
        case 'hammer': {
          const H = OBST.hammer;
          col(RAPIER.ColliderDesc.cylinder(H.headHalf, H.headR).setTranslation(0, -H.arm, 0).setRotation(rotX), body);
          col(RAPIER.ColliderDesc.capsule(H.arm / 2, 0.12).setTranslation(0, -H.arm / 2, 0), body);
          addStatic(gantryGeo(o.width), a, o.x);
          for (const sx of [-1, 1]) lamp(a, sx * (o.width / 2 + 0.55), H.pivotY + 0.85);
          const fb = fixedBody(a), px = o.width / 2 + 0.55, top = H.pivotY + 0.45;
          for (const sx of [-1, 1]) col(RAPIER.ColliderDesc.cuboid(0.23, top / 2, 0.23).setTranslation(-sx * px, top / 2, 0), fb);
          m = { spec: o, a, body, ...inst('hammer', hammerSwingGeo, counts.get('hammer')!) };
          break;
        }
        case 'spinner': {
          const S = OBST.spinner, L = o.width / 2 - S.edge;
          col(RAPIER.ColliderDesc.capsule(L, S.barR).setTranslation(0, S.barY, 0).setRotation(rotX), body);
          col(RAPIER.ColliderDesc.cylinder(S.postH / 2, S.postR).setTranslation(0, S.postH / 2, 0), body);
          addStatic(spinnerPostGeo(), a, o.x);
          lamp(a, o.x, S.barY + 0.55);
          m = { spec: o, a, body, ...inst('spinner', () => spinnerBarGeo(L), counts.get('spinner')!) };
          break;
        }
        case 'pusher': {
          const P = OBST.pusher;
          col(RAPIER.ColliderDesc.cuboid(P.plate / 2, P.height / 2, P.depth / 2).setTranslation(0, P.height / 2, 0), body);
          const fb = fixedBody(a), hx = o.side * (o.width / 2 - P.housing / 2);
          col(RAPIER.ColliderDesc.cuboid(P.housing / 2, (P.height + 0.25) / 2, (P.depth + 0.6) / 2).setTranslation(-hx, (P.height + 0.25) / 2, 0), fb);
          // housing / piston geometry extends along body +X (= local left): turn it for the right-hand edge
          addStatic(pusherHousingGeo(), a, o.side * (o.width / 2 - P.housing), 0, o.side > 0 ? Math.PI : 0);
          for (const z of [-1.6, 1.6]) lamp(a, o.side * (o.width / 2 - P.housing / 2), P.height + 0.45, z);
          const pl = inst('pusher', pusherPlateGeo, counts.get('pusher')!);
          const pi = inst('piston', pistonGeo, (counts.get('pusher')! + (counts.get('crusher') ?? 0)) * 2); // pistons idx·2 and idx·2 + 1
          m = { spec: o, a, body, im: pl.im, idx: pl.idx, im2: pi.im, idx2: pi.idx };
          break;
        }
        case 'crusher': {
          const C = OBST.crusher;
          col(RAPIER.ColliderDesc.cuboid(C.plate / 2, C.height / 2, C.depth / 2).setTranslation(0, C.height / 2, 0), body);
          const fb = fixedBody(a), hx = o.side * (o.width / 2 - C.housing / 2), hh = (C.height + 0.3) / 2;
          col(RAPIER.ColliderDesc.cuboid(C.housing / 2, hh, (C.depth + 0.8) / 2).setTranslation(-hx, hh, 0), fb);
          addStatic(crusherHousingGeo(), a, o.side * (o.width / 2 - C.housing), 0, o.side > 0 ? Math.PI : 0);
          for (const z of [-1.1, 1.1]) lamp(a, o.side * (o.width / 2 - C.housing / 2), C.height + 0.55, z, this.moving.length);
          const pl = inst('crusher', crusherPlateGeo, counts.get('crusher')!);
          const pi = inst('piston', pistonGeo, ((counts.get('pusher') ?? 0) + counts.get('crusher')!) * 2);
          m = { spec: o, a, body, im: pl.im, idx: pl.idx, im2: pi.im, idx2: pi.idx };
          break;
        }
        default: {
          const R = OBST.roller;
          col(RAPIER.ColliderDesc.cylinder(R.half, R.r).setRotation(rotX), body, this.grpHeavy, 0.8);
          m = { spec: o, a, body, ...inst('roller', rollerGeo, counts.get('roller')!) };
        }
      }
      this.moving.push(m);
    }
    if (statics.length) {
      const g = mergeGeometries(statics, false)!;
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = 'obst_static';
      mesh.castShadow = mesh.receiveShadow = true;
      useVariantDepth(mesh);
      this.group.add(mesh);
      this.triangles += g.getAttribute('position').count / 3;
    }
    if (lampPos.length) {
      this.lamps = new THREE.InstancedMesh(lampGeo(), lampMaterial(), lampPos.length);
      this.lamps.name = 'obst_lamps';
      this.lampOwner = Int16Array.from(owners);
      lampPos.forEach((p, i) => { this.lamps!.setMatrixAt(i, _m.makeTranslation(p.x, p.y, p.z)); this.lamps!.setColorAt(i, LAMP.on); });
      this.lamps.computeBoundingSphere();
      this.group.add(this.lamps);
    }
    for (const im of ims.values()) im.instanceMatrix.needsUpdate = true;
    this.setKinematic(0, true);
    this.render(0);
  }

  private anchor(i: number): Anchor {
    const f = this.frames[i];
    _l.copy(f.right).negate();
    const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_l, f.up, f.fwd));
    return { pos: f.pos.clone(), q, right: f.right.clone(), up: f.up.clone(), fwd: f.fwd.clone(), s: f.s };
  }

  /** World pose of a moving obstacle's body at clock t → _p, _q. Returns the roller's roll angle etc. via _q. */
  private pose(m: Moving, t: number): void {
    const o = m.spec, a = m.a;
    switch (o.kind) {
      case 'hammer':
        _p.copy(a.pos).addScaledVector(a.right, o.x).addScaledVector(a.up, OBST.hammer.pivotY);
        _q.copy(a.q).multiply(_q2.setFromAxisAngle(Z, -hammerAngle(o, t)));
        break;
      case 'spinner':
        _p.copy(a.pos).addScaledVector(a.right, o.x);
        _q.copy(a.q).multiply(_q2.setFromAxisAngle(Y, -spinnerAngle(o, t)));
        break;
      case 'crusher':
      case 'pusher':
        _p.copy(a.pos).addScaledVector(a.right, pusherFace(o, t) + o.side * plateOf(o).plate / 2);
        _q.copy(a.q);
        // the crusher's striped face points at the road centre
        if (o.kind === 'crusher' && o.side < 0) _q.multiply(_q2.setFromAxisAngle(Y, Math.PI));
        break;
      default: {
        const u = rollerArc(o, t);
        rollerCentre(o, u, _rc);
        _p.copy(a.pos).addScaledVector(a.right, _rc[0]).addScaledVector(a.up, _rc[1]);
        _q.copy(a.q).multiply(_q2.setFromAxisAngle(Z, u / OBST.roller.r));
      }
    }
  }

  /** Kinematic targets for the coming step (call before physics.step with the clock at the step's end). */
  private setKinematic(t: number, teleport = false): void {
    for (const m of this.moving) {
      this.pose(m, t);
      _t.x = _p.x; _t.y = _p.y; _t.z = _p.z;
      _r.x = _q.x; _r.y = _q.y; _r.z = _q.z; _r.w = _q.w;
      if (teleport) { m.body.setTranslation(_t, true); m.body.setRotation(_r, true); }
      else { m.body.setNextKinematicTranslation(_t); m.body.setNextKinematicRotation(_r); }
    }
  }

  preStep(dt: number): void {
    this.clock += dt;
    this.setKinematic(this.clock);
  }

  /**
   * After the physics step: closest clearance to the heavy obstacles (crash rule + near-miss), props that fell off.
   * `bikePos` / `bikeQuat` = the bike root; `speed` m/s; `crashed` = rider off.
   */
  postStep(bikePos: THREE.Vector3, bikeQuat: THREE.Quaternion, speed: number, crashed: boolean): void {
    this.nearest = Infinity;
    this.squeezed = false;
    // bike body capsule (world): along the bike's forward axis at 0.55 m, ±0.75 m, radius 0.42
    _d.set(0, 0, 0.75).applyQuaternion(bikeQuat);
    _l.set(0, 0.55, 0).applyQuaternion(bikeQuat).add(bikePos);
    for (const h of this.heavy) {
      const a = h.a, along = (bikePos.x - a.pos.x) * a.fwd.x + (bikePos.y - a.pos.y) * a.fwd.y + (bikePos.z - a.pos.z) * a.fwd.z;
      if (along < -14 || along > 14) {
        h.touch = false;
        if (h.near < Infinity && !h.passed && along > 0) this.finishPass(h, speed, crashed);
        if (along < -14) h.passed = false;
        continue;
      }
      const n = capsules(h.spec, this.clock, caps, 0);
      let best = Infinity;
      for (let c = 0; c < n; c++) {
        const k = c * 7;
        // capsule endpoints to world
        const ax = caps[k], ay = caps[k + 1], az = caps[k + 2], bx = caps[k + 3], by = caps[k + 4], bz = caps[k + 5];
        const wax = a.pos.x + a.right.x * ax + a.up.x * ay + a.fwd.x * az, way = a.pos.y + a.right.y * ax + a.up.y * ay + a.fwd.y * az, waz = a.pos.z + a.right.z * ax + a.up.z * ay + a.fwd.z * az;
        const wbx = a.pos.x + a.right.x * bx + a.up.x * by + a.fwd.x * bz, wby = a.pos.y + a.right.y * bx + a.up.y * by + a.fwd.y * bz, wbz = a.pos.z + a.right.z * bx + a.up.z * by + a.fwd.z * bz;
        const d2 = segSegDist2(_l.x - _d.x, _l.y - _d.y, _l.z - _d.z, _l.x + _d.x, _l.y + _d.y, _l.z + _d.z, wax, way, waz, wbx, wby, wbz);
        best = Math.min(best, Math.sqrt(d2) - caps[k + 6] - 0.42);
      }
      this.nearest = Math.min(this.nearest, best);
      const touch = best < 0.08;
      if (touch && !h.touch) this.sound('hit', h.spec.kind, speed, bikePos.x, bikePos.y, bikePos.z);
      h.touch = touch;
      // between closing crusher walls: always a crash (two kinematic plates would otherwise fling the bike off the road)
      if (touch && h.spec.kind === 'crusher' && crusherExt(h.spec, this.clock) > 0.2) this.squeezed = true;
      if (crashed) { h.near = Infinity; h.passed = true; continue; }
      if (!h.passed) h.near = Math.min(h.near, best);
      if (along > 3 && !h.passed && h.near < Infinity) this.finishPass(h, speed, crashed);
    }
    const g = this.physics.world.gravity, dt = FIXED_DT;
    _f.copy(_d).multiplyScalar(1 / 0.75); // bike forward
    for (const p of this.props) {
      if (!p.gone && !p.hit) this.knock(p, speed, crashed);
      if (p.gone || p.body.isSleeping()) { p.pv.set(0, 0, 0); continue; }
      p.moved = p.disturbed = true;
      const t = p.body.translation();
      // ---- sound: impact = velocity jump beyond gravity (settling after a reset stays quiet: cool)
      const v = p.body.linvel();
      const dvx = v.x - p.pv.x - g.x * dt, dvy = v.y - p.pv.y - g.y * dt, dvz = v.z - p.pv.z - g.z * dt;
      const dv = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
      p.pv.set(v.x, v.y, v.z);
      p.cool -= dt;
      p.pos.set(t.x, t.y, t.z);
      if (dv > 1.2 && p.cool <= 0) { p.cool = 0.09; this.sound('impact', p.spec.kind, dv, t.x, t.y, t.z); }
      if (t.y < p.p0.y - 25) { p.gone = true; p.body.setEnabled(false); p.im.setMatrixAt(p.idx, _m.makeScale(0, 0, 0)); p.im.instanceMatrix.needsUpdate = true; }
    }
  }

  /**
   * Bike vs light prop, done here instead of by contact: props don't collide with the bike body (a 3 kg cone wedged
   * under it could launch the bike off the road). When the bike's body capsule reaches a prop it is thrown forward,
   * up and away from the bike's line, tumbling; the bike loses a little speed (onPropHit). Deterministic.
   */
  private knock(p: Prop, speed: number, crashed: boolean): void {
    const cx = p.pos.x, cy = p.pos.y + p.hc, cz = p.pos.z;
    const ex = cx - _l.x, ey = cy - _l.y, ez = cz - _l.z;
    if (ex * ex + ey * ey + ez * ez > 4) return;
    const t = Math.max(-1, Math.min(1, (ex * _d.x + ey * _d.y + ez * _d.z) / 0.5625)); // along the capsule, ±1 = ends
    _k.set(ex - _d.x * t, ey - _d.y * t, ez - _d.z * t);
    if (_k.length() > 0.42 + p.hr) return;
    p.hit = true;
    p.moved = p.disturbed = true;
    // sideways away from the bike's line (in the bike's horizontal plane)
    _k.addScaledVector(_f, -_k.dot(_f)); _k.y = 0;
    if (_k.lengthSq() < 1e-4) _k.set(-_f.z, 0, _f.x).multiplyScalar(p.spec.x >= 0 ? 1 : -1);
    _k.normalize();
    const m = p.body.mass(), heavy = 1 - Math.min(0.35, m * 0.017), v = Math.max(speed, 4) * heavy;
    _lv.x = _f.x * v * 1.1 + _k.x * (1.5 + 0.12 * v); _lv.y = 2 + 0.1 * v; _lv.z = _f.z * v * 1.1 + _k.z * (1.5 + 0.12 * v);
    _av.x = -_f.z * v * 0.5; _av.y = (p.spec.frame % 3 - 1) * 2; _av.z = _f.x * v * 0.5; // tumble forward
    p.body.setLinvel(_lv, true);
    p.body.setAngvel(_av, true);
    if (!crashed && speed > 1) this.onPropHit?.(m);
  }

  private sound(type: ObstacleSoundEvent['type'], kind: ObstacleKind, speed: number, x: number, y: number, z: number): void {
    if (!this.onSound) return;
    const e = this.se;
    e.type = type; e.kind = kind; e.speed = speed; e.x = x; e.y = y; e.z = z;
    this.onSound(e);
  }

  private finishPass(h: Heavy, speed: number, crashed: boolean): void {
    h.passed = true;
    const c = h.near;
    h.near = Infinity;
    if (!crashed && c > 0.02 && c < NEAR_MISS.clearance && speed > NEAR_MISS.minSpeed) this.onNearMiss?.(c);
  }

  /** Is a heavy obstacle touching (or within `margin` m of) the bike body after the last step? */
  touching(margin = 0.06): boolean { return this.nearest < margin; }
  /** The bike touched a crusher wall while it was closing or shut (last step). */
  squeezed = false;

  /** Per render frame: moving obstacle visuals at the interpolated clock, awake props from their bodies. */
  render(alphaBack: number): void {
    const t = this.clock - alphaBack;
    if (this.lamps) {
      // warning lamps: hammer / spinner / pusher lamps blink; crusher lamps are green while it is safe, flashing red
      // from just before the walls close until they are open again
      const blink = (t * 2.2) % 1 < 0.5, fast = (t * 6) % 1 < 0.5;
      for (let i = 0; i < this.lampOwner.length; i++) {
        const k = this.lampOwner[i];
        const c = k < 0 ? (blink ? LAMP.on : LAMP.off) : crusherWarn(this.moving[k].spec, t) ? (fast ? LAMP.red : LAMP.off) : LAMP.green;
        this.lamps.setColorAt(i, c);
      }
      this.lamps.instanceColor!.needsUpdate = true;
    }
    for (const m of this.moving) {
      this.pose(m, t);
      m.im.setMatrixAt(m.idx, _m.compose(_p, _q, _s));
      if (m.im2 && m.idx2 !== undefined) {
        // two pistons from the housing face to the plate
        const o = m.spec, P = plateOf(o), a = m.a;
        const face = o.side * (o.width / 2 - P.housing), plateOuter = pusherFace(o, t) + o.side * P.plate;
        const len = Math.max(0.05, Math.abs(face - plateOuter));
        _q.copy(a.q);
        if (o.side > 0) _q.multiply(_q2.setFromAxisAngle(Y, Math.PI));
        for (let k = 0; k < 2; k++) {
          _p.copy(a.pos).addScaledVector(a.right, plateOuter).addScaledVector(a.up, (k ? 0.7 : 0.3) * P.height).addScaledVector(a.fwd, k ? -0.7 : 0.7);
          _s.set(len, 1, 1);
          m.im2.setMatrixAt(m.idx2 * 2 + k, _m.compose(_p, _q, _s));
        }
        _s.set(1, 1, 1);
        m.im2.instanceMatrix.needsUpdate = true;
      }
      m.im.instanceMatrix.needsUpdate = true;
    }
    for (const p of this.props) {
      if (p.gone || !p.moved) continue;
      const tr = p.body.translation(), r = p.body.rotation();
      _p.set(tr.x, tr.y, tr.z); _q.set(r.x, r.y, r.z, r.w);
      p.im.setMatrixAt(p.idx, _m.compose(_p, _q, _s));
      p.im.instanceMatrix.needsUpdate = true;
      if (p.body.isSleeping()) p.moved = false; // final pose written; nothing to do until it is hit again
    }
  }

  /** Restart: clock to 0, every prop back in place. Respawn: props from `fromFrame` on back in place (clock keeps going). */
  reset(fromFrame = -1): void {
    if (fromFrame < 0) this.clock = 0;
    for (const p of this.props) {
      if (p.spec.frame < fromFrame) continue;
      if (!p.disturbed) continue;
      p.disturbed = false;
      p.hit = false;
      p.pos.copy(p.p0);
      p.gone = false;
      p.body.setEnabled(true);
      p.body.setTranslation({ x: p.p0.x, y: p.p0.y, z: p.p0.z }, false);
      p.body.setRotation({ x: p.q0.x, y: p.q0.y, z: p.q0.z, w: p.q0.w }, false);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      p.body.sleep();
      p.pv.set(0, 0, 0); p.cool = 0.4;
      p.im.setMatrixAt(p.idx, _m.compose(p.p0, p.q0, _s));
      p.im.instanceMatrix.needsUpdate = true;
      p.moved = false;
    }
    for (const h of this.heavy) { h.near = Infinity; h.passed = false; }
    this.setKinematic(this.clock, true);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
    for (const b of this.bodies) this.physics.world.removeRigidBody(b);
    this.bodies.length = 0; this.colliders.length = 0;
  }
}

