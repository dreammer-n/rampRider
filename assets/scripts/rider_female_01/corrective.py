"""Knee-bend correctives (Step 5 fix): boot back-rim fold + thigh compression against the boot top.
Shape keys corr_knee_L / corr_knee_R on boots_01 and body_female, driven by the thigh/shin angle:
0 at <=110 deg knee flex, 1 at 150 deg.  (Game: same mapping from the knee angle; see rd_corrective extras.)"""
import bpy, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

START, FULL = 110.0, 150.0

def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def _key(o, name):
    if not o.data.shape_keys: o.shape_key_add(name="Basis", from_mix=False)
    return o.data.shape_keys.key_blocks.get(name) or o.shape_key_add(name=name, from_mix=False)

def _eval_co(o, only_armature=True):
    sv = {m.name: m.show_viewport for m in o.modifiers}
    if only_armature:
        for m in o.modifiers:
            if m.type != 'ARMATURE': m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get(); oe = o.evaluated_get(dg)
    P = np.array([v.co[:] for v in oe.data.vertices]); M = np.array(o.matrix_world)
    for m in o.modifiers: m.show_viewport = sv[m.name]
    return P @ M[:3, :3].T + M[:3, 3]

def _bvh_world(o):
    sv = {m.name: m.show_viewport for m in o.modifiers}
    for m in o.modifiers:
        if m.type != 'ARMATURE': m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get(); oe = o.evaluated_get(dg)
    me = oe.data; M = o.matrix_world
    verts = [M @ v.co for v in me.vertices]; polys = [tuple(p.vertices) for p in me.polygons]
    for m in o.modifiers: m.show_viewport = sv[m.name]
    return BVHTree.FromPolygons(verts, polys)

def boot_key(rig, dback=0.012, ddown=0.024, h0=0.40):
    """rim at the back of the shaft folds down and flares back (like leather crushed by the thigh)."""
    bo = bpy.data.objects["boots_01"]; rest = np.array([v.co[:] for v in bo.data.vertices])
    for s, sg in (("L", 1), ("R", -1)):
        kb = _key(bo, f"corr_knee_{s}"); m = sg * rest[:, 0] > 0
        top = rest[m][rest[m][:, 2] > 0.42]; c = top[:, :2].mean(0)
        d = rest[:, :2] - c; n = np.linalg.norm(d, axis=1) + 1e-9; back = d[:, 1] / n
        ztop = rest[m][:, 2].max()
        w = ss(0.05, 0.9, back) * ss(h0, ztop, rest[:, 2]) * m
        b = rig.data.bones[f"shin_{s}"]; ax = np.array((b.tail_local - b.head_local).normalized())
        rad = np.zeros_like(rest); rad[:, :2] = d / n[:, None]
        kb.data.foreach_set("co", (rest + w[:, None] * (rad * dback + ax * ddown)).ravel())
    bo.data.update()

def _skin_mats(o, rig):
    """per-vertex 3x3 linear-blend matrix (pose) for the current pose."""
    names = [g.name for g in o.vertex_groups]
    mats = {}
    for i, n in enumerate(names):
        if n in rig.pose.bones:
            Mp = rig.matrix_world @ rig.pose.bones[n].matrix @ rig.data.bones[n].matrix_local.inverted() @ rig.matrix_world.inverted()
            mats[i] = np.array(Mp.to_3x3())
    S = np.zeros((len(o.data.vertices), 3, 3))
    for v in o.data.vertices:
        for g in v.groups:
            if g.group in mats: S[v.index] += g.weight * mats[g.group]
    return S

def body_key(rig, RT, margin=0.003, iters=3):
    """at full flex push thigh-weighted body verts that are inside the boot out to the boot surface,
    convert the push back to rest space through the skin matrices, smooth it."""
    body = bpy.data.objects["body_female"]; bo = bpy.data.objects["boots_01"]
    rest = np.array([v.co[:] for v in body.data.vertices]); n = len(rest)
    keyb = bo.data.shape_keys.key_blocks
    RT["reset"](); RT["F2"]("shin", FULL); bpy.context.view_layer.update()
    for s in "LR":
        keyb[f"corr_knee_{s}"].mute = False; keyb[f"corr_knee_{s}"].value = 1.0
        if body.data.shape_keys and f"corr_knee_{s}" in body.data.shape_keys.key_blocks:
            body.data.shape_keys.key_blocks[f"corr_knee_{s}"].value = 0.0
    bpy.context.view_layer.update()
    bvh = _bvh_world(bo); P = _eval_co(body)
    S = _skin_mats(body, rig)
    E = np.array([e.vertices[:] for e in body.data.edges])
    for s, sg in (("L", 1), ("R", -1)):
        gi = body.vertex_groups[f"thigh_{s}"].index
        wt = np.zeros(n)
        for v in body.data.vertices:
            for g in v.groups:
                if g.group == gi: wt[v.index] = g.weight
        cand = np.where((wt > 0.05) & (sg * rest[:, 0] > 0) & (rest[:, 2] < 0.75))[0]
        dW = np.zeros((n, 3))
        for i in cand:
            loc, nrm, _, d = bvh.find_nearest(Vector(P[i]))
            if loc is None or d > 0.06: continue
            sd = (Vector(P[i]) - loc).dot(nrm)
            if sd < margin: dW[i] = np.array(nrm) * (margin - sd)
        dR = np.zeros((n, 3))
        hit = np.where(np.abs(dW).sum(1) > 0)[0]
        for i in hit: dR[i] = np.linalg.solve(S[i], dW[i])
        # spread a little so the compression is a soft dent, not a step (only into thigh-weighted verts)
        msk = (wt > 0.05) & (sg * rest[:, 0] > 0)
        for _ in range(iters):
            acc = np.zeros((n, 3)); cnt = np.zeros(n)
            np.add.at(acc, E[:, 0], dR[E[:, 1]]); np.add.at(acc, E[:, 1], dR[E[:, 0]])
            np.add.at(cnt, E[:, 0], 1); np.add.at(cnt, E[:, 1], 1)
            avg = acc / np.maximum(cnt, 1)[:, None]
            mag_new = np.linalg.norm(avg, axis=1); mag_old = np.linalg.norm(dR, axis=1)
            take = msk & (mag_new > mag_old)
            dR[take] = avg[take]
        kb = _key(body, f"corr_knee_{s}")
        kb.data.foreach_set("co", (rest + dR).ravel())
        print(s, "pushed", len(hit), "max mm", round(float(np.linalg.norm(dW, axis=1).max()) * 1000, 1))
    body.data.update(); RT["reset"]()

def drivers(rig, objs=("boots_01", "body_female")):
    def rest_ang(s):
        a = rig.data.bones[f"thigh_{s}"].matrix_local.to_quaternion(); b = rig.data.bones[f"shin_{s}"].matrix_local.to_quaternion()
        return math.degrees(a.rotation_difference(b).angle)
    for on in objs:
        key = bpy.data.objects[on].data.shape_keys
        for s in "LR":
            kb = key.key_blocks[f"corr_knee_{s}"]; kb.driver_remove("value")
            fc = kb.driver_add("value"); dr = fc.driver; dr.type = 'SCRIPTED'
            v = dr.variables.new(); v.name = "k"; v.type = 'ROTATION_DIFF'
            v.targets[0].id = rig; v.targets[0].bone_target = f"thigh_{s}"
            v.targets[1].id = rig; v.targets[1].bone_target = f"shin_{s}"
            dr.expression = f"min(max((degrees(k)-{rest_ang(s):.2f}-{START})/{FULL - START},0.0),1.0)"
            for m in list(fc.modifiers): fc.modifiers.remove(m)
    for s in "LR":   # game-side description of the corrective, exported as extras on the shin bone
        for t in (rig.pose.bones[f"shin_{s}"], rig.data.bones[f"shin_{s}"]):
            t["rd_corrective"] = f'{{"shape":"corr_knee_{s}","meshes":["boots_01","body_female"],"start_deg":{START},"full_deg":{FULL},"measure":"thigh_shin_angle_from_rest"}}'

def run(rig, RT):
    boot_key(rig)
    for o in ("boots_01", "body_female"):
        ks = bpy.data.objects[o].data.shape_keys
        if ks:
            for kb in ks.key_blocks: kb.driver_remove("value")
    body_key(rig, RT)
    drivers(rig)

NS = dict(run=run, boot_key=boot_key, body_key=body_key, drivers=drivers)
