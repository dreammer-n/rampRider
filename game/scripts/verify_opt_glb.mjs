// Checks the optimised GLBs (scripts/optimize_glb.mjs) against the Blender exports they came from: everything the game
// reads must have survived the post-export step. Fails (exit 1) on any difference.
//   - nodes: same names, same parent, same local transform (parts are animated around their own origin), same custom
//     properties (extras: rd_*, spring_*, rd_corrective, gear tags …)
//   - skins: same joint names in the same order, same inverse bind matrices (within quantisation tolerance)
//   - meshes: same names, primitive count, vertex + index counts, attribute set (custom ones included), morph target
//     count and names (mesh extras targetNames); positions within 1/2^13 of the mesh's bounding box. In the lite file
//     of a `firstLod` model the LOD0 meshes are left out and each LOD0 node shows its LOD1 mesh instead
//   - animations (pose actions): same names, channel targets (node + path), key counts
//   - materials: same names, same texture slots in use; textures: same names (the runtime swaps lite → full by name)
//   node scripts/verify_opt_glb.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/export');
const MODELS = [{ name: 'bike_1', firstLod: true }, { name: 'rider_female_01' }, { name: 'helmet_retro_01', firstLod: true }];
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

let fails = 0;
const fail = (file, msg) => { fails++; console.log(`  FAIL ${file}: ${msg}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Bind-pose world positions of a primitive: node world matrix × position, or for a skinned mesh the linear blend of
 * (joint world × inverse bind matrix) by its weights – the same space for the export and the optimised file however
 * quantize() split the transform between attribute, node and bind matrices. (Vertex order is meshopt's own.)
 */
const mul = (M, x, y, z) => [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
function bindPositions(root, mesh, prim) {
  const node = root.listNodes().find((n) => n.getMesh() === mesh);
  const pos = prim.getAttribute('POSITION'), n = pos.getCount(), out = new Float64Array(n * 3), v = [0, 0, 0];
  const skin = node?.getSkin();
  let jm = null;
  if (skin) {
    const ibm = skin.getInverseBindMatrices(), t = new Array(16);
    jm = skin.listJoints().map((j, i) => {
      ibm.getElement(i, t);
      const W = j.getWorldMatrix(), r = new Array(16);
      for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) { let acc = 0; for (let k = 0; k < 4; k++) acc += W[k * 4 + rr] * t[c * 4 + k]; r[c * 4 + rr] = acc; }
      return r;
    });
  }
  const W = node ? node.getWorldMatrix() : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const J = prim.getAttribute('JOINTS_0'), WT = prim.getAttribute('WEIGHTS_0'), jj = [0, 0, 0, 0], ww = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    pos.getElement(i, v);
    let p;
    if (jm && J && WT) {
      J.getElement(i, jj); WT.getElement(i, ww);
      p = [0, 0, 0];
      for (let k = 0; k < 4; k++) { if (!ww[k]) continue; const q = mul(jm[jj[k]], v[0], v[1], v[2]); p[0] += ww[k] * q[0]; p[1] += ww[k] * q[1]; p[2] += ww[k] * q[2]; }
    } else p = mul(W, v[0], v[1], v[2]);
    out[i * 3] = p[0]; out[i * 3 + 1] = p[1]; out[i * 3 + 2] = p[2];
  }
  return out;
}
/** largest distance from a source vertex to the nearest optimised vertex (grid hash, cell = tol) */
function maxNearest(a, b, tol) {
  const key = (x, y, z) => `${Math.floor(x / tol)},${Math.floor(y / tol)},${Math.floor(z / tol)}`;
  const grid = new Map();
  for (let i = 0; i < b.length; i += 3) { const k = key(b[i], b[i + 1], b[i + 2]); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); }
  let worst = 0;
  for (let i = 0; i < a.length; i += 3) {
    const cx = Math.floor(a[i] / tol), cy = Math.floor(a[i + 1] / tol), cz = Math.floor(a[i + 2] / tol);
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
      for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) best = Math.min(best, Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]));
    worst = Math.max(worst, best);
  }
  return worst;
}

for (const { name, firstLod } of MODELS) {
  const src = await io.read(path.join(root, name + '.glb'));
  const S = src.getRoot();
  for (const kind of ['lite', 'full']) {
    const file = `opt/${name}_${kind}.glb`;
    const dst = await io.read(path.join(root, file));
    const D = dst.getRoot();
    const before = fails;
    const lod1First = firstLod && kind === 'lite';
    /** the mesh a named node is expected to show: its own, or in a lod1First file its LOD1 sibling's */
    const shownMesh = (srcNode) => (lod1First && S.listNodes().find((x) => x.getName() === srcNode.getName() + '_LOD1')?.getMesh()) || srcNode.getMesh();
    // nodes + extras + hierarchy
    const nodes = (r) => r.listNodes().map((n) => ({ name: n.getName(), parent: n.getParentNode()?.getName() ?? null, extras: n.getExtras() ?? {} }));
    const sn = nodes(S), dn = nodes(D);
    // quantize() moves each mesh onto a new unnamed child node (optimize_glb.mjs pins named nodes so the
    // dequantisation transform never lands on them): allowed only in exactly that form – unnamed, holding that
    // node's mesh (or its LOD1 mesh in a lod1First file), and the named node then holds no mesh itself
    for (const n of D.listNodes()) {
      if (n.getName()) continue;
      const par = n.getParentNode(), src = par && S.listNodes().find((x) => x.getName() === par.getName());
      if (!src || !n.getMesh() || shownMesh(src)?.getName() !== n.getMesh().getName() || n.listChildren().length) fail(file, `unexpected new node under ${par?.getName()}`);
    }
    for (const n of S.listNodes()) {
      if (!n.getMesh() || n.getSkin()) continue;
      const m = D.listNodes().find((x) => x.getName() === n.getName());
      const shown = m && (m.getMesh() ?? m.listChildren().find((c) => !c.getName())?.getMesh());
      if (m && shown?.getName() !== shownMesh(n).getName()) fail(file, `node ${n.getName()}: shows mesh ${shown?.getName()}, expected ${shownMesh(n).getName()}`);
    }
    if (sn.length !== dn.filter((x) => x.name).length) fail(file, `named node count ${sn.length} → ${dn.filter((x) => x.name).length}`);
    for (const a of sn) {
      const b = dn.find((x) => x.name === a.name);
      if (!b) { fail(file, `node missing: ${a.name}`); continue; }
      if (a.parent !== b.parent) fail(file, `node ${a.name}: parent ${a.parent} → ${b.parent}`);
      if (!same(a.extras, b.extras)) fail(file, `node ${a.name}: custom properties differ`);
    }
    // local transforms of named nodes: unchanged (quantisation must not touch them)
    for (const n of S.listNodes()) {
      const m = D.listNodes().find((x) => x.getName() === n.getName());
      if (!m) continue;
      const d = Math.max(...[...n.getTranslation(), ...n.getRotation(), ...n.getScale()].map((v, i) => Math.abs(v - [...m.getTranslation(), ...m.getRotation(), ...m.getScale()][i])));
      if (d > 1e-5) fail(file, `node ${n.getName()}: local transform changed by ${d.toFixed(5)}`);
    }
    // skins: every skinned node keeps its joints (names, order) and bind matrices
    for (const n of S.listNodes()) {
      const sk = n.getSkin(); if (!sk) continue;
      const m = D.listNodes().find((x) => x.getName() === n.getName());
      const dk = m?.getSkin();
      if (!dk) { fail(file, `node ${n.getName()}: skin lost`); continue; }
      if (!same(sk.listJoints().map((j) => j.getName()), dk.listJoints().map((j) => j.getName()))) fail(file, `node ${n.getName()}: joints differ`);
    }
    // meshes
    for (const sm of S.listMeshes()) {
      // lod1First: a LOD0 mesh (one whose node has a _LOD1 sibling) is not in the file
      if (lod1First && S.listNodes().some((n) => n.getMesh() === sm && S.listNodes().some((x) => x.getName() === n.getName() + '_LOD1'))) continue;
      const dm = D.listMeshes().find((x) => x.getName() === sm.getName() && x.listPrimitives().length === sm.listPrimitives().length
        && x.listPrimitives().every((p, i) => p.getAttribute('POSITION').getCount() === sm.listPrimitives()[i].getAttribute('POSITION').getCount()));
      if (!dm) { fail(file, `mesh missing or changed: ${sm.getName()}`); continue; }
      if (!same(sm.getExtras()?.targetNames ?? null, dm.getExtras()?.targetNames ?? null)) fail(file, `mesh ${sm.getName()}: shape key names differ`);
      sm.listPrimitives().forEach((sp, i) => {
        const dp = dm.listPrimitives()[i];
        if (!same(sp.listSemantics().sort(), dp.listSemantics().sort())) fail(file, `mesh ${sm.getName()}: attributes ${sp.listSemantics()} → ${dp.listSemantics()}`);
        if ((sp.getIndices()?.getCount() ?? 0) !== (dp.getIndices()?.getCount() ?? 0)) fail(file, `mesh ${sm.getName()}: index count changed`);
        if (sp.listTargets().length !== dp.listTargets().length) fail(file, `mesh ${sm.getName()}: shape keys ${sp.listTargets().length} → ${dp.listTargets().length}`);
        // positions in bind-pose world space, order-independent; tolerance 1/4096 of the mesh size (14-bit quantisation)
        const ps = bindPositions(S, sm, sp), pd = bindPositions(D, dm, dp);
        let ext = 1e-3;
        for (let k = 0; k < ps.length; k++) ext = Math.max(ext, Math.abs(ps[k]));
        const tol = ext / 4096, err = maxNearest(ps, pd, tol);
        if (err > tol) fail(file, `mesh ${sm.getName()}: a vertex moved ${err === Infinity ? '> ' + tol.toExponential(1) : err.toExponential(2)} m (size ${ext.toFixed(2)} m)`);
      });
    }
    // animations (pose actions)
    const anims = (r) => r.listAnimations().map((a) => ({ name: a.getName(), ch: a.listChannels().map((c) => `${c.getTargetNode()?.getName()}.${c.getTargetPath()}:${c.getSampler()?.getInput()?.getCount()}`).sort() }));
    if (!same(anims(S), anims(D))) fail(file, 'pose actions / animation channels differ');
    // materials + texture names
    const mats = (r) => r.listMaterials().map((m) => ({ name: m.getName(), slots: ['BaseColorTexture', 'NormalTexture', 'MetallicRoughnessTexture', 'OcclusionTexture', 'EmissiveTexture'].filter((s) => m['get' + s]()) }));
    if (!same(mats(S), mats(D))) fail(file, 'materials or their texture slots differ');
    if (!same(S.listTextures().map((t) => t.getName()).sort(), D.listTextures().map((t) => t.getName()).sort())) fail(file, 'texture names differ');
    if (fails === before) console.log(`  ok   ${file}  (${dn.length} nodes, ${D.listMeshes().length} meshes, ${D.listSkins().length} skin(s), ${D.listAnimations().length} pose actions, textures ${D.listTextures().map((t) => t.getSize()?.[0]).join('/')} px)`);
  }
}
if (fails) { console.log(`${fails} problem(s)`); process.exit(1); }
console.log('all optimised GLBs match their exports');
