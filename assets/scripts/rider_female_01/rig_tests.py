"""Step 5.7 test poses for rig_rider. Rotations are given in anatomical terms (direction the bone tail moves),
converted to local euler with the sign found by probing. The ponytail gets a temporary gravity aim (stand-in for the
game's spring) so it hangs naturally in the stills."""
import bpy, math
import numpy as np
from mathutils import Vector, Euler, Matrix

FWD, BACK, UP, DOWN = Vector((0, -1, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((0, 0, -1))
def OUT(s): return Vector((1 if s == "L" else -1, 0, 0))
_sign = {}

def rig(): return bpy.data.objects["rig_rider"]

def reset():
    r = rig(); r.location = (0, 0, 0); r.rotation_euler = (0, 0, 0)
    for pb in r.pose.bones:
        pb.rotation_mode = 'XYZ'; pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
        for c in [c for c in pb.constraints if c.name.startswith("_t")]: pb.constraints.remove(c)
    bpy.context.view_layer.update()

def sign(bone, axis, want):
    k = (bone, axis, tuple(round(x, 3) for x in want))
    if k in _sign: return _sign[k]
    r = rig(); pb = r.pose.bones[bone]
    keep = {p.name: p.rotation_euler.copy() for p in r.pose.bones}; mw = r.matrix_world.copy()
    muted = [c for p in r.pose.bones for c in p.constraints if not c.mute]
    for c in muted: c.mute = True                               # probe unconstrained ...
    for p in r.pose.bones: p.rotation_euler = (0, 0, 0)          # ... in the rest pose
    r.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update(); t0 = (r.matrix_world @ pb.tail).copy()
    e = [0, 0, 0]; e["XYZ".index(axis)] = math.radians(8); pb.rotation_euler = e; bpy.context.view_layer.update()
    t1 = (r.matrix_world @ pb.tail).copy()
    for p in r.pose.bones: p.rotation_euler = keep[p.name]
    for c in muted: c.mute = False
    r.matrix_world = mw; bpy.context.view_layer.update()
    s = 1 if (t1 - t0).dot(want) > 0 else -1; _sign[k] = s; return s

def S(bone, axis, deg, want=None):
    """rotate `bone` about its local axis by deg; with `want`, positive deg moves the tail along want."""
    pb = rig().pose.bones[bone]; s = sign(bone, axis, want) if want is not None else 1
    e = list(pb.rotation_euler); e["XYZ".index(axis)] += math.radians(deg) * s; pb.rotation_euler = e

def _rot_about(pb, axis, deg):
    bpy.context.view_layer.update()
    M = pb.matrix.copy(); h = M.translation.copy()
    R = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis.normalized()) @ Matrix.Translation(-h)
    pb.matrix = R @ M; bpy.context.view_layer.update()

def SW(bone, want, deg):
    """world swing: turn the bone's current direction by deg toward the world direction `want`."""
    pb = rig().pose.bones[bone]; bpy.context.view_layer.update()
    d = (pb.tail - pb.head).normalized(); ax = d.cross(Vector(want))
    if ax.length < 1e-6: return
    _rot_about(pb, ax, deg)

def TW(bone, deg):
    """twist about the bone's own current axis."""
    pb = rig().pose.bones[bone]; bpy.context.view_layer.update()
    _rot_about(pb, (pb.tail - pb.head), deg)

def SW2(name, want_L, deg):
    """mirrored world swing for _L/_R (want given for the left side; x is mirrored for the right)."""
    w = Vector(want_L); SW(f"{name}_L", w, deg); SW(f"{name}_R", Vector((-w.x, w.y, w.z)), deg)

def TW2(name, deg): TW(f"{name}_L", deg); TW(f"{name}_R", -deg)

def both(name, axis, deg, want=None, mirror_out=False, mirror_raw=False):
    for s in ("L", "R"):
        w = want
        if mirror_out: w = OUT(s) * (1 if deg >= 0 else 1)
        d = deg if not (mirror_raw and s == "R") else -deg
        S(f"{name}_{s}", axis, d, w)

def gravity_hair(on=True):
    r = rig(); bpy.context.view_layer.update()
    e = bpy.data.objects.get("_grav")
    if not e:
        e = bpy.data.objects.new("_grav", None); bpy.context.scene.collection.objects.link(e)
    pb = r.pose.bones["hair_tail_1"]
    for c in [c for c in pb.constraints if c.name == "_tgrav"]: pb.constraints.remove(c)
    if not on: return
    tie = r.matrix_world @ pb.head
    e.location = tie + Vector((0, 0.05, -0.30)); bpy.context.view_layer.update()
    c = pb.constraints.new('DAMPED_TRACK'); c.name = "_tgrav"; c.target = e; c.influence = 0.85
    bpy.context.view_layer.update()

def ground(min_z=0.0):
    """drop/raise the rig so the lowest boot/body point touches z=min_z."""
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); lo = 9
    for n in ("boots_01", "body_female", "gloves_01"):
        o = bpy.data.objects[n].evaluated_get(dg); M = o.matrix_world
        z = min((M @ v.co).z for v in o.data.vertices); lo = min(lo, z)
    rig().location.z += (min_z - lo); bpy.context.view_layer.update()

# ------------------------------------------------------------------ poses (a)
def F(bone, deg):
    """hinge flex about the bone's local X in its anatomical flex direction (from rd_limits)."""
    import json
    pb = rig().pose.bones[bone]; lim = json.loads(pb["rd_limits"])["x"]
    s = 1 if lim[1] > abs(lim[0]) else -1
    bpy.context.view_layer.update(); ax = pb.matrix.to_3x3().col[0]
    _rot_about(pb, ax * s, deg)
def F2(name, deg): F(f"{name}_L", deg); F(f"{name}_R", deg)

def p_arms_up():
    SW2("upperarm", UP, 110)
def p_arms_behind():
    SW2("upperarm", (0, 0, -1), 30); SW2("upperarm", BACK, 40); TW2("upperarm", 90); F2("forearm", 110)
def p_arms_crossed():
    SW2("upperarm", (-0.2, -1, -0.1), 78); TW2("upperarm", 65); F2("forearm", 100)
def p_knees_chest():
    SW2("thigh", (0.05, -1, 0.15), 118); F2("shin", 145); SW("spine", FWD, 20); SW("chest", FWD, 18)
    SW("neck", FWD, 10); SW2("upperarm", (0.0, -1, -0.4), 55); TW2("upperarm", 60); F2("forearm", 105)
def p_squat():
    SW2("thigh", (0.30, -1, 0.0), 108); F2("shin", 140); both("foot", "X", 30, UP)
    SW("pelvis", FWD, 10); SW("spine", FWD, 22); SW("chest", FWD, 10); SW("neck", BACK, 15)
    SW2("upperarm", (0.1, -1, 0.0), 75)
def p_splits():
    SW("thigh_L", FWD, 110); SW("thigh_R", BACK, 30); SW2("thigh", (1, 0, 0), 22)
    both("foot", "X", -25, UP); SW2("upperarm", UP, 55)
def p_twist():
    TW("spine", 25); TW("chest", 25); TW("neck", 45); TW("head", 15)
    SW("upperarm_L", FWD, 35); SW("upperarm_R", BACK, 30); F2("forearm", 45)
def p_curled():
    p_knees_chest(); SW("neck", FWD, 25); SW("head", FWD, 15)
    rig().rotation_euler = (0, math.radians(90), 0)

POSES_A = [("arms_up", p_arms_up), ("arms_behind", p_arms_behind), ("arms_crossed", p_arms_crossed),
           ("knees_to_chest", p_knees_chest), ("deep_squat", p_squat), ("splits", p_splits),
           ("twisted_spine", p_twist), ("lying_curled", p_curled)]

# ------------------------------------------------------------------ (b) joint limits
def b_knee_hip_fwd():  S("thigh_L", "X", 120, FWD); S("shin_L", "X", 150, BACK); S("thigh_R", "X", 30, BACK)
def b_elbows():        both("forearm", "X", 145, FWD); S("forearm_L", "Y", 80); S("forearm_R", "Y", -80)
def b_shoulder_fb():   S("upperarm_L", "X", 170, FWD); S("upperarm_R", "X", 60, BACK)
def b_shoulder_oi():   S("upperarm_L", "Z", 116, UP); S("upperarm_R", "Z", -84, UP); S("upperarm_R", "X", 25, FWD)
def b_hip_oi():        S("thigh_L", "Z", 45, OUT("L")); S("thigh_R", "Z", -25, OUT("R")); S("thigh_R", "X", 20, FWD)
def b_hip_twist():     S("thigh_L", "Y", 40); S("thigh_R", "Y", 40); S("shin_L", "X", 60, BACK); S("shin_R", "X", 60, BACK)
def b_spine_fwd():     S("spine", "X", 30, FWD); S("chest", "X", 30, FWD)
def b_spine_back():    S("spine", "X", -30, FWD); S("chest", "X", -30, FWD)
def b_spine_side():    S("spine", "Z", 30); S("chest", "Z", 30)
def b_spine_twist():   S("spine", "Y", 25); S("chest", "Y", 25)
def b_neck_bend():     S("neck", "X", 40, FWD); S("head", "X", 30, FWD)
def b_neck_back_side():S("neck", "X", -40, FWD); S("neck", "Z", 40); S("head", "Z", 30)
def b_neck_twist():    S("neck", "Y", 60); S("head", "Y", 30)
def b_wrists_ankles():
    S("hand_L", "X", 45); S("hand_R", "X", -45); S("hand_L", "Z", 45); S("hand_R", "Z", -45)
    S("foot_L", "X", 45); S("foot_R", "X", -45); S("foot_L", "Y", 45); S("foot_R", "Y", -45)

POSES_B = [("knee150_hip120_hipback30", b_knee_hip_fwd), ("elbows145_twist80", b_elbows),
           ("shoulder_fwd170_back60", b_shoulder_fb), ("shoulder_out160_in40", b_shoulder_oi),
           ("hip_out45_in25", b_hip_oi), ("hip_twist40", b_hip_twist), ("spine_chest_fwd30", b_spine_fwd),
           ("spine_chest_back30", b_spine_back), ("spine_chest_side30", b_spine_side), ("spine_chest_twist25", b_spine_twist),
           ("neck40_head30_fwd", b_neck_bend), ("neck_back40_side40", b_neck_back_side), ("neck_twist60_head30", b_neck_twist),
           ("wrists_ankles45", b_wrists_ankles)]

# ------------------------------------------------------------------ seated on bike_1 (IK to grips + pegs)
def seated():
    r = rig(); reset()
    seat = bpy.data.objects["bk_seat_point"].matrix_world.translation
    hip_rest = r.data.bones["pelvis"].head_local
    r.location = Vector((0, seat.y - 0.015 - hip_rest.y, seat.z + 0.085 - hip_rest.z))
    SW("pelvis", FWD, 24); SW("spine", FWD, 12); SW("chest", FWD, 10); SW("neck", BACK, 28); SW("head", BACK, 8)
    bpy.context.view_layer.update()
    for s in ("L", "R"):
        for bone, tgt, pole_off, ang in ((f"forearm_{s}", f"bk_hand_{s}", Vector((1.5 if s == 'L' else -1.5, 0.6, -0.3)), 0),
                                         (f"shin_{s}", f"bk_foot_{s}", Vector((0.25 if s == 'L' else -0.25, -1.5, 0.3)), 0)):
            pb = r.pose.bones[bone]
            t = bpy.data.objects.get("_t" + tgt) or bpy.data.objects.new("_t" + tgt, None)
            if t.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(t)
            p = bpy.data.objects.get("_p" + tgt) or bpy.data.objects.new("_p" + tgt, None)
            if p.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(p)
            T = bpy.data.objects[tgt].matrix_world.translation.copy()
            if bone.startswith("shin"): T = T + Vector((0, 0.075, 0.075))          # ankle above/behind the peg
            else: T = T + Vector((0, 0.03, 0.035))                                 # wrist just behind/above the grip
            t.location = T; p.location = T + pole_off
            c = pb.constraints.new('IK'); c.name = "_tik"; c.target = t; c.pole_target = p; c.chain_count = 2
            c.pole_angle = math.radians(-90)
            if bone.startswith("shin"):
                pb.use_ik_limit_y = pb.use_ik_limit_z = True
            else:
                pb.use_ik_limit_z = True
    # pole angles: search so knees point forward/out around the shrouds, elbows out/back
    for s in ("L", "R"):
        sg = 1 if s == "L" else -1
        for bone, want in ((f"shin_{s}", Vector((0.22 * sg, -1, 0.15))), (f"forearm_{s}", Vector((0.8 * sg, 0.5, -0.3)))):
            c = r.pose.bones[bone].constraints["_tik"]; res = []
            for a in range(-180, 180, 10):
                c.pole_angle = math.radians(a); bpy.context.view_layer.update()
                pb = r.pose.bones[bone]; j = r.matrix_world @ pb.head
                h = r.matrix_world @ pb.parent.head; e = r.matrix_world @ pb.tail
                d = j - (h + e) / 2
                res.append((d.normalized().dot(want.normalized()) if d.length > 1e-5 else -2, a))
            c.pole_angle = math.radians(max(res)[1])
    # feet level on the pegs, hands round the grips
    both("foot", "X", 10, UP); both("hand", "X", 15)
    bpy.context.view_layer.update()

def clear_ik():
    r = rig()
    for pb in r.pose.bones:
        for c in [c for c in pb.constraints if c.name.startswith("_t")]: pb.constraints.remove(c)
        pb.use_ik_limit_x = pb.use_ik_limit_y = pb.use_ik_limit_z = False
    for n in [o.name for o in bpy.data.objects if o.name.startswith(("_tbk_", "_pbk_"))]: bpy.data.objects.remove(bpy.data.objects[n])

NS = dict(reset=reset, S=S, both=both, gravity_hair=gravity_hair, ground=ground, POSES_A=POSES_A, POSES_B=POSES_B,
          seated=seated, clear_ik=clear_ik, FWD=FWD, BACK=BACK, UP=UP, DOWN=DOWN, OUT=OUT, rig=rig)

def bbox(names):
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); P = []
    for n in names:
        o = bpy.data.objects[n].evaluated_get(dg); M = np.array(o.matrix_world)
        co = np.array([v.co[:] for v in o.data.vertices]); P.append(co @ M[:3, :3].T + M[:3, 3])
    P = np.vstack(P); return P.min(0), P.max(0)

def shoot(V, names, views, prefix, res=(360, 480), pad=1.12):
    lo, hi = bbox(names); c = (lo + hi) / 2; ext = hi - lo; outs = []
    for vw in views:
        d = np.array(V["VIEWS"].get(vw, vw) if isinstance(vw, str) else vw, float); d /= np.linalg.norm(d)
        # extent across the image plane
        up = np.array([0, 0, 1.0]); 
        if abs(d @ up) > 0.95: up = np.array([0, 1.0, 0])
        rx = np.cross(d, up); rx /= np.linalg.norm(rx); ry = np.cross(rx, d)
        corners = np.array([[lo[0] if i & 1 else hi[0], lo[1] if i & 2 else hi[1], lo[2] if i & 4 else hi[2]] for i in range(8)])
        w = np.ptp(corners @ rx); h = np.ptp(corners @ ry)
        sc = max(w, h * res[0] / res[1]) * pad
        nm = vw if isinstance(vw, str) else "v" + "_".join(str(round(x, 1)) for x in vw)
        p = V["TMP"] + f"{prefix}_{nm}.png"; V["render"](names, vw, p, target=tuple(c), scale=sc, res=res); outs.append(p)
    return outs

NS.update(bbox=bbox, shoot=shoot)
