import * as THREE from 'three';
import { BIKE, type BikeController } from './BikeController';
import { useVariantDepth } from '../scene/depthMaterials';

/**
 * A mesh belongs to LOD1 when the glTF node holding it, or one above it, is a *_LOD1 node. Only real glTF node names
 * count (GLTFLoader keeps them in userData.name): a mesh object without its own node name carries its mesh's name,
 * which in the optimised files can be a LOD1 mesh's name on a LOD0 node (first-load files, scripts/optimize_glb.mjs).
 */
function isLod1(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (/_LOD1/.test((p.userData.name as string | undefined) ?? '')) return true;
  return false;
}

/**
 * Drives bike_1.glb from the controller: root transform (interpolated), cosmetic lean, fork steer,
 * wheel spin, front fork compression, swingarm angle and rear shock squash.
 * Node names and pivots per assets/ASSETS.md. LOD1 parts share LOD0 pivots and are driven identically.
 */
interface Part { node: THREE.Object3D; q0: THREE.Quaternion; p0: THREE.Vector3; s0: THREE.Vector3; }

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion();
const SWINGARM_LEN = 0.588;
const RAKE = THREE.MathUtils.degToRad(27);

export class BikeVisual {
  readonly root = new THREE.Group();        // follows the physics body
  readonly leanPivot = new THREE.Group();   // cosmetic lean about the tyre contact line
  lean = 0;
  lod: 0 | 1 = 0;
  private parts: Record<string, Part[]> = {};
  /** the bike's own meshes (the rider, parented under leanPivot later, has its own LOD switch) */
  private meshes: THREE.Mesh[] = [];
  readonly paint: THREE.MeshStandardMaterial | null = null;
  triangles = [0, 0];

  constructor(gltfScene: THREE.Object3D, maxAniso: number) {
    this.root.name = 'bike';
    this.root.add(this.leanPivot);
    this.leanPivot.add(gltfScene);
    let paint: THREE.MeshStandardMaterial | null = null;
    gltfScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        this.meshes.push(m);
        m.castShadow = true;
        useVariantDepth(m);
        m.receiveShadow = true;
        const isL1 = isLod1(o);
        const idx = m.geometry.index;
        this.triangles[isL1 ? 1 : 0] += (idx ? idx.count : m.geometry.attributes.position.count) / 3;
        for (const mat of ([] as THREE.Material[]).concat(m.material)) {
          const sm = mat as THREE.MeshStandardMaterial;
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) if (sm[k]) sm[k]!.anisotropy = Math.min(8, maxAniso);
          if (sm.name === 'paint') paint = sm;
        }
      }
      for (const name of ['fork', 'wheel_front', 'wheel_rear', 'swingarm', 'shock_rear']) {
        if (o.userData.name === name || o.userData.name === name + '_LOD1') {
          (this.parts[name] ??= []).push({ node: o, q0: o.quaternion.clone(), p0: o.position.clone(), s0: o.scale.clone() });
        }
      }
    });
    (this as { paint: THREE.MeshStandardMaterial | null }).paint = paint;
    this.setLOD(0);
  }

  setLOD(l: 0 | 1): void {
    this.lod = l;
    for (const m of this.meshes) m.visible = isLod1(m) === (l === 1);
  }

  setColor(hex: number): void { this.paint?.color.setHex(hex); }

  update(bike: BikeController, alpha: number, frameDt: number): void {
    bike.interpolate(alpha, this.root.position, this.root.quaternion);

    // cosmetic lean into turns, relative to gravity: lean = atan(v²/(g·r)) = atan(v·ω/g) from the ACTUAL yaw rate,
    // minus the bank the body already rides on, with a limited lean rate (smooth lean-in / lean-out).
    // On steep walls (half-pipe) the body is already perpendicular to the surface, so the extra lean fades out.
    const g = 9.81 * BIKE.gravityScale;
    let target = 0;
    if (bike.mode === 'ground') {
      const wall = THREE.MathUtils.clamp((Math.abs(bike.surfaceRoll) - 0.5) / 0.3, 0, 1);
      target = THREE.MathUtils.clamp(Math.atan((bike.speed * bike.yawRate) / g) - bike.surfaceRoll, -BIKE.leanMax, BIKE.leanMax) * (1 - wall);
    }
    const dl = (target - this.lean) * (1 - Math.exp(-frameDt * (bike.mode === 'ground' ? 8 : 3)));
    const maxStep = BIKE.leanRate * frameDt;
    this.lean += THREE.MathUtils.clamp(dl, -maxStep, maxStep);
    this.leanPivot.quaternion.setFromAxisAngle(Z, this.lean);

    const [wf, wr] = bike.wheels;
    for (const p of this.parts.fork ?? []) p.node.quaternion.copy(p.q0).multiply(_q.setFromAxisAngle(Y, -bike.steerAngle * 0.8));
    // the modelled wheel position is the static sag (compression = droop); slide along the fork axis from there
    const fc = (wf.compression - BIKE.droop) / Math.cos(RAKE);
    for (const p of this.parts.wheel_front ?? []) {
      p.node.position.copy(p.p0).addScaledVector(Y, fc);
      p.node.quaternion.copy(p.q0).multiply(_q.setFromAxisAngle(X, wf.spin));
    }
    const sa = Math.asin(THREE.MathUtils.clamp((wr.compression - BIKE.droop) / SWINGARM_LEN, -0.5, 0.5));
    for (const p of this.parts.swingarm ?? []) p.node.quaternion.copy(p.q0).multiply(_q.setFromAxisAngle(X, sa));
    for (const p of this.parts.wheel_rear ?? []) p.node.quaternion.copy(p.q0).multiply(_q.setFromAxisAngle(X, wr.spin));
    for (const p of this.parts.shock_rear ?? []) { p.node.scale.copy(p.s0); p.node.scale.y *= 1 - sa * 1.1; }
  }
}
