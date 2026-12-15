"""Step 6: riding poses on bike_1 as single-frame Actions on rig_rider.
Convention: rig_rider object stays at the bike origin (bike_1 root); the pose moves the pelvis bone. In the game,
parent the rider root to the bike root (same origin) and play/blend the ride_* actions.

Pipeline per pose: pelvis placement -> torso/neck/head -> legs (IK to the pegs, foot sole levelled on the peg)
-> arms (IK to the grips, finger curl wrapped round the grip) -> head levelled -> ponytail aim
-> joint-limit check -> contact + clipping check -> key every bone into its own Action."""
import bpy, math, json
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree

RIDER = ["body_female", "collar_01", "zip_01", "belt_01", "gloves_01", "boots_01", "hair_female_01", "helmet_retro_01"]
BIKE = ["bk_bike_body", "bk_fork", "bk_wheel_front", "bk_wheel_rear", "bk_swingarm", "bk_shock_rear"]
PEG_DX = [0.0]            # contact shift along the peg (outward), per pose
HOLE = 0.080, 0.012          # grip hole in the glove finger curl: along the hand (Y), towards the palm (X)
ARCH = None                  # boot arch contact point, foot local (computed)

def rig(): return bpy.data.objects["rig_rider"]
def upd(): bpy.context.view_layer.update()
def W(name): return bpy.data.objects[name].matrix_world.translation.copy()
def sgn(s): return 1 if s == "L" else -1

# ------------------------------------------------------------------ basic pose ops
def reset():
    r = rig(); r.location = (0, 0, 0); r.rotation_euler = (0, 0, 0); r.animation_data_clear() if r.animation_data else None
    for pb in r.pose.bones:
        pb.rotation_mode = 'XYZ'; pb.rotation_euler = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
        for c in [c for c in pb.constraints if c.name.startswith("_")]: pb.constraints.remove(c)
        pb.use_ik_limit_x = pb.use_ik_limit_y = pb.use_ik_limit_z = False
        pb.lock_ik_x = pb.lock_ik_y = pb.lock_ik_z = False
    upd()

def rot_about(bone, axis, deg, pivot=None):
    pb = rig().pose.bones[bone]; upd()
    M = pb.matrix.copy(); h = M.translation.copy() if pivot is None else Vector(pivot)
    R = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, Vector(axis).normalized()) @ Matrix.Translation(-h)
    pb.matrix = R @ M; upd()

def bend(bone, fwd=0.0, side=0.0, twist=0.0):
    """fwd: + bends forward (about world X); side: + bends to the rider's left (+X); twist: + turns to the left."""
    if fwd: rot_about(bone, (1, 0, 0), fwd)
    if side: rot_about(bone, (0, 1, 0), side)
    if twist:
        pb = rig().pose.bones[bone]; upd(); rot_about(bone, (pb.tail - pb.head), twist)

def place_pelvis(pos, pitch=0.0, roll=0.0, yaw=0.0):
    """pelvis head to `pos` (world); pitch + = forward tilt, roll + = lean left, yaw + = turn left."""
    r = rig(); pb = r.pose.bones["pelvis"]; b = r.data.bones["pelvis"]; h = b.head_local
    R = (Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(roll), 4, 'Y')
         @ Matrix.Rotation(math.radians(pitch), 4, 'X'))
    pb.matrix = Matrix.Translation(Vector(pos)) @ R @ Matrix.Translation(-h) @ b.matrix_local; upd()

def set_world_rot(bone, R3, keep_head=True):
    pb = rig().pose.bones[bone]; upd(); h = pb.head.copy()
    M = R3.to_4x4(); M.translation = h; pb.matrix = M; upd()

def basis_euler(bone):
    return rig().pose.bones[bone].matrix_basis.to_euler('XYZ')

def level_head(pitch=0.0, yaw=0.0, roll=0.0, neck_share=0.5):
    """turn neck+head so the head's world orientation = rest orientation rotated by (pitch fwd, roll, yaw)."""
    r = rig(); upd()
    want = (Matrix.Rotation(math.radians(yaw), 3, 'Z') @ Matrix.Rotation(math.radians(roll), 3, 'Y')
            @ Matrix.Rotation(math.radians(pitch), 3, 'X')) @ r.data.bones["head"].matrix_local.to_3x3()
    cur = r.pose.bones["head"].matrix.to_3x3()
    d = (want @ cur.inverted()).to_quaternion()
    ax, ang = d.axis, d.angle
    rot_about("neck", ax, math.degrees(ang) * neck_share)
    cur = r.pose.bones["head"].matrix.to_3x3(); d = (want @ cur.inverted()).to_quaternion()
    rot_about("head", d.axis, math.degrees(d.angle))

# ------------------------------------------------------------------ IK (Blender IK, baked)
def _empty(name, loc):
    e = bpy.data.objects.get(name) or bpy.data.objects.new(name, None)
    if e.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(e)
    e.location = loc; e.hide_render = True; return e

def _ik_limits(pb):
    lim = json.loads(pb["rd_limits"]) if "rd_limits" in pb else None
    if not lim or "x" not in lim: return
    for ax in "xyz":
        lo, hi = lim[ax]
        if lo == hi == 0: setattr(pb, f"lock_ik_{ax}", True)
        else:
            setattr(pb, f"use_ik_limit_{ax}", True)
            setattr(pb, f"ik_min_{ax}", math.radians(lo)); setattr(pb, f"ik_max_{ax}", math.radians(hi))

def ik(tip, target, hint, chain=2, iters=2):
    """2-bone IK: `tip` bone's tail to `target`, middle joint bent towards world dir `hint`. Baked to basis."""
    r = rig(); pb = r.pose.bones[tip]; chain_b = [pb, pb.parent]
    for b in chain_b: _ik_limits(b)
    t = _empty("_ikt_" + tip, Vector(target)); p = _empty("_ikp_" + tip, Vector(target))
    c = pb.constraints.new('IK'); c.name = "_ik"; c.target = t; c.pole_target = p; c.chain_count = chain
    c.use_stretch = False; c.iterations = 500
    upd(); root = pb.parent.head.copy(); tg = Vector(target)
    mid = (root + tg) / 2; p.location = mid + Vector(hint).normalized() * 0.6; upd()
    hn = Vector(hint).normalized(); best = None
    for rng, step in ((range(-180, 180, 15), None), (None, 3)):
        angs = rng if rng is not None else range(best[1] - 15, best[1] + 16, step)
        for a in angs:
            c.pole_angle = math.radians(a); upd()
            j = pb.head; d = j - (pb.parent.head + pb.tail) / 2
            # error to target dominates; then the bend direction
            sc = (d.normalized().dot(hn) if d.length > 1e-5 else -1) - 20 * (pb.tail - tg).length
            if best is None or sc > best[0]: best = (sc, a)
    c.pole_angle = math.radians(best[1]); upd()
    mats = [(b.name, b.matrix.copy()) for b in reversed(chain_b)]
    pb.constraints.remove(c)
    for b in chain_b: b.use_ik_limit_x = b.use_ik_limit_y = b.use_ik_limit_z = False; b.lock_ik_x = b.lock_ik_y = b.lock_ik_z = False
    for n, M in mats: r.pose.bones[n].matrix = M; upd()
    return (r.pose.bones[tip].tail - tg).length

def twist_to(bone, deg):
    pb = rig().pose.bones[bone]; upd(); rot_about(bone, pb.tail - pb.head, deg)

# ------------------------------------------------------------------ hands on the grips
def grip_frame(s, roll=-35.0):
    """world rotation of the hand gripping: Z along the bar (pointing inward), fingers (Y) forward, rolled
    about the bar by `roll` (+ = fingers up)."""
    a = Vector((-sgn(s), 0, 0))                          # inward along the bar
    f = Vector((0, -1, 0)); u = Vector((0, 0, 1))
    y = (f * math.cos(math.radians(roll)) + u * math.sin(math.radians(roll))).normalized()
    z = a; x = y.cross(z).normalized(); y = z.cross(x).normalized()
    return Matrix((x, y, z)).transposed()

def hand_rot_ok(s, R):
    """apply R to the hand with the wrist twist moved into the forearm; clamp to the wrist limits.
    returns the residual (deg) between wanted and achieved."""
    r = rig(); hb = f"hand_{s}"; fb = f"forearm_{s}"
    for _ in range(2):
        set_world_rot(hb, R)
        e = basis_euler(hb)
        if abs(math.degrees(e.y)) > 0.5:
            pbh = r.pose.bones[hb]
            # twist the forearm by the hand's Y-twist (same axis sense at the wrist)
            yh = (pbh.tail - pbh.head).normalized(); pbf = r.pose.bones[fb]; yf = (pbf.tail - pbf.head).normalized()
            twist_to(fb, math.degrees(e.y) * (1 if yh.dot(yf) > 0 else -1))
    set_world_rot(hb, R)
    pb = r.pose.bones[hb]; e = pb.matrix_basis.to_euler('XYZ')
    lim = json.loads(pb["rd_limits"])
    e2 = Euler([max(math.radians(lim[a][0]), min(math.radians(lim[a][1]), v)) for a, v in zip("xyz", e)], 'XYZ')
    loc = pb.matrix_basis.translation.copy()
    pb.matrix_basis = Matrix.Translation(loc) @ e2.to_matrix().to_4x4(); upd()
    got = pb.matrix.to_3x3()
    return math.degrees((got @ R.inverted()).to_quaternion().angle)

def hand_on_grip(s, elbow_hint, roll=-35.0, iters=3):
    r = rig(); G = W(f"bk_hand_{s}"); R = grip_frame(s, roll)
    hole = Vector((sgn(s) * HOLE[1], HOLE[0], 0.0))          # hand-local point that must sit on the grip axis
    for _ in range(iters):
        wrist = G - R @ hole
        e = ik(f"forearm_{s}", wrist, elbow_hint)
        res = hand_rot_ok(s, R)
    pb = r.pose.bones[f"hand_{s}"]; M = pb.matrix
    err = (M @ hole - G).length if False else ((M.to_3x3() @ hole) + pb.head - G).length
    return err, res

# ------------------------------------------------------------------ feet on the pegs
def arch_point():
    """boot sole point under the arch (in front of the heel), rest world coords (left)."""
    bo = bpy.data.objects["boots_01"]; B = np.array([v.co[:] for v in bo.data.vertices]); B = B[B[:, 0] > 0]
    s = B[(B[:, 1] > 0.026) & (B[:, 1] < 0.040)]
    cx = np.median(B[B[:, 2] < 0.02][:, 0])
    s = s[np.abs(s[:, 0] - cx) < 0.015]
    return Vector((cx, 0.033, float(s[:, 2].min())))

def foot_on_peg(s, knee_hint, pitch=0.0, yaw_out=0.0, contact=None, iters=3):
    """arch of the boot sits on the peg top; sole levelled (pitch + = toes down)."""
    r = rig(); b = r.data.bones[f"foot_{s}"]
    A = arch_point(); A = Vector((sgn(s) * A.x, A.y, A.z))
    off_rest = A - b.head_local                                # ankle -> arch, rest world
    P = W(f"bk_foot_{s}") + Vector((sgn(s) * PEG_DX[0], 0, 0.010)) if contact is None else Vector(contact)
    Rw = Matrix.Rotation(math.radians(sgn(s) * yaw_out), 3, 'Z') @ Matrix.Rotation(math.radians(pitch), 3, 'X')
    Rf = Rw @ b.matrix_local.to_3x3()
    for _ in range(iters):
        ankle = P - Rw @ off_rest
        ik(f"shin_{s}", ankle, knee_hint)
        set_world_rot(f"foot_{s}", Rf)
        pb = r.pose.bones[f"foot_{s}"]; e = pb.matrix_basis.to_euler('XYZ'); lim = json.loads(pb["rd_limits"])
        e2 = Euler([max(math.radians(lim[a][0]), min(math.radians(lim[a][1]), v)) for a, v in zip("xyz", e)], 'XYZ')
        pb.matrix_basis = Matrix.Translation(pb.matrix_basis.translation) @ e2.to_matrix().to_4x4(); upd()
        Rw = pb.matrix.to_3x3() @ b.matrix_local.to_3x3().inverted()
    pb = r.pose.bones[f"foot_{s}"]
    arch_now = pb.head + Rw @ off_rest
    return (arch_now - P).length, arch_now

# ------------------------------------------------------------------ ponytail
def hang_hair(dirn=(0, 0.15, -1), soft=0.6):
    """aim the ponytail along `dirn` (world); tail_2 droops a bit more. Baked."""
    r = rig(); d = Vector(dirn).normalized()
    for bn, extra in (("hair_tail_1", 0.0), ("hair_tail_2", 0.35)):
        pb = r.pose.bones[bn]; upd()
        cur = (pb.tail - pb.head).normalized()
        want = (d + Vector((0, 0, -extra))).normalized()
        q = cur.rotation_difference(want); ang = math.degrees(q.angle) * soft if bn == "hair_tail_1" else math.degrees(q.angle)
        rot_about(bn, q.axis, ang)

# ------------------------------------------------------------------ checks
def eval_world(o, only_arm=True):
    sv = {m.name: m.show_viewport for m in o.modifiers}
    if only_arm:
        for m in o.modifiers:
            if m.type != 'ARMATURE': m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get(); oe = o.evaluated_get(dg); me = oe.data; M = o.matrix_world
    V = [M @ v.co for v in me.vertices]; F = [tuple(p.vertices) for p in me.polygons]
    for m in o.modifiers: m.show_viewport = sv[m.name]
    return V, F

def bvh(o, faces_mask=None):
    V, F = eval_world(o)
    if faces_mask is not None: F = [f for f, k in zip(F, faces_mask) if k]
    return BVHTree.FromPolygons(V, F)

_regions = {}
def body_regions():
    """face masks of body_female by dominant bone family (for self-clipping tests)."""
    if _regions: return _regions
    o = bpy.data.objects["body_female"]; names = {g.index: g.name for g in o.vertex_groups}
    fam = np.empty(len(o.data.vertices), object)
    for v in o.data.vertices:
        g = max(v.groups, key=lambda x: x.weight) if v.groups else None
        n = names[g.group] if g else "pelvis"
        f = "torso"
        for k in ("upperarm", "forearm", "hand"):
            if n.startswith(k): f = "arm_" + n[-1]
        for k in ("thigh", "shin", "foot"):
            if n.startswith(k): f = "leg_" + n[-1]
        fam[v.index] = f
    for f in ("torso", "arm_L", "arm_R", "leg_L", "leg_R"):
        _regions[f] = [all(fam[i] == f for i in p.vertices) for p in o.data.polygons]
    # torso faces far from the limbs only (avoid the shoulder / groin seams)
    return _regions

def clipping(extra_bike=True):
    """counts of intersecting triangle pairs."""
    res = {}
    bikes = [bvh(bpy.data.objects[n]) for n in BIKE]
    for rn in ("body_female", "gloves_01", "boots_01", "belt_01", "helmet_retro_01", "hair_female_01", "collar_01", "zip_01"):
        tr = bvh(bpy.data.objects[rn]); n = 0; per = {}
        for bn, bt in zip(BIKE, bikes):
            k = len(tr.overlap(bt))
            if k: per[bn] = k
        res["bike:" + rn] = per
    R = body_regions(); body = bpy.data.objects["body_female"]
    T = {k: bvh(body, m) for k, m in R.items()}
    pairs = [("arm_L", "leg_L"), ("arm_R", "leg_R"), ("arm_L", "leg_R"), ("arm_R", "leg_L"), ("leg_L", "leg_R"),
             ("arm_L", "arm_R")]
    res["self"] = {f"{a}/{b}": len(T[a].overlap(T[b])) for a, b in pairs}
    g = bvh(bpy.data.objects["gloves_01"]); bo = bvh(bpy.data.objects["boots_01"]); h = bvh(bpy.data.objects["hair_female_01"])
    res["self"].update({"gloves/legs": len(g.overlap(T["leg_L"])) + len(g.overlap(T["leg_R"])),
                        "gloves/boots": len(g.overlap(bo)), "gloves/torso": len(g.overlap(T["torso"])),
                        "hair/torso": len(h.overlap(T["torso"])), "boots/other": 0})
    return res

def seat_gap():
    """min distance (m, negative = penetration) between body underside and the bike body, + per-object worst."""
    body = bpy.data.objects["body_female"]; V, F = eval_world(body)
    t = BVHTree.FromObject(bpy.data.objects["bk_bike_body"], bpy.context.evaluated_depsgraph_get())
    Mi = bpy.data.objects["bk_bike_body"].matrix_world.inverted()
    worst = 9
    for v in V:
        loc, n, i, d = t.find_nearest(Mi @ v)
        if loc is None or d > 0.05: continue
        sd = (Mi @ v - loc).dot(n); worst = min(worst, sd)
    return worst

def limit_report(tol=1.0):
    r = rig(); bad = []
    for pb in r.pose.bones:
        if "rd_limits" not in pb: continue
        lim = json.loads(pb["rd_limits"])
        if "x" not in lim: continue
        e = pb.matrix_basis.to_euler(lim.get('order', 'XYZ'))
        for a, v in zip("xyz", e):
            d = math.degrees(v); lo, hi = lim[a]
            if d < lo - tol or d > hi + tol: bad.append((pb.name, a, round(d, 1), (lo, hi)))
    return bad

def contacts(hands=True, feet=True):
    r = rig(); out = {}
    hole = lambda s: Vector((sgn(s) * HOLE[1], HOLE[0], 0.0))
    for s in "LR":
        if hands:
            pb = r.pose.bones[f"hand_{s}"]; out[f"hand_{s}_mm"] = round(((pb.matrix.to_3x3() @ hole(s)) + pb.head - W(f"bk_hand_{s}")).length * 1000, 1)
        if feet:
            b = r.data.bones[f"foot_{s}"]; pb = r.pose.bones[f"foot_{s}"]
            A = arch_point(); A = Vector((sgn(s) * A.x, A.y, A.z))
            Rw = pb.matrix.to_3x3() @ b.matrix_local.to_3x3().inverted()
            out[f"foot_{s}_mm"] = round((pb.head + Rw @ (A - b.head_local) - (W(f"bk_foot_{s}") + Vector((sgn(s) * PEG_DX[0], 0, 0.010)))).length * 1000, 1)
    return out

# ------------------------------------------------------------------ actions
def key_action(name):
    r = rig(); upd()
    act = bpy.data.actions.get(name)
    if act: bpy.data.actions.remove(act)
    act = bpy.data.actions.new(name); act.use_fake_user = True
    if not r.animation_data: r.animation_data_create()
    r.animation_data.action = act
    for pb in r.pose.bones:
        M = pb.matrix_basis.copy(); q = M.to_quaternion()
        if q.w < 0: q.negate()
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = q; pb.location = M.translation; pb.scale = (1, 1, 1)
        pb.keyframe_insert("rotation_quaternion", frame=1); pb.keyframe_insert("location", frame=1)
        pb.keyframe_insert("scale", frame=1)
    act.frame_range = (1, 1)
    return act

def apply_action(name):
    r = rig(); reset()
    if not r.animation_data: r.animation_data_create()
    r.animation_data.action = bpy.data.actions[name]
    bpy.context.scene.frame_set(1); upd()

NS = {k: v for k, v in globals().items() if not k.startswith("__")}

# ------------------------------------------------------------------ pose builder
def pen_by_region(objs=("body_female",), against=("bk_bike_body", "bk_fork")):
    """worst signed distance (m) of rider verts to the bike surfaces, per body region."""
    R = {}
    names_ag = [n for n in against]
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [(n, BVHTree.FromObject(bpy.data.objects[n], dg), bpy.data.objects[n].matrix_world.inverted()) for n in names_ag]
    for on in objs:
        o = bpy.data.objects[on]; V, F = eval_world(o)
        gn = {g.index: g.name for g in o.vertex_groups}
        for v, P in zip(o.data.vertices, V):
            for n, t, Mi in trees:
                loc, nrm, i, d = t.find_nearest(Mi @ P)
                if loc is None or d > 0.03: continue
                sd = (Mi @ P - loc).dot(nrm)
                if sd < 0:
                    g = gn[max(v.groups, key=lambda x: x.weight).group] if v.groups else "?"
                    k = f"{on}:{g}>{n}"
                    R[k] = min(R.get(k, 0), sd)
    return {k: round(v * 1000, 1) for k, v in sorted(R.items(), key=lambda kv: kv[1])}

def build(spec, settle=True):
    """spec keys: pelvis=(y, dz, pitch, roll, yaw) [dz above seat top], spine/chest=(fwd, side, twist),
    legs='peg'|callable, knee=(x,y,z) hint for L (mirrored), foot_pitch, foot_yaw, arms='grip'|callable,
    elbow=(x,y,z) hint for L, grip_roll, head=(pitch, yaw, roll), hair=(x,y,z), post=callable"""
    seat = W("bk_seat_point")
    py, dz, pitch, roll, yaw = spec.get("pelvis", (0.10, 0.085, 15, 0, 0))
    lean_x = spec.get("pelvis_x", 0.0)
    def torso(z):
        reset()
        place_pelvis(Vector((lean_x, py, seat.z + z)), pitch=pitch, roll=roll, yaw=yaw)
        for b in ("spine", "chest"):
            f, sd, tw = spec.get(b, (0, 0, 0)); bend(b, fwd=f, side=sd, twist=tw)
        if "neck" in spec: bend("neck", *spec["neck"])
    def limbs():
        out = {}
        if spec.get("legs", "peg") == "peg":
            for s in "LR":
                k = Vector(spec.get("knee", (0.3, -1, 0.2))); k.x *= sgn(s)
                if spec.get("knee_" + s): k = Vector(spec["knee_" + s])
                out["foot_" + s] = foot_on_peg(s, k, pitch=spec.get("foot_pitch", 0.0), yaw_out=spec.get("foot_yaw", 0.0))[0]
        else: spec["legs"]()
        if spec.get("arms", "grip") == "grip":
            for s in "LR":
                e = Vector(spec.get("elbow", (1, 0.5, -0.3))); e.x *= sgn(s)
                out["hand_" + s] = hand_on_grip(s, e, roll=spec.get("grip_roll", "auto"))
        else: spec["arms"]()
        return out
    z = dz; torso(z); limbs()
    if settle:
        for _ in range(6):
            p = {k: v for k, v in pen_by_region(("body_female",), ("bk_bike_body",)).items()
                 if any(t in k for t in (":pelvis>", ":glute_soft", ":spine>"))}
            worst = min(p.values()) / 1000 if p else 0.0
            if -0.004 <= worst <= 0.0 and p: break
            if not p: z -= 0.006
            else: z -= worst + 0.002
            torso(z); limbs()
    h = spec.get("head", (5, 0, 0)); level_head(*h)
    if spec.get("post"): spec["post"]()
    hang_hair(spec.get("hair", (0, 0.15, -1)))
    upd()
    return dict(dz=round(z, 4), contacts=contacts(hands=spec.get("arms", "grip") == "grip",
                                                 feet=spec.get("legs", "peg") == "peg"), limits=limit_report())
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

# ------------------------------------------------------------------ analytic 2-bone IK (exact, hinge-respecting)
def ik2(lower, target, hint):
    """upper = parent of `lower`. Lower bone only rotates about its local X (hinge). Elbow/knee bent towards
    world `hint`. Sets pose matrices; returns tail error (m)."""
    r = rig(); upd()
    Lp = r.pose.bones[lower]; Up = Lp.parent
    Lb = r.data.bones[lower]; Ub = Up.bone
    S = Up.head.copy(); T = Vector(target)
    a = (Lb.head_local - Ub.head_local).length; b = Lb.length
    dvec = T - S; d = min(dvec.length, a + b - 1e-4); d = max(d, abs(a - b) + 1e-4); u = dvec.normalized()
    v = Vector(hint) - u * Vector(hint).dot(u); v.normalize()
    ca = (a * a + d * d - b * b) / (2 * a * d); sa = math.sqrt(max(0.0, 1 - ca * ca))
    E = S + a * (ca * u + sa * v); Tn = S + u * d
    y1 = (E - S).normalized(); y2 = (Tn - E).normalized()
    n = y1.cross(y2)
    if n.length < 1e-6: n = y1.cross(v)
    n.normalize()
    Ur = Ub.matrix_local.to_3x3(); Lr = Lb.matrix_local.to_3x3(); C = Ur.inverted() @ Lr
    cx = C @ Vector((1, 0, 0)); p = Vector((0, 1, 0)); q = (cx - p * cx.dot(p)).normalized()
    # direction from upper's tail to lower's head in upper-local (usually ~0) handled by using head positions
    lim = json.loads(Lp["rd_limits"])["x"]; flex_pos = lim[1] > abs(lim[0])
    best = None
    for sgn_n in (1, -1):
        pp, qq = y1, n * sgn_n
        Uw = Matrix((pp, qq, pp.cross(qq))).transposed() @ Matrix((p, q, p.cross(q))).transposed().inverted()
        # theta about lower's local X so that its Y matches y2
        L0 = Uw @ C
        X = L0 @ Vector((1, 0, 0)); Y0 = L0 @ Vector((0, 1, 0)); Z0 = L0 @ Vector((0, 0, 1))
        th = math.atan2(y2.dot(Z0), y2.dot(Y0))           # Rx(th): Y -> cos*Y + sin*Z
        thd = math.degrees(th)
        ok = (lim[0] - 1) <= thd <= (lim[1] + 1)
        sc = (0 if ok else 1, abs(thd))
        if best is None or sc < best[0]: best = (sc, Uw, th)
    _, Uw, th = best
    Mu = Uw.to_4x4(); Mu.translation = S; Up.matrix = Mu; upd()
    Lw = Uw @ C @ Matrix.Rotation(th, 3, 'X')
    Ml = Lw.to_4x4(); Ml.translation = Lp.head.copy(); Lp.matrix = Ml; upd()
    return (Lp.tail - T).length

ik = lambda tip, target, hint, chain=2, iters=2: ik2(tip, target, hint)
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

# ------------------------------------------------------------------ real grip axis (measured on bk_fork)
# NOTE: bike_1's hand_L/R empties sit ~11 cm in front of the grip (at the hand-guard mount). The grips were
# measured by ray casting the fork mesh (circle fits along the bar): radius 18.5 mm, bar swept back ~11 deg.
GRIP = {}
def measure_grips():
    dg = bpy.context.evaluated_depsgraph_get()
    f = bpy.data.objects["bk_fork"]; fe = f.evaluated_get(dg); Mw = f.matrix_world
    t = BVHTree.FromPolygons([Mw @ v.co for v in fe.data.vertices], [tuple(p.vertices) for p in fe.data.polygons])
    for s in "LR":
        G = W(f"bk_hand_{s}"); C0 = G.copy(); P = []        # bike_1 hand empties now sit on the grip centre
        for dx in (-0.06, -0.04, -0.02, 0.0, 0.02, 0.04):
            x = G.x + sgn(s) * dx; ring = []
            for a in range(0, 360, 20):
                d = Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a))))
                h = t.ray_cast(Vector((x, C0.y, C0.z)) + d * 0.06, -d, 0.06)
                if h[0] is not None: ring.append(h[0][:])
            yz = np.array(ring)[:, 1:]
            A = np.c_[2 * yz, np.ones(len(yz))]; c = np.linalg.lstsq(A, (yz ** 2).sum(1), rcond=None)[0]
            P.append((x, c[0], c[1]))
        P = np.array(P); ctr = P.mean(0); ax = np.linalg.svd(P - ctr)[2][0]
        ax = Vector(ax).normalized()
        if ax.x * sgn(s) > 0: ax = -ax                    # pointing inward (towards the bike centre)
        C = Vector(ctr) + ax * ((Vector(ctr).x - sgn(s) * 0.405) / ax.x) * -1 if False else Vector(ctr)
        # slide the centre along the axis to x = +-0.405 (hand centred on the grip rubber)
        k = (sgn(s) * 0.405 - C.x) / ax.x; C = C + ax * k
        GRIP[s] = (C, ax)
    return GRIP

def grip_frame(s, roll=-35.0):
    """hand rotation: Z along the bar (inward), fingers (Y) forward rolled about the bar (+ = fingers up)."""
    if not GRIP: measure_grips()
    a = GRIP[s][1]
    f = Vector((0, -1, 0)); f = (f - a * f.dot(a)).normalized(); u = a.cross(f) if a.cross(f).z > 0 else f.cross(a)
    y = (f * math.cos(math.radians(roll)) + u * math.sin(math.radians(roll))).normalized()
    z = a; x = y.cross(z).normalized(); y = z.cross(x).normalized()
    return Matrix((x, y, z)).transposed()

def grip_point(s):
    if not GRIP: measure_grips()
    return GRIP[s][0].copy()

def hand_on_grip(s, elbow_hint, roll=-35.0, iters=3):
    r = rig(); G = grip_point(s); R = grip_frame(s, roll)
    hole = Vector((sgn(s) * HOLE[1], HOLE[0], 0.0))
    for _ in range(iters):
        ik(f"forearm_{s}", G - R @ hole, elbow_hint)
        res = hand_rot_ok(s, R)
    pb = r.pose.bones[f"hand_{s}"]
    return ((pb.matrix.to_3x3() @ hole) + pb.head - G).length, res

def contacts(hands=True, feet=True):
    r = rig(); out = {}
    hole = lambda s: Vector((sgn(s) * HOLE[1], HOLE[0], 0.0))
    for s in "LR":
        if hands:
            pb = r.pose.bones[f"hand_{s}"]
            out[f"hand_{s}_mm"] = round(((pb.matrix.to_3x3() @ hole(s)) + pb.head - grip_point(s)).length * 1000, 1)
        if feet:
            b = r.data.bones[f"foot_{s}"]; pb = r.pose.bones[f"foot_{s}"]
            A = arch_point(); A = Vector((sgn(s) * A.x, A.y, A.z))
            Rw = pb.matrix.to_3x3() @ b.matrix_local.to_3x3().inverted()
            out[f"foot_{s}_mm"] = round((pb.head + Rw @ (A - b.head_local) - (W(f"bk_foot_{s}") + Vector((sgn(s) * PEG_DX[0], 0, 0.010)))).length * 1000, 1)
    return out
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

# ------------------------------------------------------------------ builder v2 (reach / knee-flex solvers)
ARM = None
def arm_len():
    r = rig(); return (r.data.bones["forearm_L"].head_local - r.data.bones["upperarm_L"].head_local).length + r.data.bones["forearm_L"].length

def reach_ratio(roll=-35.0):
    r = rig(); upd(); out = []
    for s in "LR":
        R = grip_frame(s, roll); w = grip_point(s) - R @ Vector((sgn(s) * HOLE[1], HOLE[0], 0.0))
        out.append((w - r.pose.bones[f"upperarm_{s}"].head).length / arm_len())
    return sum(out) / 2

def knee_flex(s):
    r = rig(); upd(); t = r.pose.bones[f"thigh_{s}"]; k = r.pose.bones[f"shin_{s}"]
    return math.degrees((t.tail - t.head).angle(k.tail - k.head))

def build2(spec):
    seat = W("bk_seat_point")
    st = dict(z=spec.get("pelvis", (0.10, 0.07, 15, 0, 0))[1], bend=0.0)
    py, _, pitch, roll, yaw = spec.get("pelvis")
    def torso():
        reset()
        place_pelvis(Vector((spec.get("pelvis_x", 0.0), py, seat.z + st["z"])), pitch=pitch, roll=roll, yaw=yaw)
        for b in ("spine", "chest"):
            f, sd, tw = spec.get(b, (0, 0, 0)); bend(b, fwd=f + st["bend"] / 2, side=sd, twist=tw)
    def legs():
        if spec.get("legs", "peg") == "peg":
            for s in "LR":
                k = Vector(spec.get("knee", (0.8, -1, 0.1))); k.x *= sgn(s)
                if spec.get("knee_" + s): k = Vector(spec["knee_" + s])
                foot_on_peg(s, k, pitch=spec.get("foot_pitch", 0.0), yaw_out=spec.get("foot_yaw", 0.0))
        else: spec["legs"]()
    def arms():
        if spec.get("arms", "grip") == "grip":
            for s in "LR":
                e = Vector(spec.get("elbow", (1, 0.4, -0.4))); e.x *= sgn(s)
                if spec.get("elbow_" + s): e = Vector(spec["elbow_" + s])
                hand_on_grip(s, e, roll=spec.get("grip_roll", "auto"))
        else: spec["arms"]()
    def solve_reach():
        if "reach" not in spec: return
        lo, hi = -40.0, 80.0
        for _ in range(14):
            st["bend"] = (lo + hi) / 2; torso()
            if reach_ratio() > spec["reach"]: lo = st["bend"]
            else: hi = st["bend"]
        st["bend"] = (lo + hi) / 2
    # standing: pelvis height from the wanted knee flex
    if "knee_flex" in spec:
        lo, hi = 0.15, 0.55
        for _ in range(12):
            st["z"] = (lo + hi) / 2; torso(); legs()
            if knee_flex("L") > spec["knee_flex"]: lo = st["z"]
            else: hi = st["z"]
        st["z"] = (lo + hi) / 2
    solve_reach(); torso(); legs()
    if spec.get("settle", True) and "knee_flex" not in spec:
        for _ in range(8):
            p = {k: v for k, v in pen_by_region(("body_female",), ("bk_bike_body",)).items()
                 if any(t in k for t in (":pelvis>", ":glute_soft", ":spine>"))}
            worst = min(p.values()) / 1000 if p else None
            if worst is not None and -0.004 <= worst <= 0.0: break
            st["z"] += (-0.008 if worst is None else (-worst - 0.002))
            solve_reach(); torso(); legs()
    arms()
    if "neck" in spec: bend("neck", *spec["neck"])
    if spec.get("head") is not None: level_head(*spec["head"])
    if spec.get("post"): spec["post"]()
    hang_hair(spec.get("hair", (0, 0.15, -1)))
    upd()
    return dict(z=round(st["z"], 4), bend=round(st["bend"], 1), reach=round(reach_ratio(), 3),
                knee=round(knee_flex("L"), 1), preclamp=pre if "pre" in dir() else None, hair=hair_res if "hair_res" in dir() else None, contacts=contacts(hands=spec.get("arms", "grip") == "grip",
                                                                  feet=spec.get("legs", "peg") == "peg"), limits=limit_report())
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

# ------------------------------------------------------------------ v3: hip-hinge reach solver, knee-out search, clamp
def reach_ratio(roll=-35.0):
    r = rig(); upd(); out = []
    for s in "LR":
        R = grip_frame(s, roll); w = grip_point(s) - R @ Vector((sgn(s) * HOLE[1], HOLE[0], 0.0))
        out.append((w - r.pose.bones[f"upperarm_{s}"].head).length / arm_len())
    return max(out)

ORDER = ["pelvis", "spine", "chest", "neck", "head", "upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R",
         "hand_R", "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R"]
def clamp_all():
    """clamp every limited bone's basis into its rd_limits (euler order aware), parents first."""
    r = rig()
    for n in ORDER:
        pb = r.pose.bones[n]
        if "rd_limits" not in pb: continue
        lim = json.loads(pb["rd_limits"])
        if "x" not in lim: continue
        o = lim.get("order", "XYZ"); e = pb.matrix_basis.to_euler(o)
        e2 = Euler([max(math.radians(lim[a][0]), min(math.radians(lim[a][1]), v)) for a, v in zip("xyz", e)], o)
        pb.matrix_basis = Matrix.Translation(pb.matrix_basis.translation) @ e2.to_matrix().to_4x4()
    upd()

def thigh_twist(s):
    return abs(math.degrees(rig().pose.bones[f"thigh_{s}"].matrix_basis.to_euler('XYZ').y))

def leg_to_peg(s, hint_default, hint_want, pitch=0.0, yaw_out=0.0, max_twist=38.0):
    """knee as close to hint_want as the hip twist limit allows (blend from the default hint)."""
    lo, hi = 0.0, 1.0
    foot_on_peg(s, hint_want, pitch, yaw_out)
    if thigh_twist(s) <= max_twist: return 1.0
    for _ in range(10):
        t = (lo + hi) / 2; h = Vector(hint_default).lerp(Vector(hint_want), t)
        foot_on_peg(s, h, pitch, yaw_out)
        if thigh_twist(s) <= max_twist: lo = t
        else: hi = t
    foot_on_peg(s, Vector(hint_default).lerp(Vector(hint_want), lo), pitch, yaw_out); return lo

def build3(spec):
    seat = W("bk_seat_point"); PEG_DX[0] = spec.get("peg_dx", 0.0)
    py, z0, pitch, roll, yaw = spec.get("pelvis")
    st = dict(z=z0, bend=0.0)
    def torso():
        reset()
        place_pelvis(Vector((spec.get("pelvis_x", 0.0), py, seat.z + st["z"])), pitch=pitch + st["bend"], roll=roll, yaw=yaw)
        for b in ("spine", "chest"):
            f, sd, tw = spec.get(b, (0, 0, 0)); bend(b, fwd=f, side=sd, twist=tw)
    def legs():
        if spec.get("legs", "peg") != "peg": spec["legs"](); return
        for s in "LR":
            d = Vector(spec.get("knee", (0.8, -1, 0.1))); d.x *= sgn(s)
            w = Vector(spec["knee_" + s]) if spec.get("knee_" + s) else d
            leg_to_peg(s, d, w, spec.get("foot_pitch", 0.0), spec.get("foot_yaw", 0.0))
    def arms():
        if spec.get("arms", "grip") != "grip": spec["arms"](); return
        for s in "LR":
            e = Vector(spec.get("elbow", (1, 0.4, -0.4))); e.x *= sgn(s)
            if spec.get("elbow_" + s): e = Vector(spec["elbow_" + s])
            arm_to_grip(s, e, roll=spec.get("grip_roll", "auto"))
    def solve_reach():
        if "reach" not in spec: return
        tgt = spec["reach"]; prev = None; best = None
        for b in range(-30, 91, 3):
            st["bend"] = float(b); torso(); rr = reach_ratio()
            if best is None or rr < best[0]: best = (rr, float(b))
            if prev is not None and prev[0] > tgt >= rr:
                lo, hi = prev[1], float(b)
                for _ in range(8):
                    st["bend"] = (lo + hi) / 2; torso()
                    if reach_ratio() > tgt: lo = st["bend"]
                    else: hi = st["bend"]
                st["bend"] = (lo + hi) / 2; return
            if rr <= tgt and prev is None: st["bend"] = float(b); return
            prev = (rr, float(b))
        st["bend"] = best[1]
    if "knee_flex" in spec:
        lo, hi = 0.15, 0.60
        for _ in range(12):
            st["z"] = (lo + hi) / 2; solve_reach(); torso(); legs()
            if knee_flex("L") > spec["knee_flex"]: lo = st["z"]
            else: hi = st["z"]
        st["z"] = (lo + hi) / 2
    solve_reach(); torso(); legs()
    if spec.get("settle", True) and "knee_flex" not in spec:
        for _ in range(8):
            p = {k: v for k, v in pen_by_region(("body_female",), ("bk_bike_body",)).items()
                 if any(t in k for t in (":pelvis>", ":glute_soft"))}
            worst = min(p.values()) / 1000 if p else None
            if worst is not None and -0.004 <= worst <= 0.0: break
            st["z"] += (-0.008 if worst is None else (-worst - 0.002))
            solve_reach(); torso(); legs()
    arms()
    if spec.get("arms", "grip") == "grip": fix_arm_symmetry()
    if "neck" in spec: bend("neck", *spec["neck"])
    if spec.get("head") is not None: level_head(*spec["head"], neck_share=spec.get("neck_share", 0.5))
    if spec.get("post"): spec["post"]()
    pre = limit_report()
    clamp_all()
    if spec.get("hair") == "back":
        hair_res = hair_down_back()
    else:
        hair_res = auto_hair(spec.get("hair", (0, 0.15, -1)))
    upd()
    return dict(z=round(st["z"], 4), hip_hinge=round(pitch + st["bend"], 1), reach=round(reach_ratio(), 3),
                knee=round(knee_flex("L"), 1), preclamp=pre if "pre" in dir() else None, hair=hair_res if "hair_res" in dir() else None, contacts=contacts(hands=spec.get("arms", "grip") == "grip",
                                                                  feet=spec.get("legs", "peg") == "peg"), limits=limit_report())
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

# ------------------------------------------------------------------ v4: automatic grip roll (least wrist bend), twist-safe legs
_hand_on_grip_fixed = hand_on_grip
def hand_on_grip(s, elbow_hint, roll="auto", iters=3):
    if roll != "auto": return _hand_on_grip_fixed(s, elbow_hint, roll, iters)
    r = rig(); best = None
    for rl in range(-70, 31, 10):
        err, res = _hand_on_grip_fixed(s, elbow_hint, rl, 2)
        e = r.pose.bones[f"hand_{s}"].matrix_basis.to_quaternion().angle
        ft = abs(r.pose.bones[f"forearm_{s}"].matrix_basis.to_euler('YXZ').y)
        ut = abs(r.pose.bones[f"upperarm_{s}"].matrix_basis.to_euler('XYZ').y)
        sc = err * 400 + res * 0.05 + e + 0.3 * ft + 0.6 * max(0.0, ut - math.radians(85))
        if best is None or sc < best[0]: best = (sc, rl)
    out = _hand_on_grip_fixed(s, elbow_hint, best[1], iters)
    r.pose.bones[f"hand_{s}"]["_roll"] = best[1]
    return out

def leg_to_peg(s, hint_default, hint_want, pitch=0.0, yaw_out=0.0, max_twist=38.0):
    """knee as close to hint_want as the hip twist limit allows; if even the default over-twists, bring the knee in."""
    foot_on_peg(s, hint_want, pitch, yaw_out)
    if thigh_twist(s) <= max_twist: return 1.0
    a, b = Vector(hint_default), Vector(hint_want)
    if (a - b).length > 1e-6:
        lo, hi = 0.0, 1.0
        foot_on_peg(s, a, pitch, yaw_out)
        if thigh_twist(s) <= max_twist:
            for _ in range(10):
                t = (lo + hi) / 2; foot_on_peg(s, a.lerp(b, t), pitch, yaw_out)
                if thigh_twist(s) <= max_twist: lo = t
                else: hi = t
            foot_on_peg(s, a.lerp(b, lo), pitch, yaw_out); return lo
    # default itself too twisted: scale the outward component down
    for k in [x / 10 for x in range(9, -1, -1)]:
        h = Vector((a.x * k, a.y, a.z)); foot_on_peg(s, h, pitch, yaw_out)
        if thigh_twist(s) <= max_twist: return -k
    return -1
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def arm_to_grip(s, hint, roll="auto", tol=0.006):
    """elbow as far out as the wrist/forearm limits allow (scales the outward part of the hint down if needed)."""
    h0 = Vector(hint); best = None
    for k in (1.0, 0.8, 0.6, 0.45, 0.3, 0.15, 0.0):
        h = Vector((h0.x * k, h0.y, h0.z)) if k < 1 else h0
        if h.length < 1e-6: continue
        err, res = hand_on_grip(s, h, roll)
        if best is None or err < best[0]: best = (err, k)
        if err <= tol and res < 1.0: return err, k
    hand_on_grip(s, Vector((h0.x * best[1], h0.y, h0.z)), roll); return best
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def fix_arm_symmetry(tol=0.006):
    """if one hand landed and the other didn't, re-solve the bad side with the good side's mirrored elbow
    direction and grip roll (keeps both arms on the same IK branch)."""
    r = rig(); c = contacts(feet=False)
    e = {s: c[f"hand_{s}_mm"] / 1000 for s in "LR"}
    for good, bad in (("L", "R"), ("R", "L")):
        if e[good] <= tol < e[bad]:
            pg = r.pose.bones[f"forearm_{good}"]; S = r.pose.bones[f"upperarm_{good}"].head; T = pg.tail
            el = pg.head - (S + T) / 2; hint = Vector((-el.x, el.y, el.z))
            roll = r.pose.bones[f"hand_{good}"].get("_roll", -35)
            best = None
            for dr in (0, -10, 10, -20, 20):
                err, res = _hand_on_grip_fixed(bad, hint, roll + dr, 3)
                if best is None or err < best[0]: best = (err, dr)
                if err <= tol: break
            if best[0] > tol: _hand_on_grip_fixed(bad, hint, roll + best[1], 3)
            r.pose.bones[f"hand_{bad}"]["_roll"] = roll + best[1]
    return contacts(feet=False)
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def arch_point():
    """peg contact = ball of the foot (flat forefoot sole, just behind the toe box), rest world coords (left).
    The peg is ~53 mm deep; the arch gap in front of the heel is too short for it, so riders' 'balls of the feet'
    placement is used (also the realistic MX technique)."""
    bo = bpy.data.objects["boots_01"]; B = np.array([v.co[:] for v in bo.data.vertices]); B = B[B[:, 0] > 0]
    cx = float(np.median(B[B[:, 2] < 0.02][:, 0]))
    s = B[(B[:, 1] > -0.032) & (B[:, 1] < -0.008) & (np.abs(B[:, 0] - cx) < 0.02)]
    return Vector((cx, -0.020, float(s[:, 2].min())))
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def hair_hits():
    h = bvh(bpy.data.objects["hair_female_01"]); n = 0
    for o in ("body_female", "collar_01", "zip_01", "belt_01", "helmet_retro_01"):
        n += len(h.overlap(bvh(bpy.data.objects[o])))
    return n

HAIR_OK = 95       # = ponytail/back contact of the bind pose (the modelled ponytail already rests on the suit)
def auto_hair(pref=(0, 0.15, -1)):
    """ponytail as close to the preferred (gravity-like) direction as possible with no hair/body intersections;
    tilts away from the back (the spring bones would rest against the back the same way)."""
    r = rig(); upd(); pref = Vector(pref).normalized()
    chest = r.pose.bones["chest"]; back = (chest.matrix.to_3x3() @ Vector((0, 0, -1)))   # bone Z = front -> -Z = back
    back = Vector((back.x, back.y, back.z)).normalized()
    keep = {n: r.pose.bones[n].matrix_basis.copy() for n in ("hair_tail_1", "hair_tail_2")}
    best = None
    for k in (0.0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0, 1.3, 1.7):
        for side in (0.0, 0.25, -0.25):
            for n, M in keep.items(): r.pose.bones[n].matrix_basis = M
            upd()
            side_v = Vector((1, 0, 0)) * side
            d = (pref + back * k + side_v).normalized()
            hang_hair(d); hits = hair_hits()
            sc = (max(hits, HAIR_OK), k + abs(side))
            if best is None or sc < best[0]: best = (sc, d)
            if hits <= HAIR_OK: break
        if best[0][0] <= HAIR_OK: break
    for n, M in keep.items(): r.pose.bones[n].matrix_basis = M
    upd(); hang_hair(best[1]); return best[0][0], tuple(round(x, 2) for x in best[1])
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

_tail_mask = []
def tail_faces():
    """faces of the ponytail that the hair_tail bones move (>40% tail weight) - the cap/tie is rigid to the head."""
    if _tail_mask: return _tail_mask[0]
    o = bpy.data.objects["hair_female_01"]
    gi = {o.vertex_groups[n].index for n in ("hair_tail_1", "hair_tail_2")}
    w = np.zeros(len(o.data.vertices))
    for v in o.data.vertices:
        w[v.index] = sum(g.weight for g in v.groups if g.group in gi)
    m = [all(w[i] > 0.4 for i in p.vertices) for p in o.data.polygons]
    _tail_mask.append(m); return m

def hair_hits():
    h = bvh(bpy.data.objects["hair_female_01"], tail_faces()); n = 0
    for o in ("body_female", "collar_01", "zip_01", "belt_01", "helmet_retro_01"):
        n += len(h.overlap(bvh(bpy.data.objects[o])))
    return n
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def auto_hair(pref=(0, 0.15, -1)):
    """ponytail as close to the preferred (gravity-like) direction as possible while it does not clip deeper than in
    the bind pose; first drapes to a side, then along the back; never above horizontal."""
    r = rig(); upd(); pref = Vector(pref).normalized()
    chest = r.pose.bones["chest"]; back = (chest.matrix.to_3x3() @ Vector((0, 0, -1))).normalized()
    keep = {n: r.pose.bones[n].matrix_basis.copy() for n in ("hair_tail_1", "hair_tail_2")}
    cands = sorted({(k, sd) for k in (0.0, 0.2, 0.4, 0.6, 0.8) for sd in (0.0, 0.3, -0.3, 0.6, -0.6)},
                   key=lambda c: c[0] + 0.6 * abs(c[1]))
    best = None
    for k, sd in cands:
        d = (pref + back * k + Vector((sd, 0, 0))).normalized()
        if d.z > -0.15 and pref.z < -0.15: continue
        for n, M in keep.items(): r.pose.bones[n].matrix_basis = M
        upd(); hang_hair(d); hits = hair_hits()
        if best is None or hits < best[0]: best = (hits, d)
        if hits <= HAIR_OK: best = (hits, d); break
    for n, M in keep.items(): r.pose.bones[n].matrix_basis = M
    upd(); hang_hair(best[1]); return best[0], tuple(round(x, 2) for x in best[1])
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

_foot_on_peg_base = foot_on_peg
def foot_on_peg(s, knee_hint, pitch=0.0, yaw_out=0.0, contact=None, iters=3):
    """yaw_out='auto': the sole's yaw follows the knee plane (the rig locks ankle yaw), found by a secant search
    on the foot's local Z so nothing is clamped."""
    if yaw_out != "auto": return _foot_on_peg_base(s, knee_hint, pitch, yaw_out, contact, iters)
    r = rig(); b = r.data.bones[f"foot_{s}"]
    def zres(y):
        _foot_on_peg_base(s, knee_hint, pitch, y, contact, 1)
        Rd = Matrix.Rotation(math.radians(sgn(s) * y), 3, 'Z') @ Matrix.Rotation(math.radians(pitch), 3, 'X')
        set_world_rot(f"foot_{s}", Rd @ b.matrix_local.to_3x3())
        return math.degrees(r.pose.bones[f"foot_{s}"].matrix_basis.to_euler('XYZ').z)
    y0, y1 = 0.0, 10.0; z0, z1 = zres(y0), zres(y1)
    for _ in range(8):
        if abs(z1 - z0) < 1e-6: break
        y2 = y1 - z1 * (y1 - y0) / (z1 - z0); y2 = max(-40, min(40, y2))
        y0, z0, y1, z1 = y1, z1, y2, zres(y2)
        if abs(z1) < 0.3: break
    out = _foot_on_peg_base(s, knee_hint, pitch, y1, contact, iters)
    r.pose.bones[f"foot_{s}"]["_yaw"] = y1
    return out
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def apply_action(name, frame=1):
    """play a ride_* action (quaternion keys, Blender 5 slotted actions)."""
    r = rig(); reset()
    for pb in r.pose.bones: pb.rotation_mode = 'QUATERNION'
    if not r.animation_data: r.animation_data_create()
    act = bpy.data.actions[name]; r.animation_data.action = act
    if hasattr(r.animation_data, "action_slot") and act.slots: r.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame); upd()
NS = {k: v for k, v in globals().items() if not k.startswith("__")}

def hair_down_back():
    """ponytail straight down the centre of the back (seated poses): aimed from the tie along the spine towards the
    lower back, lifted off the suit just enough (smallest back offset with the fewest contacts). Centred (x = 0)."""
    r = rig(); upd()
    keep = {n: r.pose.bones[n].matrix_basis.copy() for n in ("hair_tail_1", "hair_tail_2")}
    chest = r.pose.bones["chest"]; back = (chest.matrix.to_3x3() @ Vector((0, 0, -1))); back.x = 0; back.normalize()
    down = r.pose.bones["spine"].head - r.pose.bones["neck"].head; down.x = 0; down.normalize()
    best = None
    for k in (0.0, 0.1, 0.2, 0.3, 0.45, 0.6):
        d = (down + back * k).normalized()
        for n, M in keep.items(): r.pose.bones[n].matrix_basis = M
        upd(); hang_hair(d, soft=1.0); h = hair_hits()
        if best is None or h < best[0] - 2: best = (h, d)
        if h <= HAIR_OK: break
    for n, M in keep.items(): r.pose.bones[n].matrix_basis = M
    upd(); hang_hair(best[1], soft=1.0); return best[0], tuple(round(x, 2) for x in best[1])
NS = {k: v for k, v in globals().items() if not k.startswith("__")}
