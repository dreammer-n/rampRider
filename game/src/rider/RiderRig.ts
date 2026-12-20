import * as THREE from 'three';
import { useVariantDepth } from '../scene/depthMaterials';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { rotWorld, setWorldQuat, wpos, wquat } from './boneMath';
import { applyGearShader } from './gearMaterial';
import { SpringBones } from './springs';
import { matchMorphTargets, mergeSkinnedByMaterial } from './mergeMeshes';
import { Absorb, type AbsorbBones } from './absorb';
import { RIDER } from './riderConfig';
import type { Animator, AnimRig } from './Animator';

/**
 * rider_female_01 on the bike: pose blending, limb IK to the bike's grip/peg empties, knee correctives and
 * spring bones. Ported from tools/rider_test (see assets/TECH_NOTES.md), allocation-free in the per-frame path.
 */
export const POSES = [
  'ride_sit', 'ride_lean_forward', 'ride_lean_back', 'ride_lean_left', 'ride_lean_right',
  'ride_stand', 'ride_wheelie', 'ride_air_superman', 'ride_air_nohands',
] as const;
export type PoseName = (typeof POSES)[number];
export const P = Object.fromEntries(POSES.map((p, i) => [p, i])) as Record<PoseName, number>;

const NO_HAND_IK = P.ride_air_nohands;   // hands leave the grips
const NO_FOOT_IK = P.ride_air_superman;  // legs leave the pegs

export interface BikeIKRefs { root: THREE.Object3D; fork: THREE.Object3D; }

interface Corrective { shape: string; meshes: string[]; start: number; full: number; rest: number; }

// scratch
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qa = new THREE.Quaternion();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3();
const _tp = new THREE.Vector3(), _tq = new THREE.Quaternion(), _ts = new THREE.Vector3();
const _bp = new THREE.Vector3(), _bq = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export class RiderRig implements AnimRig {
  readonly root: THREE.Object3D;            // rig_rider scene root (parent it to the bike lean pivot, no offset)
  readonly bones: Record<string, THREE.Bone> = {};
  readonly boneList: THREE.Bone[] = [];     // hierarchy order (parents first)
  readonly rest: THREE.Quaternion[] = [];
  readonly restPos: THREE.Vector3[] = [];
  readonly weights = new Float32Array(POSES.length);
  readonly springs: SpringBones;
  readonly absorb = new Absorb();
  private absorbBones!: AbsorbBones;
  readonly helmetParts: THREE.Object3D[] = [];
  lod: 0 | 1 = 0;
  triangles = [0, 0];
  /** grip IK weight per hand [L, R]; the animator lowers it only while a clip's hand is off its grip */
  readonly handIK = new Float32Array([1, 1]);

  /** idle / celebration clips (set once rider_female_01_anims.glb has loaded) */
  anim: Animator | null = null;

  private clipQ: (THREE.Quaternion | null)[][] = [];
  private clipP: (THREE.Vector3 | null)[][] = [];
  private ik: { hand: THREE.Matrix4[]; foot: THREE.Matrix4[] }[] = []; // per pose, [L, R]
  private corr: Corrective[] = [];
  private morphMeshes: Record<string, THREE.Mesh> = {};
  // limb chains per side [L, R], resolved once (no string keys in the per-frame path)
  private arm: [THREE.Bone, THREE.Bone, THREE.Bone][] = [];
  private leg: [THREE.Bone, THREE.Bone, THREE.Bone][] = [];
  private knee: { thigh: THREE.Bone; shin: THREE.Bone; c: Corrective; targets: { m: THREE.Mesh; i: number }[] }[] = [];
  private meshes: THREE.Mesh[] = [];
  /** Per pose: pelvis height above seat contact (m). Seated poses are settled onto the seat in Blender (0); ride_stand
   *  and the superman are measured against ride_sit. */
  readonly seatGap = new Float32Array(POSES.length);

  constructor(gltf: GLTF, helmet: GLTF, maxAniso: number) {
    this.root = gltf.scene;
    // garage colour slots inside the shared rider_gear material: tag each LOD0 gear part before the meshes are merged
    // (gloves 1, boots 2; the merged LOD1 mesh has no tag and keeps the modelled colours at distance)
    this.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || /_LOD1/.test(m.name) || (m.material as THREE.Material).name !== 'rider_gear') return;
      const part = /^gloves/.test(m.name) ? 1 : /^boots/.test(m.name) ? 2 : 0;
      m.geometry.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count).fill(part), 1));
    });
    const merged = mergeSkinnedByMaterial(this.root);
    matchMorphTargets(this.root);
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) { this.bones[o.name] = o as THREE.Bone; this.boneList.push(o as THREE.Bone); }
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        this.meshes.push(m);
        m.castShadow = true;
        useVariantDepth(m);
        m.receiveShadow = true;
        m.frustumCulled = false; // skinned bounds don't follow the pose
        if (m.morphTargetDictionary) this.morphMeshes[m.name] = m;
        for (const mat of ([] as THREE.Material[]).concat(m.material)) {
          const sm = mat as THREE.MeshStandardMaterial;
          if (sm.name === 'rider_gear' && m.geometry.attributes._gear) applyGearShader(sm);
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) if (sm[k]) sm[k]!.anisotropy = Math.min(8, maxAniso);
        }
        const idx = m.geometry.index;
        this.triangles[/_LOD1/.test(m.name) ? 1 : 0] += (idx ? idx.count : m.geometry.attributes.position.count) / 3;
      }
    });
    // correctives name the original meshes (boots_01, body_female): point them at the merged ones
    for (const [name, m] of Object.entries(merged)) if (m.morphTargetDictionary) this.morphMeshes[name] = m;
    for (const b of this.boneList) { this.rest.push(b.quaternion.clone()); this.restPos.push(b.position.clone()); }

    // single-key poses → per pose, per bone quaternion/position (blended manually every frame;
    // AnimationMixer skips unchanged values, so IK/spring edits would pile up)
    for (const name of POSES) {
      const clip = gltf.animations.find((a) => a.name === name);
      if (!clip) throw new Error('rider pose missing: ' + name);
      const q: (THREE.Quaternion | null)[] = this.boneList.map(() => null);
      const p: (THREE.Vector3 | null)[] = this.boneList.map(() => null);
      for (const t of clip.tracks) {
        const [bn, prop] = t.name.split('.');
        const i = this.boneList.findIndex((b) => b.name === bn);
        if (i < 0) continue;
        if (prop === 'quaternion') q[i] = new THREE.Quaternion().fromArray(t.values, 0);
        else if (prop === 'position') p[i] = new THREE.Vector3().fromArray(t.values, 0);
      }
      this.clipQ.push(q);
      this.clipP.push(p);
    }

    // knee correctives (rest knee angle measured in the bind pose)
    this.root.updateMatrixWorld(true);
    for (const s of ['L', 'R']) {
      const j = JSON.parse(this.bones['shin_' + s].userData.rd_corrective);
      const rest = THREE.MathUtils.radToDeg(wquat(this.bones['thigh_' + s], _q).angleTo(wquat(this.bones['shin_' + s], _q2)));
      this.corr.push({ shape: j.shape, meshes: j.meshes, start: j.start_deg, full: j.full_deg, rest });
    }

    const B = this.bones;
    for (const s of ['L', 'R']) {
      this.arm.push([B['upperarm_' + s], B['forearm_' + s], B['hand_' + s]]);
      this.leg.push([B['thigh_' + s], B['shin_' + s], B['foot_' + s]]);
    }
    this.corr.forEach((c, i) => {
      const s = i === 0 ? 'L' : 'R';
      const targets: { m: THREE.Mesh; i: number }[] = [];
      for (const mn of c.meshes) {
        const m = this.morphMeshes[mn], k = m?.morphTargetDictionary?.[c.shape];
        if (m && k !== undefined && !targets.some((t) => t.m === m && t.i === k)) targets.push({ m, i: k });
      }
      this.knee.push({ thigh: B['thigh_' + s], shin: B['shin_' + s], c, targets });
    });

    const pi = this.boneList.indexOf(B.pelvis), sitY = this.clipP[P.ride_sit][pi]?.y ?? 0;
    for (let k = 0; k < POSES.length; k++) {
      const d = (this.clipP[k][pi]?.y ?? sitY) - sitY;
      this.seatGap[k] = d > RIDER.seat.seatedBelow ? d : 0;
    }

    this.springs = new SpringBones(this);
    this.absorbBones = { pelvis: B.pelvis, spine: B.spine, chest: B.chest, head: B.head, root: this.root };
    this.attachHelmet(helmet.scene);
    this.weights[P.ride_sit] = 1;
    this.setLOD(0);
  }

  /** helmet_retro_01 is stored at the A-pose rest; parent it to its attach bone keeping that relative transform. */
  private attachHelmet(helmetScene: THREE.Object3D): void {
    this.root.updateMatrixWorld(true);
    helmetScene.updateMatrixWorld(true);
    const parts: THREE.Object3D[] = [];
    helmetScene.traverse((o) => { if (o.userData.attach_bone) parts.push(o); });
    for (const o of parts) {
      const bone = this.bones[o.userData.attach_bone];
      if (!bone) continue;
      _m.copy(bone.matrixWorld).invert().multiply(o.matrixWorld);
      bone.add(o);
      _m.decompose(o.position, o.quaternion, o.scale);
      o.userData.attachLocal = { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() };
      // the mesh is the part itself or (optimised files) a child node under it
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        useVariantDepth(mesh);
        const idx = mesh.geometry.index;
        this.triangles[/_LOD1/.test(o.name) ? 1 : 0] += (idx ? idx.count : mesh.geometry.attributes.position.count) / 3;
      });
      this.helmetParts.push(o);
    }
  }

  setLOD(l: 0 | 1): void {
    this.lod = l;
    for (const m of this.meshes) m.visible = /_LOD1/.test(m.name) === (l === 1);
    for (const h of this.helmetParts) h.visible = /_LOD1/.test(h.name) === (l === 1);
    if (l === 1) this.springs.reset();
  }

  /** Normalised blend of the pose table into the bones (nlerp, sign-aligned). Pelvis position blends linearly. */
  applyPose(w: ArrayLike<number> = this.weights): void {
    let sum = 0;
    for (let k = 0; k < POSES.length; k++) sum += w[k];
    sum = sum || 1;
    for (let i = 0; i < this.boneList.length; i++) {
      let qw = 0, pw = 0;
      _qa.set(0, 0, 0, 0);
      _v1.set(0, 0, 0);
      for (let k = 0; k < POSES.length; k++) {
        const wk = w[k] / sum;
        if (wk < 1e-5) continue;
        const q = this.clipQ[k][i], p = this.clipP[k][i];
        if (q) {
          const s = _qa.x * q.x + _qa.y * q.y + _qa.z * q.z + _qa.w * q.w < 0 ? -wk : wk;
          _qa.x += q.x * s; _qa.y += q.y * s; _qa.z += q.z * s; _qa.w += q.w * s;
          qw += wk;
        }
        if (p) { _v1.addScaledVector(p, wk); pw += wk; }
      }
      const b = this.boneList[i];
      if (qw > 0) b.quaternion.copy(_qa.normalize()); else b.quaternion.copy(this.rest[i]);
      if (pw > 0) b.position.copy(_v1.multiplyScalar(1 / pw)); else b.position.copy(this.restPos[i]);
    }
    this.root.updateMatrixWorld(true);
  }

  /** Ride pose table lookup for the animator (upper clips are deltas from the pose they were authored on). */
  poseQuat(name: string, bone: number): THREE.Quaternion | null {
    const k = (P as Record<string, number>)[name];
    return k === undefined ? null : this.clipQ[k][bone];
  }

  /** Restore the bind pose (before re-parenting after a ragdoll). */
  resetToRest(): void {
    this.boneList.forEach((b, i) => { b.quaternion.copy(this.rest[i]); b.position.copy(this.restPos[i]); });
  }

  /**
   * At load, with the bike at rest: apply each pose at 100 % and store the hand matrices in fork space and the
   * foot matrices in bike-root space. Each pose's own contacts become its IK targets.
   */
  captureIK(bike: BikeIKRefs): void {
    bike.root.updateMatrixWorld(true);
    const forkInv = new THREE.Matrix4().copy(bike.fork.matrixWorld).invert();
    const rootInv = new THREE.Matrix4().copy(bike.root.matrixWorld).invert();
    const w = new Float32Array(POSES.length);
    this.ik = [];
    for (let k = 0; k < POSES.length; k++) {
      w.fill(0); w[k] = 1;
      this.applyPose(w);
      this.ik.push({
        hand: ['L', 'R'].map((s) => new THREE.Matrix4().multiplyMatrices(forkInv, this.bones['hand_' + s].matrixWorld)),
        foot: ['L', 'R'].map((s) => new THREE.Matrix4().multiplyMatrices(rootInv, this.bones['foot_' + s].matrixWorld)),
      });
    }
    this.applyPose();
  }

  /** Weighted target (position linear, rotation slerp) in world space; returns the total weight used. */
  private blendTarget(limb: 'hand' | 'foot', side: number, ref: THREE.Object3D, skip: number): number {
    let acc = 0;
    _bp.set(0, 0, 0);
    for (let k = 0; k < POSES.length; k++) {
      const w = this.weights[k];
      if (w < 1e-4 || k === skip) continue;
      _m.multiplyMatrices(ref.matrixWorld, this.ik[k][limb][side]).decompose(_tp, _tq, _ts);
      acc += w;
      _bp.addScaledVector(_tp, w);
      if (acc === w) _bq.copy(_tq); else _bq.slerp(_tq, w / acc);
    }
    if (acc > 0) _bp.multiplyScalar(1 / acc);
    return acc;
  }

  /** Analytic two-bone IK: bend the middle joint to reach the target distance, then aim the upper bone. */
  private twoBone(a: THREE.Bone, b: THREE.Bone, c: THREE.Bone, T: THREE.Vector3, TQ: THREE.Quaternion): void {
    wpos(a, _A); wpos(b, _B); wpos(c, _C);
    const l1 = _A.distanceTo(_B), l2 = _B.distanceTo(_C);
    const d = THREE.MathUtils.clamp(_A.distanceTo(T), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    _v1.subVectors(_A, _B); _v2.subVectors(_C, _B);
    const cur = _v1.angleTo(_v2);
    const want = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    _v3.crossVectors(_v1, _v2);
    if (_v3.lengthSq() > 1e-10) { _v3.normalize(); rotWorld(b, _q.setFromAxisAngle(_v3, want - cur)); }
    wpos(c, _C);
    _v1.subVectors(_C, _A).normalize();
    _v2.subVectors(T, _A).normalize();
    rotWorld(a, _q.setFromUnitVectors(_v1, _v2));
    setWorldQuat(c, TQ);
  }

  /** Hands to the grips (they steer with the fork), boots to the pegs. Poses that leave a contact fade its IK out. */
  solveIK(bike: BikeIKRefs): void {
    for (let s = 0; s < 2; s++) {
      let w = this.blendTarget('hand', s, bike.fork, NO_HAND_IK) * this.handIK[s];
      if (w > 1e-4) {
        const [upper, fore, hand] = this.arm[s];
        wpos(hand, _v4).lerp(_bp, Math.min(1, w));
        wquat(hand, _q2).slerp(_bq, Math.min(1, w));
        this.twoBone(upper, fore, hand, _v4, _q2);
      }
      w = this.blendTarget('foot', s, bike.root, NO_FOOT_IK);
      if (w > 0) {
        const [thigh, shin, foot] = this.leg[s];
        wpos(foot, _v4).lerp(_bp, Math.min(1, w));
        wquat(foot, _q2).slerp(_bq, Math.min(1, w));
        this.twoBone(thigh, shin, foot, _v4, _q2);
      }
    }
  }

  /** Knee corrective morphs: 0 at ≤ start_deg of knee flex, 1 at full_deg (from rd_corrective on the shins). */
  correctives(): void {
    for (let s = 0; s < this.knee.length; s++) {
      const k = this.knee[s], c = k.c;
      const deg = THREE.MathUtils.radToDeg(wquat(k.thigh, _q).angleTo(wquat(k.shin, _q2))) - c.rest;
      const w = THREE.MathUtils.clamp((deg - c.start) / (c.full - c.start), 0, 1);
      for (let t = 0; t < k.targets.length; t++) k.targets[t].m.morphTargetInfluences![k.targets[t].i] = w;
    }
  }

  /** Ease the pose weights toward `target` (frame-rate independent). */
  ease(target: ArrayLike<number>, dt: number, rate = 7): void {
    const k = 1 - Math.exp(-dt * rate);
    for (let i = 0; i < POSES.length; i++) this.weights[i] += (target[i] - this.weights[i]) * k;
  }

  /** Riding update: pose → upper-body clip layer → absorb layer → IK → correctives → springs.
   *  Standing (beside the bike): the full-body clip replaces pose, absorb and IK. */
  update(dt: number, target: ArrayLike<number>, bike: BikeIKRefs): void {
    const an = this.anim;
    an?.update(dt);
    this.ease(target, dt);
    if (an?.standing) {
      an.applyFull();
      this.root.updateMatrixWorld(true);
      this.correctives();
      if (this.lod === 0) this.springs.update(dt);
      return;
    }
    this.applyPose();
    if (an?.applyUpper()) this.root.updateMatrixWorld(true);
    this.absorb.setPoseHeights(this.blendGap(target), this.blendGap(this.weights));
    this.absorb.update(dt);
    this.absorb.apply(this.absorbBones);
    this.solveIK(bike);
    this.correctives();
    if (this.lod === 0) this.springs.update(dt);
  }

  private blendGap(w: ArrayLike<number>): number {
    let s = 0, g = 0;
    for (let k = 0; k < POSES.length; k++) { s += w[k]; g += w[k] * this.seatGap[k]; }
    return s > 1e-6 ? g / s : 0;
  }

  /** Ragdoll: the soft tissue and ponytail keep running (same stiff settings) on top of the physics pose. */
  updateSprings(dt: number): void {
    if (this.lod !== 0) return;
    for (const s of this.springs.list) {
      const i = this.boneList.indexOf(s.bone);
      s.bone.quaternion.copy(this.rest[i]);
    }
    this.root.updateMatrixWorld(true);
    this.springs.update(dt);
  }
}
