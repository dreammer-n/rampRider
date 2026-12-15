"""rig_rider: 17-bone deform skeleton for the rider bodies (game-ready, linear skinning).
Bones: pelvis, spine, chest, neck, head, upperarm/forearm/hand_L/R, thigh/shin/foot_L/R.
Character faces -Y; _L is the character's left = +X.
"""
import bpy, math
from mathutils import Vector, Matrix

def joints(S, G):
    """Joint positions (object space, x>=0 side) derived from the body spec."""
    d = Vector((math.sin(math.radians(S["apose"])), 0, -math.cos(math.radians(S["apose"]))))
    J = Vector(S["shoulder"]); a = S["arm"]
    def back_bump(r): return max([b[1] for b in r["bumps"] if b[0] == 180] or [0.0])
    t_elb = max((r for r in a if 0.2 < r["t"] < 0.4), key=back_bump)["t"]
    t_wr = a[-1]["t"]; palm = S["hand"]["palm"]
    leg = S["leg"]; knee = max((r for r in leg if 0.4 < r["c"][2] < 0.6),
                               key=lambda r: {b[0]: b[1] for b in r["bumps"]}.get(0, 0))
    fr = G["foot_rings"](S["foot"], leg[-1]["c"][:2])
    ank = Vector(fr[1]["c"]); ball = Vector(fr[7]["c"])
    P = S["rigp"]
    hip = Vector(P["hip"]); kn = Vector(knee["c"]) + Vector((0, P.get("knee_dy", 0.006), 0))
    return dict(
        pelvis=(Vector((0, P["sy"], P["hip"][2])), Vector((0, P["sy"], P["spine0"]))),
        spine=(Vector((0, P["sy"], P["spine0"])), Vector((0, P["sy"] + 0.01, P["chest0"]))),
        chest=(Vector((0, P["sy"] + 0.01, P["chest0"])), Vector((0, P["ny"], P["neck0"]))),
        neck=(Vector((0, P["ny"], P["neck0"])), Vector((0, P["hy"], P["head0"]))),
        head=(Vector((0, P["hy"], P["head0"])), Vector((0, P["hy"], S["head_top"]))),
        upperarm=(J, J + d * t_elb), forearm=(J + d * t_elb, J + d * t_wr),
        hand=(J + d * t_wr, J + d * (t_wr + palm)),
        thigh=(hip, kn), shin=(kn, ank), foot=(ank, ball),
    )

PARENT = dict(spine="pelvis", chest="spine", neck="chest", head="neck",
              upperarm="chest", forearm="upperarm", hand="forearm",
              thigh="pelvis", shin="thigh", foot="shin")
SIDED = ("upperarm", "forearm", "hand", "thigh", "shin", "foot")

def build_armature(name, cx, Jt, coll):
    old = bpy.data.objects.get(name)
    if old: bpy.data.objects.remove(old)
    arm = bpy.data.armatures.new(name); ob = bpy.data.objects.new(name, arm); coll.objects.link(ob)
    ob.location = (cx, 0, 0); ob.show_in_front = True; arm.display_type = 'STICK'
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True); bpy.ops.object.mode_set(mode='EDIT')
    E = arm.edit_bones; made = {}
    def mk(n, h, t, par, roll_vec):
        b = E.new(n); b.head = h; b.tail = t
        if par: b.parent = made[par]; b.use_connect = (made[par].tail - h).length < 1e-5
        b.align_roll(roll_vec); made[n] = b
    fwd = Vector((0, -1, 0))
    for n in ("pelvis", "spine", "chest", "neck", "head"):
        h, t = Jt[n]; mk(n, h, t, PARENT.get(n), fwd)
    for side, sx in (("L", 1), ("R", -1)):
        for n in SIDED:
            h, t = Jt[n]; h = Vector((h.x * sx, h.y, h.z)); t = Vector((t.x * sx, t.y, t.z))
            par = PARENT[n]; par = par if par not in SIDED else f"{par}_{side}"
            roll = Vector((0, 0, 1)) if n == "foot" else fwd
            mk(f"{n}_{side}", h, t, par, roll)
    bpy.ops.object.mode_set(mode='OBJECT')
    for b in arm.bones: b.use_deform = True
    return ob

def skin(body, rig):
    """Apply Mirror, auto-weight to rig, put Armature before Subsurf, limit 4 / normalize."""
    bpy.context.view_layer.objects.active = body
    for o in bpy.context.selected_objects: o.select_set(False)
    body.select_set(True)
    mi = body.modifiers.get("Mirror")
    if mi: bpy.ops.object.modifier_apply(modifier=mi.name)
    body.vertex_groups.clear()
    for m in list(body.modifiers):
        if m.type == 'ARMATURE': body.modifiers.remove(m)
    rig.select_set(True); bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    am = next(m for m in body.modifiers if m.type == 'ARMATURE')
    while body.modifiers.find(am.name) > 0:
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.modifier_move_up(modifier=am.name)
    bpy.context.view_layer.objects.active = body
    for o in bpy.context.selected_objects: o.select_set(False)
    body.select_set(True)
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    me = body.data
    zero = sum(1 for v in me.vertices if sum(g.weight for g in v.groups) < 1e-4)
    return zero

# ------------------------------------------------------------------ posing
def reset(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.update()

def aim(rig, bone, target, twist=0.0):
    pb = rig.pose.bones[bone]; M = pb.matrix.copy(); h = M.translation.copy()
    cur = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = cur.rotation_difference(Vector(target).normalized())
    R = q.to_matrix().to_4x4()
    if twist: R = Matrix.Rotation(math.radians(twist), 4, Vector(target).normalized()) @ R
    pb.matrix = Matrix.Translation(h) @ R @ Matrix.Translation(-h) @ M
    bpy.context.view_layer.update()

def mirror_dir(v): return (-v[0], v[1], v[2])

POSES = {
    "ride": dict(spine=(0, -0.45, 1), chest=(0, -0.85, 0.55), neck=(0, -0.55, 0.85), head=(0, -0.15, 1),
                 thigh=(0.22, -0.95, -0.15), shin=(0.04, 0.40, -1), foot=(0.04, -1, -0.30),
                 upperarm=(0.28, -0.80, -0.50), forearm=(-0.10, -0.85, -0.40), hand=(-0.12, -0.85, -0.45)),
    "arms_up": dict(upperarm=(0.30, -0.05, 1), forearm=(0.12, -0.05, 1), hand=(0.10, 0, 1),
                    thigh=(0.06, 0.25, -1), shin=(0.03, 0.30, -1)),
    "squat": dict(spine=(0, -0.55, 1), chest=(0, -0.45, 1), thigh=(0.32, -1, 0.05), shin=(0.06, 0.55, -0.8),
                  foot=(0.03, -1, -0.05), upperarm=(0.15, -1, -0.15), forearm=(0.05, -1, 0.05)),
    "twist_cross": dict(chest=(0, -0.15, 1), neck=(0.25, -0.2, 1), head=(0.3, -0.15, 1),
                        upperarm=(-0.55, -0.80, -0.05), forearm=(-0.25, -0.35, 1), hand=(-0.3, -0.3, 1),
                        thigh=(0.10, -0.95, -0.35), shin=(0.02, 0.15, -1)),
}

def pose(rig, name):
    reset(rig); P = POSES[name]
    for n in ("spine", "chest", "neck", "head"):
        if n in P: aim(rig, n, P[n], twist=(25 if (name == "twist_cross" and n == "chest") else 0))
    for side in ("L", "R"):
        for n in SIDED:
            if n in P:
                v = P[n] if side == "L" else mirror_dir(P[n])
                if name == "twist_cross" and side == "R" and n in ("upperarm", "forearm", "hand"):
                    v = mirror_dir(POSES["ride"][n])           # other arm: different pose for variety
                aim(rig, f"{n}_{side}", v)
    if name in ("ride", "squat"):
        # drop the pelvis so the feet stay near the floor
        pass

NS = dict(joints=joints, build_armature=build_armature, skin=skin, reset=reset, aim=aim, pose=pose, POSES=POSES)
