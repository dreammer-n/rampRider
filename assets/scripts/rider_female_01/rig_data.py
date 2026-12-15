"""Step 5.4-5.6: Limit Rotation constraints (local, XYZ euler, relative to the A-pose rest), ragdoll + spring
custom properties (exported as glTF extras)."""
import bpy, json, math
import numpy as np
from mathutils import Vector, Matrix, Euler

MASS = dict(head=4.6, neck=1.1, chest=12.67, spine=8.6, pelvis=9.89, upperarm=2.17, forearm=1.43, hand=0.4,
            thigh=6.52, shin=3.45, foot=1.2)     # body pass 2b (fuller): total 67.2 kg
SHAPE = dict(head="sphere", hand="box", foot="box")
SPRING = dict(chest_soft=(60, 8, 2.5), glute_soft=(70, 9, 2.0), hair_tail_1=(25, 4, 15), hair_tail_2=(25, 4, 15))
A_POSE_ABD = 44.0     # shoulder abduction of the rest pose (deg): anatomical out/in limits are shifted by it

def base(n): return n[:-2] if n[-2:] in ("_L", "_R") else n

def semantic(n):
    """per bone: list of (axis, positive-direction world vector or None, (neg_limit, pos_limit) in the semantic sense)."""
    side = 1 if n.endswith("_L") else -1
    fwd, back, up = Vector((0, -1, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)); out = Vector((side, 0, 0))
    b = base(n)
    if b == "thigh":   return [("X", fwd, (30, 120)), ("Z", out, (25, 45)), ("Y", None, (40, 40))]
    if b == "shin":    return [("X", back, (0, 150)), ("Y", None, (0, 0)), ("Z", None, (0, 0))]
    if b == "upperarm":return [("X", fwd, (60, 170)), ("Z", up, (40 + A_POSE_ABD, 160 - A_POSE_ABD)), ("Y", None, (90, 90))]
    if b == "forearm": return [("X", fwd, (0, 145)), ("Y", None, (80, 80)), ("Z", None, (0, 0))]
    if b == "hand":    return [("X", None, (45, 45)), ("Z", None, (45, 45)), ("Y", None, (0, 0))]
    if b == "foot":    return [("X", None, (45, 45)), ("Y", None, (45, 45)), ("Z", None, (0, 0))]
    if b in ("spine", "chest"): return [("X", None, (30, 30)), ("Z", None, (30, 30)), ("Y", None, (25, 25))]
    if b == "neck":    return [("X", None, (40, 40)), ("Z", None, (40, 40)), ("Y", None, (60, 60))]
    if b == "head":    return [("X", None, (30, 30)), ("Z", None, (30, 30)), ("Y", None, (30, 30))]
    return []

def axis_sign(rig, pb, axis, want):
    """+1 if a positive rotation about the local axis moves the bone tail along `want`."""
    pb.rotation_mode = 'XYZ'; e = [0.0, 0.0, 0.0]
    t0 = (rig.matrix_world @ pb.tail).copy()
    e["XYZ".index(axis)] = math.radians(10); pb.rotation_euler = e; bpy.context.view_layer.update()
    t1 = (rig.matrix_world @ pb.tail).copy(); pb.rotation_euler = (0, 0, 0); bpy.context.view_layer.update()
    return 1 if (t1 - t0).dot(want) > 0 else -1

def limits(rig):
    """returns {bone: {'X':(min,max), ...}} in degrees (local euler) and adds Limit Rotation constraints."""
    out = {}
    for pb in rig.pose.bones:
        sem = semantic(pb.name)
        if not sem: continue
        for c in [c for c in pb.constraints if c.type == 'LIMIT_ROTATION']: pb.constraints.remove(c)
        lim = {}
        for axis, want, (neg, pos) in sem:
            if want is None: lim[axis] = (-neg, pos)
            else:
                s = axis_sign(rig, pb, axis, want)
                lim[axis] = (-neg, pos) if s > 0 else (-pos, neg)
        c = pb.constraints.new('LIMIT_ROTATION'); c.name = "rd_limit"; c.owner_space = 'LOCAL'
        for ax in "XYZ":
            lo, hi = lim.get(ax, (0, 0))
            setattr(c, f"use_limit_{ax.lower()}", True)
            setattr(c, f"min_{ax.lower()}", math.radians(lo)); setattr(c, f"max_{ax.lower()}", math.radians(hi))
        out[pb.name] = {ax: lim.get(ax, (0, 0)) for ax in "XYZ"}
    return out

def collect(rig, objs, bone, thr=0.5):
    """world points dominantly weighted to `bone` across the skinned meshes."""
    P = []
    for o in objs:
        g = o.vertex_groups.get(bone)
        if not g: continue
        M = o.matrix_world
        for v in o.data.vertices:
            for ge in v.groups:
                if ge.group == g.index and ge.weight >= thr: P.append((M @ v.co)[:]); break
    return np.array(P)

def colliders(rig, objs):
    res = {}
    for b in rig.data.bones:
        nm = b.name; bb = base(nm)
        if bb not in MASS: continue
        P = collect(rig, objs, nm)
        Ml = (rig.matrix_world @ b.matrix_local); Mi = np.array(Ml.inverted())
        L = P @ Mi[:3, :3].T + Mi[:3, 3]                      # bone local: Y along the bone, 0..length
        shape = SHAPE.get(bb, "capsule")
        if shape == "sphere":
            c = L.mean(0); r = float(np.percentile(np.linalg.norm(L - c, axis=1), 90))
            res[nm] = dict(rd_shape="sphere", rd_radius=round(r, 4), rd_length=0.0, rd_center=[round(x, 4) for x in c])
        elif shape == "box":
            lo = np.percentile(L, 3, axis=0); hi = np.percentile(L, 97, axis=0); c = (lo + hi) / 2; he = (hi - lo) / 2
            res[nm] = dict(rd_shape="box", rd_radius=round(float(max(he[0], he[2])), 4), rd_length=round(float(2 * he[1]), 4),
                           rd_half_extents=[round(float(x), 4) for x in he], rd_center=[round(float(x), 4) for x in c])
        else:
            y = L[:, 1]; r_xz = np.hypot(L[:, 0], L[:, 2])
            mid = (y > 0.15 * b.length) & (y < 0.85 * b.length)
            r = float(np.percentile(r_xz[mid] if mid.sum() > 8 else r_xz, 60))
            y0, y1 = 0.0, b.length
            length = max(y1 - y0, 0.0)                         # distance between the two hemisphere centres
            res[nm] = dict(rd_shape="capsule", rd_radius=round(r, 4), rd_length=round(length, 4),
                           rd_center=[0.0, round(b.length / 2, 4), 0.0])
    return res

def write_props(rig, lim, col):
    tot = 0.0
    for b in rig.data.bones:
        pb = rig.pose.bones[b.name]; nm = b.name; bb = base(nm)
        for k in list(pb.keys()): del pb[k]
        if bb in MASS:
            d = dict(col[nm]); d["rd_mass"] = MASS[bb]; tot += MASS[bb]
            d["rd_limits"] = json.dumps({"space": "local_euler_XYZ_from_rest_deg",
                                         **{ax.lower(): [round(v, 1) for v in lim.get(nm, {}).get(ax, (0, 0))] for ax in "XYZ"}}
                                        if nm in lim else {"space": "free_root"})
            d["rd_ragdoll"] = True
        else:
            k = bb if bb in SPRING else nm
            st, dmp, off = SPRING[k]
            d = dict(spring_stiffness=float(st), spring_damping=float(dmp), spring_max_offset_cm=float(off), rd_ragdoll=False)
        for k, v in d.items():
            pb[k] = v; b[k] = v                                # pose bone + bone (exporter reads either)
    return tot

NS = dict(limits=limits, colliders=colliders, write_props=write_props, collect=collect, MASS=MASS)

def collider_meshes(rig, coll_name="_colliders"):
    """wire meshes built only from the stored rd_* props (what the game will build)."""
    import bmesh
    coll = bpy.data.collections.get(coll_name)
    if coll:
        for o in list(coll.objects): bpy.data.objects.remove(o)
    else:
        coll = bpy.data.collections.new(coll_name); bpy.context.scene.collection.children.link(coll)
    mt = bpy.data.materials.get("_col") or bpy.data.materials.new("_col"); mt.use_nodes = True
    nt = mt.node_tree; nt.nodes.clear(); out = nt.nodes.new("ShaderNodeOutputMaterial"); em = nt.nodes.new("ShaderNodeEmission")
    em.inputs[0].default_value = (1.0, 0.25, 0.05, 1); em.inputs[1].default_value = 3.0; nt.links.new(em.outputs[0], out.inputs[0])
    made = []
    for b in rig.data.bones:
        pb = rig.pose.bones[b.name]
        if not pb.get("rd_ragdoll"): continue
        shp = pb["rd_shape"]; r = pb["rd_radius"]; L = pb["rd_length"]; c = Vector(pb.get("rd_center", [0, 0, 0]))
        bm = bmesh.new()
        if shp == "box":
            he = pb["rd_half_extents"]; bmesh.ops.create_cube(bm, size=1.0)
            from mathutils import Quaternion
            q = Quaternion(pb.get("rd_box_rotation", [1, 0, 0, 0]))
            for v in bm.verts: v.co = q @ Vector((v.co.x * 2 * he[0], v.co.y * 2 * he[1], v.co.z * 2 * he[2]))
        else:
            bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r)
            for v in bm.verts:                                   # sphere poles along local Z -> rotate to Y, stretch
                v.co = Vector((v.co.x, v.co.z, -v.co.y))
                if shp == "capsule": v.co.y += (L / 2 if v.co.y > 0 else -L / 2)
        me = bpy.data.meshes.new("col_" + b.name); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new("col_" + b.name, me); coll.objects.link(o)
        o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = b.name
        bpy.context.view_layer.update()
        o.matrix_world = rig.matrix_world @ b.matrix_local @ Matrix.Translation(c)
        w = o.modifiers.new("w", "WIREFRAME"); w.thickness = 0.0025; w.use_replace = True
        me.materials.append(mt); made.append(o.name)
    return made

NS.update(collider_meshes=collider_meshes)

def foot_boxes_flat(rig, objs):
    """Step-5 fix: foot boxes sit flat on the sole. The box gets its own rotation (rd_box_rotation, quaternion
    w,x,y,z in the bone's local frame) so in the rest pose it is world-aligned (Z up, Y along the foot);
    bottom face exactly at the lowest sole point."""
    from mathutils import Quaternion
    out = {}
    for s in ("L", "R"):
        nm = f"foot_{s}"; b = rig.data.bones[nm]
        P = np.vstack([collect(rig, objs, nm, 0.5)])
        bo = bpy.data.objects["boots_01"]; Mb = np.array(bo.matrix_world)       # include the whole sole of the boot
        g = bo.vertex_groups[nm]
        Q = np.array([(bo.matrix_world @ v.co)[:] for v in bo.data.vertices
                      if any(x.group == g.index and x.weight > 0.3 for x in v.groups)])
        P = np.vstack([P, Q])
        Ml = rig.matrix_world @ b.matrix_local
        # world-aligned frame, yaw follows the foot direction projected on the ground
        d = (Ml.to_3x3() @ Vector((0, 1, 0))); d.z = 0; d.normalize()
        yv = d; zv = Vector((0, 0, 1)); xv = yv.cross(zv).normalized()
        Rw = Matrix((xv, yv, zv)).transposed()                                # box frame -> world
        L = P @ np.array(Rw)                                                   # world -> box frame (rotation only)
        lo = np.percentile(L, 2, axis=0); hi = np.percentile(L, 98, axis=0)
        lo[2] = L[:, 2].min()                                                  # bottom = sole
        c_box = (lo + hi) / 2; he = (hi - lo) / 2
        c_world = Vector(np.array(Rw) @ c_box)
        c_local = Ml.inverted() @ c_world
        q = (Ml.to_3x3().inverted() @ Rw).to_quaternion()
        d_ = dict(rd_center=[round(x, 4) for x in c_local], rd_half_extents=[round(float(x), 4) for x in he],
                  rd_box_rotation=[round(x, 5) for x in q], rd_radius=round(float(max(he[0], he[2])), 4),
                  rd_length=round(float(2 * he[1]), 4))
        for t in (rig.pose.bones[nm], b):
            for k, v in d_.items(): t[k] = v
        out[nm] = d_
    return out
NS.update(foot_boxes_flat=foot_boxes_flat)

def forearm_twist_order(rig):
    """Step-6 fix: forearm pronation/supination is a twist about the forearm's own axis AFTER the elbow flex
    -> Limit Rotation euler order YXZ (Y applied first). rd_limits gets "order":"YXZ" for the forearms
    (all other bones stay XYZ; the JSON now always carries its order)."""
    for pb in rig.pose.bones:
        if "rd_limits" not in pb: continue
        d = json.loads(pb["rd_limits"])
        if "x" not in d: continue
        order = "YXZ" if pb.name.startswith("forearm") else "XYZ"
        d["order"] = order; d["space"] = "local_euler_from_rest_deg"
        s = json.dumps(d); pb["rd_limits"] = s; rig.data.bones[pb.name]["rd_limits"] = s
        for c in pb.constraints:
            if c.type == 'LIMIT_ROTATION': c.euler_order = order
NS.update(forearm_twist_order=forearm_twist_order)
