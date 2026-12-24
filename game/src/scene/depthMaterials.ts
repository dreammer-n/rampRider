import * as THREE from 'three';

/**
 * Shadow-pass depth materials per shader variant. three.js uses ONE default depth material for every shadow caster,
 * so a scene mixing plain, instanced (rail posts) and skinned (rider) casters switches its program several times per
 * frame, and each switch rebuilds the program parameters (~25 KB of garbage per frame, measured; GC hitches on
 * throttled phones). Giving every variant its own copy keeps it on its program.
 * Same settings as three's default (plain MeshDepthMaterial; the shadow pass draws back faces of single-sided casters).
 * They are also known up front, so compileShadowPass() can compile them without blocking: three's own async compile
 * skips the shadow pass, which then compiled its shaders inside the first frame (≈ 0.5 s at 4× CPU slowdown).
 */
const depth = (name: string) => {
  const m = new THREE.MeshDepthMaterial({ side: THREE.BackSide });
  m.name = name;
  return m;
};
const DEPTH_PLAIN = depth('depth_plain');
export const DEPTH_SKINNED = depth('depth_skinned');
export const DEPTH_INSTANCED = depth('depth_instanced');
/** cut-out casters (map + alphaTest), one per texture */
const cutouts = new Map<THREE.Texture, THREE.MeshDepthMaterial>();

/** Call on every shadow caster after setting castShadow. */
export function useVariantDepth(o: THREE.Object3D): void {
  const m = o as THREE.Mesh;
  if ((m as THREE.SkinnedMesh).isSkinnedMesh) { m.customDepthMaterial = DEPTH_SKINNED; return; }
  if ((m as THREE.InstancedMesh).isInstancedMesh) { m.customDepthMaterial = DEPTH_INSTANCED; return; }
  const mat = m.material as THREE.MeshStandardMaterial;
  if (!mat.map || !(mat.alphaTest > 0)) { m.customDepthMaterial = DEPTH_PLAIN; return; }
  let c = cutouts.get(mat.map);
  if (!c) {
    c = depth('depth_cutout');
    c.map = mat.map;
    c.alphaTest = mat.alphaTest;
    cutouts.set(mat.map, c);
  }
  m.customDepthMaterial = c;
}

const compiled = new WeakSet<THREE.Material>();
/**
 * Start compiling the shadow-pass shaders of every caster under `root` that are not compiled yet (programsReady() tells
 * when they are done). Compiled in the state of the real shadow pass: into a render target, no fog, the scene's lights.
 */
function compileShadowPass(renderer: THREE.WebGLRenderer, root: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): void {
  const proxies = new THREE.Group();
  root.traverse((o) => {
    const m = o as THREE.Mesh, d = m.castShadow ? m.customDepthMaterial : undefined;
    if (!d || compiled.has(d)) return;
    compiled.add(d);
    const p = (m as THREE.SkinnedMesh).isSkinnedMesh ? new THREE.SkinnedMesh(m.geometry, d)
      : (m as THREE.InstancedMesh).isInstancedMesh ? new THREE.InstancedMesh(m.geometry, d, 1) : new THREE.Mesh(m.geometry, d);
    proxies.add(p);
  });
  if (!proxies.children.length) return;
  const fog = scene.fog, target = renderer.getRenderTarget(), rt = new THREE.WebGLRenderTarget(1, 1);
  scene.fog = null;
  renderer.setRenderTarget(rt);
  renderer.compile(proxies, camera, scene);
  renderer.setRenderTarget(target);
  scene.fog = fog;
  // The shadow pass copies each caster's map and face culling onto the depth material. Neither needs another shader here
  // (cut-outs have their own material), but on a material's first draw three would derive its program again from them:
  // mark the compiled program as current.
  for (const p of proxies.children as THREE.Mesh[]) {
    const d = p.material as THREE.Material;
    (renderer.properties.get(d) as { __version?: number }).__version = d.version;
  }
  rt.dispose();
}

/**
 * Start compiling every shader `root` needs (colour and shadow pass) in the light of `scene`, without waiting. The GPU
 * process compiles while the caller goes on; await programsReady() before drawing.
 */
export function startCompile(renderer: THREE.WebGLRenderer, root: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): void {
  renderer.compile(root, camera, root === scene ? null : scene);
  compileShadowPass(renderer, root, scene, camera);
}

const kept = new WeakSet<object>();
/**
 * Keep every shader program compiled so far for the rest of the session. A level change disposes its materials, and three
 * then deletes programs nobody uses: the next level compiled the very same ones again, inside its first frames (0.3 s on
 * a laptop). The number of different programs is small and fixed, so this cannot grow without end.
 */
export function keepPrograms(renderer: THREE.WebGLRenderer): void {
  for (const p of (renderer.info.programs ?? []) as unknown as { usedTimes: number }[]) if (!kept.has(p)) { kept.add(p); p.usedTimes++; }
}

/**
 * Resolves when every program requested so far is compiled. (renderer.compileAsync only waits for the last program of
 * each material: a material with plain and instanced users then stalled the first frame, ≈ 0.6 s on a laptop.)
 */
export async function programsReady(renderer: THREE.WebGLRenderer): Promise<void> {
  const ready = (p: unknown) => (p as { isReady(): boolean }).isReady();
  while (!(renderer.info.programs ?? []).every(ready)) await new Promise((r) => setTimeout(r, 10));
}
