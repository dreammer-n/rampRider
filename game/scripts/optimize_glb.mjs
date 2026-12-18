// Post-export GLB optimisation (CLAUDE.md rule 7: a scripted step after the Blender export; design / rig changes still
// go through Blender). Reads assets/export/<name>.glb (never changed) and writes, per model:
//   assets/export/opt/<name>_lite.glb  first-load file: quantised geometry (KHR_mesh_quantization) + meshopt, textures
//                                      downscaled (WebP) – what the game loads before gameReady. Models marked
//                                      `firstLod` also show their LOD1 mesh in place of LOD0 here (bike, helmet)
//   assets/export/opt/<name>_full.glb  the same geometry at full detail + the original full-size textures. Streamed
//                                      in after gameReady for `firstLod` models: the game swaps the LOD0 geometry
//                                      and every texture (src/scene/modelStream.ts)
//   assets/export/opt/<name>_tex.glb   only the materials + full-size textures: streamed in after gameReady for the
//                                      other models; the game swaps each lite texture's image for the one with the
//                                      same name
// Everything else is kept as exported: node names and transforms (quantisation puts its offset/scale on an extra
// unnamed child node that holds the mesh, never on a named node: parts like wheels and the rear shock are animated
// around their own origin), custom properties (rd_*, spring_*, rd_corrective,
// gear tags), skin + joints, shape keys (morph targets + names), pose actions, materials, LOD meshes.
// Then run scripts/verify_opt_glb.mjs (also run by `npm run assets:opt`) to check that.
//   node scripts/optimize_glb.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { quantize, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/export');
const out = path.join(root, 'opt');
mkdirSync(out, { recursive: true });

// first-load texture size per model (px, longest side) and WebP quality
const MODELS = [
  { name: 'bike_1', lite: 256, firstLod: true },
  { name: 'rider_female_01', lite: 256 },
  { name: 'helmet_retro_01', lite: 256, firstLod: true },
];
const QUALITY = 78;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// geometry: positions 14 bit, normals 8 (gltfpack's default), UVs 12, weights 8 (meshopt's own filters on top); custom float attributes
// (_GEAR) stay as they are
/** named mesh nodes without children get a temporary child, so quantize moves their mesh onto a new unnamed child
 * node instead of changing the named node's own transform */
const PIN = '__pin__';
const pinNamed = () => (doc) => {
  for (const n of doc.getRoot().listNodes()) if (n.getName() && n.getMesh() && !n.getSkin() && n.listChildren().length === 0) n.addChild(doc.createNode(PIN));
};
const unpin = () => (doc) => { for (const n of doc.getRoot().listNodes()) if (n.getName() === PIN) n.dispose(); };
/** first-load detail: each LOD0 node shows its LOD1 mesh (the LOD0 mesh data is left out of the file) */
const lod1First = () => (doc) => {
  const nodes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
  for (const [name, n] of nodes) {
    const l1 = nodes.get(name + '_LOD1');
    if (!n.getMesh() || !l1?.getMesh()) continue;
    const old = n.getMesh();
    n.setMesh(l1.getMesh());
    if (old.listParents().filter((p) => p.propertyType === 'Node').length === 0) {
      for (const prim of old.listPrimitives()) {
        for (const a of [prim.getIndices(), ...prim.listAttributes()]) if (a && a.listParents().length <= 2) a.dispose();
        prim.dispose();
      }
      old.dispose();
    }
  }
};
const geometry = [
  pinNamed(),
  quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeWeight: 8, pattern: /^(POSITION|NORMAL|TANGENT|TEXCOORD_\d|JOINTS_\d|WEIGHTS_\d)$/ }),
  unpin(),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
];

const kb = (f) => (statSync(f).size / 1024).toFixed(0).padStart(5);
for (const m of MODELS) {
  const src = path.join(root, m.name + '.glb');
  for (const kind of ['lite', 'full']) {
    const doc = await io.read(src);
    const steps = [...geometry];
    if (kind === 'lite') steps.unshift(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [m.lite, m.lite], quality: QUALITY }));
    if (kind === 'lite' && m.firstLod) steps.unshift(lod1First());
    await doc.transform(...steps);
    const dst = path.join(out, `${m.name}_${kind}.glb`);
    await io.write(dst, doc);
    console.log(`${kb(src)} KiB  ${m.name}.glb  →  ${kb(dst)} KiB  opt/${m.name}_${kind}.glb`);
  }
  // textures only: drop scenes, nodes, meshes, skins, animations and their accessors; materials + textures stay
  const doc = await io.read(src);
  const r = doc.getRoot();
  for (const list of [r.listAnimations(), r.listScenes(), r.listNodes(), r.listSkins(), r.listMeshes(), r.listAccessors()]) for (const x of list) x.dispose();
  for (const ext of r.listExtensionsUsed()) if (['EXT_meshopt_compression', 'KHR_mesh_quantization'].includes(ext.extensionName)) ext.dispose();
  const dst = path.join(out, `${m.name}_tex.glb`);
  await io.write(dst, doc);
  console.log(`${kb(src)} KiB  ${m.name}.glb  →  ${kb(dst)} KiB  opt/${m.name}_tex.glb  (${r.listMaterials().length} materials, ${r.listTextures().length} textures)`);
}
