import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Draw-call reduction at load (the exported GLB stays untouched): skinned LOD0 meshes that share a material and the
 * skeleton are merged into one mesh. rider_female_01 goes from 7 skinned draws to 2 (rider_gear: belt, boots, collar,
 * gloves, zip; rider_body: body, hair), and every draw is paid twice (main pass + shadow pass).
 * Meshes without the morph targets of the others get zero deltas, so knee correctives keep working.
 * Returns a map old mesh name → merged mesh (corrective morph lookups use the old names).
 */
export function mergeSkinnedByMaterial(root: THREE.Object3D): Record<string, THREE.SkinnedMesh> {
  const groups = new Map<string, THREE.SkinnedMesh[]>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || /_LOD1/.test(m.name) || Array.isArray(m.material)) return;
    const key = (m.material as THREE.Material).name + '|' + m.skeleton.uuid + '|' + m.parent!.uuid;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
  });

  const map: Record<string, THREE.SkinnedMesh> = {};
  for (const list of groups.values()) {
    for (const m of list) map[m.name] = m;
    const first = list[0];
    const same = list.filter((m) => m.bindMatrix.equals(first.bindMatrix) && m.matrix.equals(first.matrix));
    if (same.length < 2) continue;

    // common vertex attributes; union of morph targets by name (missing ones become zero deltas)
    const attrNames = Object.keys(same[0].geometry.attributes).filter((a) => same.every((m) => m.geometry.attributes[a]));
    // glTF keeps morph target names on the mesh (extras.targetNames → morphTargetDictionary), not on the attributes
    const targetNames = (m: THREE.SkinnedMesh) => {
      const n = (m.geometry.morphAttributes.position ?? []).map((t, i) => t.name || String(i));
      for (const [k, i] of Object.entries(m.morphTargetDictionary ?? {})) n[i] = k;
      return n;
    };
    const morphNames: string[] = [];
    for (const m of same) for (const n of targetNames(m)) if (!morphNames.includes(n)) morphNames.push(n);
    const hasMorphNormals = same.some((m) => m.geometry.morphAttributes.normal);

    const geos = same.map((m) => {
      const src = m.geometry, names = targetNames(m);
      const g = new THREE.BufferGeometry();
      g.setIndex(src.index ? src.index.clone() : null);
      const count = src.attributes.position.count;
      for (const a of attrNames) {
        const srcAttr = src.attributes[a] as THREE.BufferAttribute;
        // meshopt / glTF hand out interleaved, quantised or differently typed attributes: copy them into plain
        // float (uint16 for skinIndex) arrays so all parts merge; getComponent applies any normalisation
        const n = srcAttr.itemSize, arr = a === 'skinIndex' ? new Uint16Array(count * n) : new Float32Array(count * n);
        for (let i = 0; i < count; i++) for (let k = 0; k < n; k++) arr[i * n + k] = srcAttr.getComponent(i, k);
        g.setAttribute(a, new THREE.BufferAttribute(arr, n));
      }
      const kinds = hasMorphNormals ? ['position', 'normal'] as const : ['position'] as const;
      for (const kind of kinds) {
        g.morphAttributes[kind] = morphNames.map((name) => {
          const idx = names.indexOf(name);
          const found = idx >= 0 ? src.morphAttributes[kind]?.[idx] : undefined;
          const arr = new Float32Array(count * 3);
          if (found) for (let i = 0; i < count; i++) { arr[i * 3] = found.getX(i); arr[i * 3 + 1] = found.getY(i); arr[i * 3 + 2] = found.getZ(i); }
          const out = new THREE.BufferAttribute(arr, 3);
          out.name = name;
          return out;
        });
      }
      g.morphTargetsRelative = true;
      return g;
    });
    for (const m of same) if (m.geometry.morphAttributes.position && !m.geometry.morphTargetsRelative) {
      console.warn('[rider] absolute morph targets not supported for merging:', m.name);
      return map;
    }

    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.SkinnedMesh(merged, first.material);
    mesh.name = (first.material as THREE.Material).name + '_merged';
    mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
    first.parent!.add(mesh);
    mesh.bind(first.skeleton, first.bindMatrix);
    mesh.updateMorphTargets();
    // mergeGeometries drops attribute names: restore the dictionary so corrective lookups by name work
    mesh.morphTargetDictionary = Object.fromEntries(morphNames.map((n, i) => [n, i]));
    for (const m of same) { map[m.name] = mesh; m.removeFromParent(); m.geometry.dispose(); }
    for (const g of geos) g.dispose();
  }
  return map;
}

/**
 * The distance (LOD1) meshes share the rider's materials but have no knee correctives, and a material used with and
 * without morph targets needs two shader programs (also in the shadow pass). Give them zero deltas with the same
 * layout: one program each, nothing to recompile when the LOD switches, the same picture.
 */
export function matchMorphTargets(root: THREE.Object3D): void {
  const skinned: THREE.SkinnedMesh[] = [], ref = new Map<THREE.Material, THREE.BufferGeometry>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || Array.isArray(m.material)) return;
    skinned.push(m);
    if (m.geometry.morphAttributes.position) ref.set(m.material, m.geometry);
  });
  for (const m of skinned) {
    const r = ref.get(m.material as THREE.Material);
    if (!r || m.geometry.morphAttributes.position) continue;
    const zero = new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3), 3);
    for (const kind of ['position', 'normal'] as const) if (r.morphAttributes[kind]) m.geometry.morphAttributes[kind] = r.morphAttributes[kind]!.map(() => zero);
    m.geometry.morphTargetsRelative = true;
    m.updateMorphTargets();
  }
}
