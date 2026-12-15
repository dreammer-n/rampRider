import * as THREE from 'three';

/**
 * Shadow-pass depth materials per shader variant. three.js uses ONE default depth material for every shadow caster,
 * so a scene mixing plain, instanced (rail posts) and skinned (rider) casters switches its program several times per
 * frame, and each switch rebuilds the program parameters (~25 KB of garbage per frame, measured; GC hitches on
 * throttled phones). Giving the instanced and skinned casters their own copy keeps every variant on its program.
 * Same settings as three's default (plain MeshDepthMaterial).
 */
export const DEPTH_SKINNED = new THREE.MeshDepthMaterial();
DEPTH_SKINNED.name = 'depth_skinned';
export const DEPTH_INSTANCED = new THREE.MeshDepthMaterial();
DEPTH_INSTANCED.name = 'depth_instanced';

/** Call on a shadow caster after setting castShadow (no-op for plain meshes). */
export function useVariantDepth(o: THREE.Object3D): void {
  const m = o as THREE.Mesh;
  if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.customDepthMaterial = DEPTH_SKINNED;
  else if ((m as THREE.InstancedMesh).isInstancedMesh) m.customDepthMaterial = DEPTH_INSTANCED;
}
