"""Step 5: rig_rider for rider_female_01 (A-pose rest = current mesh).
Bones: main ragdoll chain + soft (chest/glute) + hair_tail spring bones. Weights are computed (distance-to-bone
on the full body source, region + side filtered, mesh-smoothed), transferred to the suit/gear with per-asset rules.
Limits as Limit Rotation constraints, ragdoll/spring data as custom props (glTF extras)."""
import bpy, json, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

# ---------------------------------------------------------------- joints (left side, metres, world)
J = dict(
    pelvis=((0, 0.035, 0.950), (0, 0.012, 1.060)),
    spine=((0, 0.012, 1.060), (0, 0.000, 1.200)),
    chest=((0, 0.000, 1.200), (0, 0.025, 1.435)),
    neck=((0, 0.025, 1.435), (0, 0.022, 1.535)),
    head=((0, 0.022, 1.535), (0, 0.015, 1.700)),
    upperarm_L=((0.178, 0.072, 1.375), (0.378, 0.063, 1.165)),     # body pass 2: arm 0.38 -> 0.51 m
    forearm_L=((0.378, 0.063, 1.165), (0.5335, 0.036, 1.012)),
    hand_L=((0.5335, 0.036, 1.012), (0.5875, -0.008, 0.921)),
    thigh_L=((0.088, 0.030, 0.950), (0.078, 0.040, 0.520)),
    shin_L=((0.078, 0.040, 0.520), (0.052, 0.066, 0.105)),
    foot_L=((0.052, 0.066, 0.105), (0.057, -0.040, 0.025)),
    chest_soft_L=((0.080, -0.080, 1.285), (0.085, -0.133, 1.285)),
    glute_soft_L=((0.078, 0.092, 0.915), (0.080, 0.143, 0.915)),
    hair_tail_1=((0.002, 0.072, 1.532), (0.002, 0.091, 1.447)),
    hair_tail_2=((0.002, 0.091, 1.447), (0.000, 0.090, 1.345)),
)
# joints of the body before pass 2 (body2.py computes its weights on the stored original shape)
J0 = dict(J, upperarm_L=((0.160, 0.072, 1.375), (0.300, 0.066, 1.228)), forearm_L=((0.300, 0.066, 1.228), (0.424, 0.044, 1.106)),
          hand_L=((0.424, 0.044, 1.106), (0.478, 0.000, 1.015)), chest_soft_L=((0.080, -0.075, 1.285), (0.085, -0.125, 1.285)),
          glute_soft_L=((0.078, 0.085, 0.915), (0.080, 0.130, 0.915)))
PARENT = dict(pelvis=None, spine="pelvis", chest="spine", neck="chest", head="neck",
              upperarm="chest", forearm="upperarm", hand="forearm", thigh="pelvis", shin="thigh", foot="shin",
              chest_soft="chest", glute_soft="pelvis", hair_tail_1="head", hair_tail_2="hair_tail_1")
CONNECT = {"spine", "chest", "neck", "head", "forearm", "hand", "shin", "foot", "hair_tail_2"}
MAIN = ["pelvis", "spine", "chest", "neck", "head", "upperarm_L", "forearm_L", "hand_L", "thigh_L", "shin_L", "foot_L",
        "upperarm_R", "forearm_R", "hand_R", "thigh_R", "shin_R", "foot_R"]
SOFT = ["chest_soft_L", "chest_soft_R", "glute_soft_L", "glute_soft_R"]
HAIR = ["hair_tail_1", "hair_tail_2"]

def base(n): return n[:-2] if n[-2:] in ("_L", "_R") else n
def mirror(n): return n[:-1] + ("R" if n[-1] == "L" else "L")

def joints():
    out = {}
    for n, (h, t) in J.items():
        out[n] = (Vector(h), Vector(t))
        if n.endswith("_L"):
            out[mirror(n)] = (Vector((-h[0], h[1], h[2])), Vector((-t[0], t[1], t[2])))
    return out

def build(name="rig_rider"):
    old = bpy.data.objects.get(name)
    if old: bpy.data.objects.remove(old)
    if bpy.data.armatures.get(name): bpy.data.armatures.remove(bpy.data.armatures[name])
    arm = bpy.data.armatures.new(name); ob = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(ob)
    arm.display_type = 'OCTAHEDRAL'; ob.show_in_front = True
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    JJ = joints(); eb = arm.edit_bones
    order = ["pelvis", "spine", "chest", "neck", "head"] + [n for n in JJ if n not in ("pelvis", "spine", "chest", "neck", "head")]
    for n in order:
        h, t = JJ[n]; b = eb.new(n); b.head = h; b.tail = t
        fwd = Vector((0, -1, 0))
        if base(n) == "foot": fwd = Vector((0, 0, 1))
        b.align_roll(fwd)
    for n in order:
        p = PARENT.get(base(n), PARENT.get(n))
        if p:
            pn = p + n[-2:] if (n[-2:] in ("_L", "_R") and p not in ("chest", "pelvis", "head")) else p
            eb[n].parent = eb[pn]
            eb[n].use_connect = base(n) in CONNECT and (eb[pn].tail - eb[n].head).length < 1e-4
    bpy.ops.object.mode_set(mode='OBJECT')
    for n in arm.bones: n.use_deform = True
    return ob

# ---------------------------------------------------------------- weights
def seg_dist(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + np.outer(t, ab)), axis=1), t

def mesh_arrays(o):
    me = o.data; M = np.array(o.matrix_world)
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
    ev = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get("vertices", ev)
    return co, ev.reshape(-1, 2)

def smooth_w(W, E, iters=8, alpha=0.5, mask=None):
    n = len(W)
    for _ in range(iters):
        S = np.zeros_like(W); c = np.zeros(n)
        np.add.at(S, E[:, 0], W[E[:, 1]]); np.add.at(S, E[:, 1], W[E[:, 0]])
        np.add.at(c, E[:, 0], 1); np.add.at(c, E[:, 1], 1)
        A = np.where(c[:, None] > 0, S / np.maximum(c, 1)[:, None], W)
        Wn = W * (1 - alpha) + A * alpha
        if mask is not None: Wn = Wn * mask
        W = Wn / np.maximum(Wn.sum(1, keepdims=True), 1e-9)
    return W

def limit4(W, k=4):
    if W.shape[1] > k:
        idx = np.argsort(-W, axis=1)[:, k:]
        np.put_along_axis(W, idx, 0, axis=1)
    return W / np.maximum(W.sum(1, keepdims=True), 1e-9)

REGION = {0: ["pelvis", "spine", "chest", "neck", "upperarm", "thigh", "shin"],
          1: ["head", "neck"], 2: ["head"], 3: ["head"],
          4: ["chest", "upperarm", "forearm", "hand"], 5: ["forearm", "hand"],
          6: ["thigh", "shin", "foot"], 7: ["shin", "foot"]}

def allowed_mask(co, part, bones):
    m = np.zeros((len(co), len(bones)), bool)
    for j, b in enumerate(bones):
        side = b[-2:] if b[-2:] in ("_L", "_R") else None
        reg = np.array([base(b) in REGION.get(int(p), []) for p in part])
        if side == "_L": sm = co[:, 0] > -0.012
        elif side == "_R": sm = co[:, 0] < 0.012
        else: sm = np.ones(len(co), bool)
        m[:, j] = reg & sm
    return m

def source_weights(src, bones=MAIN, power=4.0):
    co, E = mesh_arrays(src)
    part = np.empty(len(co), np.int32); src.data.attributes["part"].data.foreach_get("value", part)
    JJ = joints(); D = np.zeros((len(co), len(bones)))
    for j, b in enumerate(bones):
        h, t = JJ[b]; D[:, j], _ = seg_dist(co, np.array(h), np.array(t))
    mask = allowed_mask(co, part, bones)
    W = mask / np.maximum(D, 0.004) ** power
    keep = np.argsort(-W, axis=1)[:, 3:]; np.put_along_axis(W, keep, 0, axis=1)
    W = W / np.maximum(W.sum(1, keepdims=True), 1e-12)
    W = smooth_w(W, E, iters=10, alpha=0.5, mask=mask)
    return co, E, part, limit4(W)

def transfer(src_co, src_tris, Wsrc, P):
    """nearest-surface barycentric interpolation of source weights at points P."""
    bvh = BVHTree.FromPolygons([Vector(c) for c in src_co], src_tris.tolist())
    out = np.zeros((len(P), Wsrc.shape[1]))
    from mathutils.geometry import barycentric_transform
    for i, p in enumerate(P):
        loc, n, fi, d = bvh.find_nearest(Vector(p))
        a, b, c = src_tris[fi]
        A, B, Cc = Vector(src_co[a]), Vector(src_co[b]), Vector(src_co[c])
        bc = barycentric_transform(loc, A, B, Cc, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
        w = np.clip(np.array(bc[:]), 0, None); w /= max(w.sum(), 1e-9)
        out[i] = w[0] * Wsrc[a] + w[1] * Wsrc[b] + w[2] * Wsrc[c]
    return out

def tris_of(o):
    me = o.data; me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get("vertices", t)
    return t.reshape(-1, 3)

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def write_groups(o, bones, W, rig, thr=0.002):
    o.vertex_groups.clear()
    vg = [o.vertex_groups.new(name=b) for b in bones]
    for j, g in enumerate(vg):
        idx = np.where(W[:, j] > thr)[0]
        for i in idx: g.add([int(i)], float(W[i, j]), 'REPLACE')
    for m in [m for m in o.modifiers if m.type == 'ARMATURE']: o.modifiers.remove(m)
    m = o.modifiers.new("rig", "ARMATURE"); m.object = rig
    o.modifiers.move(o.modifiers.find(m.name), 0)
    o.parent = rig; o.matrix_parent_inverse = rig.matrix_world.inverted()

def renorm(W, bones, keep):
    """zero all columns not in keep, renormalise (falls back to the first keep bone)."""
    m = np.array([b in keep for b in bones]); W = W * m
    s = W.sum(1); z = s < 1e-6
    if z.any(): W[z, bones.index(keep[0])] = 1.0
    return W / np.maximum(W.sum(1, keepdims=True), 1e-9)

ALL = MAIN + SOFT + HAIR

def add_soft(co, W, bones, centre, R, A, name, extra_mask=None):
    d = np.linalg.norm(co - np.array(centre), axis=1); w = A * ss(R, 0, d)
    if extra_mask is not None: w = w * extra_mask
    j = bones.index(name)
    W = W * (1 - w)[:, None]; W[:, j] += w
    return W

NS = dict(J=J, joints=joints, build=build, source_weights=source_weights, transfer=transfer, tris_of=tris_of,
          write_groups=write_groups, renorm=renorm, smooth_w=smooth_w, limit4=limit4, add_soft=add_soft,
          mesh_arrays=mesh_arrays, seg_dist=seg_dist, ss=ss, MAIN=MAIN, SOFT=SOFT, HAIR=HAIR, ALL=ALL, base=base)
