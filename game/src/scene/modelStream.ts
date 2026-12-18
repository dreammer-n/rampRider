import type * as THREE from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Full-quality models, streamed in after gameReady. The first ride starts on the *_lite.glb files (256 px textures;
 * the bike and helmet also show their LOD1 mesh on the LOD0 nodes, scripts/optimize_glb.mjs). `url` is either
 *  - a *_full.glb (geometry: true): every LOD0 node gets its full-detail geometry, then every texture its full image
 *  - a textures-only *_tex.glb: every texture gets its full image.
 * Textures are matched by name and swapped in place (their Source), so every material using one – clones for the
 * garage, gear colours – changes with it; each is released on the GPU first because its storage was allocated at
 * the old size (three allocates immutable storage). Geometry is matched by glTF node name (userData.name) and
 * structure; the materials stay the lite ones (they carry the appearance patches). One step per frame: no spike.
 */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function texturesOf(m: THREE.Material, out: (t: THREE.Texture) => void): void {
  for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) out(v as THREE.Texture);
}

const nodeName = (o: THREE.Object3D) => (o.userData.name as string | undefined) ?? '';

/** the objects under a named glTF node down to its meshes (not into other named nodes), in a fixed order */
function ownChildren(o: THREE.Object3D): THREE.Object3D[] {
  return o.children.filter((c) => !nodeName(c));
}

/**
 * Give the lite subtree under one named node the full file's geometry: same structure (an unnamed child holding the
 * mesh, or a group of one mesh per primitive), local transforms copied (they carry each mesh's dequantisation).
 */
function swapGeometry(lite: THREE.Object3D, full: THREE.Object3D, top: boolean): boolean {
  const a = ownChildren(lite), b = ownChildren(full);
  if (a.length !== b.length) return false;
  const lm = lite as THREE.Mesh, fm = full as THREE.Mesh;
  if (!!lm.isMesh !== !!fm.isMesh) return false;
  for (let i = 0; i < a.length; i++) if (!swapGeometry(a[i], b[i], false)) return false;
  if (!top) { lite.position.copy(full.position); lite.quaternion.copy(full.quaternion); lite.scale.copy(full.scale); }
  if (lm.isMesh) { lm.geometry = fm.geometry; lm.geometry.computeBoundingSphere(); }
  return true;
}

export async function streamModel(loader: GLTFLoader, url: string, roots: THREE.Object3D[], opts: { geometry: boolean }): Promise<{ textures: number; parts: number }> {
  const g = await loader.loadAsync(url);
  let parts = 0;
  if (opts.geometry) {
    const full = new Map<string, THREE.Object3D>();
    g.scene.traverse((o) => { const n = nodeName(o); if (n && !/_LOD1/.test(n) && ownChildren(o).length) full.set(n, o); });
    const targets: [THREE.Object3D, THREE.Object3D][] = [];
    for (const root of roots) root.traverse((o) => { const f = full.get(nodeName(o)); if (f && f !== o) targets.push([o, f]); });
    for (const [lite, f] of targets) {
      await nextFrame();
      if (swapGeometry(lite, f, true)) parts++;
      else console.warn(`[ramp-rider] ${url}: ${nodeName(lite)} does not match the full model, kept as is`);
    }
  }
  const fullTex = new Map<string, THREE.Texture>();
  for (const m of (await g.parser.getDependencies('material')) as THREE.Material[]) texturesOf(m, (t) => { if (t.name) fullTex.set(t.name, t); });
  // lite textures in use, grouped by name (several Texture objects may share one image)
  const lite = new Map<string, Set<THREE.Texture>>();
  for (const root of roots) root.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) texturesOf(m, (t) => { if (fullTex.has(t.name) && fullTex.get(t.name) !== t) (lite.get(t.name) ?? lite.set(t.name, new Set()).get(t.name)!).add(t); });
  });
  let textures = 0;
  for (const [name, set] of lite) {
    await nextFrame();
    const img = fullTex.get(name)!.source.data;
    for (const t of set) {
      t.dispose();                 // GPU storage was made for the small image
      t.source.data = img;
      t.needsUpdate = true;        // new version: uploaded (at the new size) the next time it is drawn
    }
    textures++;
  }
  return { textures, parts };
}
