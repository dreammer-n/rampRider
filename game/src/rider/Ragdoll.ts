import * as THREE from 'three';
import { RAPIER, Layer, groups, type PhysicsWorld } from '../physics/world';
import { wpos, wquat } from './boneMath';
import type { RiderRig } from './RiderRig';

/**
 * Rapier ragdoll built purely from the rd_* bone extras (assets/ASSETS.md):
 * - one dynamic body per rd_ragdoll bone; the body frame IS the bone's world frame (origin at the bone head), the
 *   collider sits at rd_center (boxes rotated by rd_box_rotation, w-first) and carries rd_mass;
 * - a spherical joint per child bone at its head. frame1 = the child's rest rotation in the parent bone frame,
 *   frame2 = identity, so the joint's relative rotation is exactly "rotation from rest in the child's local axes"
 *   and rd_limits x/y/z go straight onto AngX/AngY/AngZ, asymmetric ranges included (the test page's cone-twist
 *   was symmetric). Zero ranges (knee/elbow side axes) get ±0.03 rad so the solver stays soft.
 * - selective self-collision: arms vs torso, left leg vs right leg; joint pairs never collide.
 *
 * Bodies and joints are created once, disabled, and re-enabled per crash (no WASM churn, no GC).
 */
const HINGE_EPS = 0.03;
const RIDER_BIKE_DELAY = 0.35; // s before the rider can hit the bike it just left
// While a ragdoll is active: 2 × 120 Hz sub-steps (Rapier default 1 × 60 Hz). Light hands/feet (0.4 kg) on a
// 12 kg chest open the joints by up to ~30 cm for a step in 30 m/s impacts at 60 Hz; at 120 Hz it is ~10 cm
// (bench/ragdoll.html). More solver iterations did not help, so they stay at Rapier's 4.
export const RAGDOLL_ITERS = { solver: 4, pgs: 1, substeps: 2 };
const TORSO = new Set(['pelvis', 'spine', 'chest', 'neck', 'head']);
// idle bodies wait here: Rapier's CCD still sweeps disabled colliders, so keep them far from anything
const PARK = { x: 0, y: -5000, z: 0 };

interface RBody {
  bone: THREE.Bone;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  parent: RBody | null;
  member: number;
  filter: number;
  prevP: THREE.Vector3; currP: THREE.Vector3;
  prevQ: THREE.Quaternion; currQ: THREE.Quaternion;
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3();
const _v = new THREE.Vector3(), _r = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4();
const _hv = new THREE.Vector3();

function limits(json: string | undefined): { x: number[]; y: number[]; z: number[] } | null {
  if (!json) return null;
  const j = JSON.parse(json);
  return j.space === 'free_root' ? null : j;
}

export class Ragdoll {
  readonly list: RBody[] = [];
  readonly byName: Record<string, RBody> = {};
  active = false;
  t = 0;
  helmetOff = false;
  private bikeContacts = false;
  private lastHeadV = new THREE.Vector3();
  private helmetBody: RAPIER.RigidBody;
  private helmetPivot = new THREE.Group();
  private helmetPrev = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private helmetCurr = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  readonly jointCount: number;

  private baseIters = { solver: 4, pgs: 1 };

  constructor(private physics: PhysicsWorld, private rig: RiderRig) {
    const W = physics.world;
    for (const b of rig.boneList) {
      const u = b.userData;
      if (!u.rd_ragdoll) continue;
      const isArm = /arm|hand/.test(b.name);
      const member = TORSO.has(b.name) ? Layer.RIDER : isArm ? Layer.RIDER_ARM : Layer.RIDER_LEG;
      const self = member === Layer.RIDER ? Layer.RIDER_ARM : member === Layer.RIDER_ARM ? Layer.RIDER : Layer.RIDER_LEG;
      const filter = Layer.TRACK | Layer.PROP | Layer.OBSTACLE | self;
      const body = W.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setEnabled(false).setTranslation(PARK.x, PARK.y, PARK.z).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.35).setCanSleep(true));
      const c = u.rd_center ?? [0, 0, 0];
      let desc: RAPIER.ColliderDesc;
      if (u.rd_shape === 'capsule') desc = RAPIER.ColliderDesc.capsule(u.rd_length / 2, u.rd_radius);
      else if (u.rd_shape === 'box') {
        const e = u.rd_half_extents, r = u.rd_box_rotation ?? [1, 0, 0, 0];
        desc = RAPIER.ColliderDesc.cuboid(e[0], e[1], e[2]).setRotation({ x: r[1], y: r[2], z: r[3], w: r[0] });
      } else desc = RAPIER.ColliderDesc.ball(u.rd_radius);
      desc.setTranslation(c[0], c[1], c[2]).setMass(u.rd_mass).setFriction(0.7).setRestitution(0.1)
        .setCollisionGroups(groups(member, filter));
      const collider = W.createCollider(desc, body);
      const parentName = (b.parent as THREE.Bone)?.isBone ? b.parent!.name : '';
      const rb: RBody = {
        bone: b, body, collider, parent: this.byName[parentName] ?? null, member, filter,
        prevP: new THREE.Vector3(), currP: new THREE.Vector3(), prevQ: new THREE.Quaternion(), currQ: new THREE.Quaternion(),
      };
      this.list.push(rb);
      this.byName[b.name] = rb;
    }

    // joints: parent frame = parent bone frame, anchor = child's rest head, frame1 = child's rest local rotation
    let joints = 0;
    const raw = W.impulseJoints.raw;
    for (const rb of this.list) {
      if (!rb.parent) continue;
      const lim = limits(rb.bone.userData.rd_limits);
      if (!lim) continue;
      const i = rig.boneList.indexOf(rb.bone);
      const rp = rig.restPos[i], rq = rig.rest[i];
      const j = W.createImpulseJoint(RAPIER.JointData.spherical({ x: rp.x, y: rp.y, z: rp.z }, { x: 0, y: 0, z: 0 }), rb.parent.body, rb.body, false);
      j.setLocalFrame1({ x: rp.x, y: rp.y, z: rp.z }, { x: rq.x, y: rq.y, z: rq.z, w: rq.w });
      j.setContactsEnabled(false);
      const axes = [[RAPIER.JointAxis.AngX, lim.x], [RAPIER.JointAxis.AngY, lim.y], [RAPIER.JointAxis.AngZ, lim.z]] as const;
      for (const [ax, range] of axes) {
        let lo = THREE.MathUtils.degToRad(range[0]), hi = THREE.MathUtils.degToRad(range[1]);
        if (hi - lo < 2 * HINGE_EPS) { const mid = (lo + hi) / 2; lo = mid - HINGE_EPS; hi = mid + HINGE_EPS; }
        raw.jointSetLimits(j.handle, ax as unknown as number, lo, hi);
      }
      joints++;
    }
    this.jointCount = joints;

    // helmet: one ball body, used only when it comes off
    this.helmetBody = W.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setEnabled(false).setTranslation(PARK.x, PARK.y - 10, PARK.z).setCcdEnabled(true)
      .setLinearDamping(0.1).setAngularDamping(0.4));
    W.createCollider(RAPIER.ColliderDesc.ball(0.15).setMass(1.3).setFriction(0.5).setRestitution(0.35)
      .setCollisionGroups(groups(Layer.PROP, Layer.TRACK | Layer.PROP | Layer.OBSTACLE)), this.helmetBody);
  }

  /**
   * Go limp. The rig must be in its last riding pose (matrices current) and already re-parented to the scene.
   * `vel`/`angVel`/`centre` describe the bike's motion at the moment of the crash (rigid-body velocity field).
   */
  start(vel: THREE.Vector3, angVel: THREE.Vector3, centre: THREE.Vector3): void {
    this.rig.root.updateMatrixWorld(true);
    for (const rb of this.list) {
      wpos(rb.bone, _p);
      wquat(rb.bone, _q);
      // v = v_bike + ω × r, plus a small pop so the rider leaves the seat
      _r.subVectors(_p, centre);
      _v.crossVectors(angVel, _r).add(vel);
      _v.x += (Math.random() - 0.5) * 0.6; _v.y += 1.6 + Math.random() * 0.5; _v.z += (Math.random() - 0.5) * 0.6;
      const b = rb.body;
      b.setTranslation({ x: _p.x, y: _p.y, z: _p.z }, false);
      b.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, false);
      b.setLinvel({ x: _v.x, y: _v.y, z: _v.z }, false);
      b.setAngvel({ x: angVel.x * 0.5, y: angVel.y * 0.5, z: angVel.z * 0.5 }, false);
      rb.collider.setCollisionGroups(groups(rb.member, rb.filter));
      b.setEnabled(true);
      b.wakeUp();
      rb.prevP.copy(_p); rb.currP.copy(_p); rb.prevQ.copy(_q); rb.currQ.copy(_q);
    }
    const head = this.byName.head.body.linvel();
    this.lastHeadV.set(head.x, head.y, head.z);
    this.bikeContacts = false;
    this.helmetOff = false;
    const W = this.physics.world;
    this.baseIters = { solver: W.numSolverIterations, pgs: W.numInternalPgsIterations };
    W.numSolverIterations = RAGDOLL_ITERS.solver;
    W.numInternalPgsIterations = RAGDOLL_ITERS.pgs;
    this.physics.substeps = RAGDOLL_ITERS.substeps;
    this.active = true;
    this.t = 0;
  }

  /** Call before physics.step(). */
  preStep(): void {
    if (!this.active) return;
    for (const rb of this.list) { rb.prevP.copy(rb.currP); rb.prevQ.copy(rb.currQ); }
    this.helmetPrev.p.copy(this.helmetCurr.p); this.helmetPrev.q.copy(this.helmetCurr.q);
  }

  /** Call after physics.step(). Returns the head's velocity change this step (m/s) for impact rules. */
  postStep(dt: number): number {
    if (!this.active) return 0;
    this.t += dt;
    if (!this.bikeContacts && this.t > RIDER_BIKE_DELAY) {
      this.bikeContacts = true;
      for (const rb of this.list) rb.collider.setCollisionGroups(groups(rb.member, rb.filter | Layer.BIKE));
    }
    for (const rb of this.list) {
      const t = rb.body.translation(), r = rb.body.rotation();
      rb.currP.set(t.x, t.y, t.z);
      rb.currQ.set(r.x, r.y, r.z, r.w);
    }
    if (this.helmetOff) {
      const t = this.helmetBody.translation(), r = this.helmetBody.rotation();
      this.helmetCurr.p.set(t.x, t.y, t.z); this.helmetCurr.q.set(r.x, r.y, r.z, r.w);
    }
    const hv = this.byName.head.body.linvel();
    _hv.set(hv.x, hv.y, hv.z);
    const dv = _hv.distanceTo(this.lastHeadV);
    this.lastHeadV.copy(_hv);
    return dv;
  }

  /** Write the (interpolated) body transforms into the bones. Spring and soft bones keep their last pose. */
  apply(alpha: number): void {
    if (!this.active) return;
    for (const rb of this.list) {
      // world rotation of this body, interpolated, stored in prevQ's slot-free scratch: reuse _q per body
      _q.slerpQuaternions(rb.prevQ, rb.currQ, alpha);
      if (!rb.parent) {
        _p.lerpVectors(rb.prevP, rb.currP, alpha);
        // local = parentWorld⁻¹ · bodyWorld
        _m.compose(_p, _q, _s.set(1, 1, 1)).premultiply(_m2.copy(rb.bone.parent!.matrixWorld).invert());
        _m.decompose(rb.bone.position, rb.bone.quaternion, _s);
      } else {
        _q2.slerpQuaternions(rb.parent.prevQ, rb.parent.currQ, alpha).invert();
        rb.bone.quaternion.copy(_q2).multiply(_q);
      }
    }
    this.rig.root.updateMatrixWorld(true);
    if (this.helmetOff) {
      this.helmetPivot.position.lerpVectors(this.helmetPrev.p, this.helmetCurr.p, alpha);
      this.helmetPivot.quaternion.slerpQuaternions(this.helmetPrev.q, this.helmetCurr.q, alpha);
    }
  }

  /** Pop the helmet off the head as its own body (big head impact). */
  detachHelmet(scene: THREE.Object3D): void {
    if (this.helmetOff || !this.active) return;
    const head = this.byName.head;
    wpos(head.bone, _p);
    wquat(head.bone, _q);
    scene.add(this.helmetPivot);
    this.helmetPivot.position.copy(_p);
    this.helmetPivot.quaternion.copy(_q);
    this.helmetPivot.updateMatrixWorld(true);
    for (const h of this.rig.helmetParts) this.helmetPivot.attach(h);
    const hb = this.helmetBody, lv = head.body.linvel(), av = head.body.angvel();
    hb.setTranslation({ x: _p.x, y: _p.y, z: _p.z }, false);
    hb.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, false);
    _w.set(Math.random() - 0.5, 1, Math.random() - 0.5).multiplyScalar(2.5);
    hb.setLinvel({ x: lv.x + _w.x, y: lv.y + _w.y, z: lv.z + _w.z }, false);
    hb.setAngvel({ x: av.x + 4, y: av.y, z: av.z - 3 }, false);
    hb.setEnabled(true);
    hb.wakeUp();
    this.helmetPrev.p.copy(_p); this.helmetCurr.p.copy(_p);
    this.helmetPrev.q.copy(_q); this.helmetCurr.q.copy(_q);
    this.helmetOff = true;
  }

  /** Stop simulating; the caller restores the riding pose and parenting. */
  end(): void {
    if (!this.active) return;
    for (const rb of this.list) {
      rb.body.setEnabled(false);
      rb.body.setTranslation(PARK, false);
      rb.collider.setCollisionGroups(groups(rb.member, rb.filter));
    }
    if (this.helmetOff) {
      this.helmetBody.setEnabled(false);
      this.helmetBody.setTranslation({ x: PARK.x, y: PARK.y - 10, z: PARK.z }, false);
      for (const h of this.rig.helmetParts) {
        const bone = this.rig.bones[h.userData.attach_bone];
        bone.add(h);
        h.position.copy(h.userData.attachLocal.p);
        h.quaternion.copy(h.userData.attachLocal.q);
        h.scale.copy(h.userData.attachLocal.s);
      }
      this.helmetPivot.removeFromParent();
    }
    this.helmetOff = false;
    this.physics.world.numSolverIterations = this.baseIters.solver;
    this.physics.world.numInternalPgsIterations = this.baseIters.pgs;
    this.physics.substeps = 1;
    this.active = false;
  }

  /** Interpolated pelvis position (crash camera target). */
  pelvis(out: THREE.Vector3, alpha = 1): THREE.Vector3 {
    const p = this.byName.pelvis;
    return out.lerpVectors(p.prevP, p.currP, alpha);
  }

  pelvisVelocity(out: THREE.Vector3): THREE.Vector3 {
    const v = this.byName.pelvis.body.linvel();
    return out.set(v.x, v.y, v.z);
  }

  /** Total kinetic energy proxy: max body speed (used to decide when the tumble has settled). */
  maxSpeed(): number {
    let m = 0;
    for (const rb of this.list) {
      const v = rb.body.linvel();
      m = Math.max(m, Math.hypot(v.x, v.y, v.z));
    }
    return m;
  }
}

const _m2 = new THREE.Matrix4();
