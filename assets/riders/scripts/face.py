"""Stylised face sculpt by analytic feature fields (object space, character faces -Y).
Each feature: (x0, z0, wx, wz, amount[m]); x0>0 features are mirrored. Displacement is along the
surface's forward direction, weighted by how much the vertex faces forward."""
import bpy, bmesh, math
from mathutils import Vector

FEMALE = dict(zrange=(1.50, 1.70), feats=[
    (0.030, 1.646, .028, .008, +.004),   # brow ridge
    (0.032, 1.617, .021, .013, -.010),   # eye socket
    (0.032, 1.616, .012, .0070, +.004),  # eyeball / lids
    (0.000, 1.614, .0075, .024, +.008),  # nose bridge
    (0.000, 1.586, .010, .008, +.015),   # nose tip
    (0.012, 1.580, .0065, .006, +.006),  # nostril wings
    (0.000, 1.5735, .012, .003, -.003),  # under-nose
    (0.000, 1.5675, .006, .004, +.002),  # philtrum
    (0.000, 1.5640, .020, .0045, +.007), # upper lip
    (0.000, 1.5585, .025, .0017, -.005), # mouth line
    (0.000, 1.5530, .016, .0045, +.007), # lower lip
    (0.000, 1.5455, .016, .003, -.003),  # mentolabial groove
    (0.000, 1.5350, .017, .008, +.006),  # chin
    (0.048, 1.596, .020, .015, +.006),   # cheekbones
    (0.046, 1.566, .020, .012, -.003),   # cheek hollow
], jaw=dict(z=1.540, x=0.050, amt=0.003), gain=1.35,
   taper=dict(z_cheek=1.600, z_chin=1.533, z_neck=1.505, amt=0.42, under=0.020, plane=0.010))

MALE = dict(zrange=(1.60, 1.80), feats=[
    (0.033, 1.748, .032, .009, +.007),   # heavier brow ridge
    (0.035, 1.721, .022, .013, -.011),
    (0.035, 1.720, .012, .0070, +.004),
    (0.000, 1.716, .009, .026, +.010),
    (0.000, 1.686, .012, .009, +.017),
    (0.014, 1.680, .0075, .0065, +.007),
    (0.000, 1.6725, .013, .003, -.003),
    (0.000, 1.6665, .006, .004, +.002),
    (0.000, 1.6625, .022, .004, +.005),
    (0.000, 1.6575, .027, .0017, -.005),
    (0.000, 1.6520, .018, .0045, +.005),
    (0.000, 1.6440, .018, .003, -.003),
    (0.000, 1.6320, .022, .010, +.008),  # squarer chin
    (0.052, 1.700, .022, .015, +.006),
    (0.050, 1.668, .022, .012, -.003),
], jaw=dict(z=1.640, x=0.060, amt=0.006), gain=1.3,
   taper=dict(z_cheek=1.700, z_chin=1.630, z_neck=1.600, amt=0.34, under=0.022, plane=0.008))

def taper(ob, F):
    """V-shaped lower face: narrow the chin/jaw front, define the under-chin plane."""
    T = F["taper"]; me = ob.data
    for v in me.vertices:
        p = v.co
        if p.y > 0.03 or not (T["z_neck"] - 0.02 < p.z < T["z_cheek"]): continue
        ang = math.degrees(math.atan2(abs(p.x), -p.y)); fr = max(0.0, math.cos(math.radians(min(ang, 90))))
        # 0 at cheekbone height -> max at chin height
        u = (T["z_cheek"] - p.z) / (T["z_cheek"] - T["z_chin"]); u = max(0.0, min(1.0, u))
        k = T["amt"] * (u * u * (3 - 2 * u)) * fr ** 1.5
        p.x *= (1.0 - k)
        if p.z < T["z_chin"]:   # under-chin: pull back, fading in below the chin and out again into the neck
            s = (T["z_chin"] - p.z) / (T["z_chin"] - (T["z_neck"] - 0.02)); s = max(0.0, min(1.0, s))
            p.y += T["under"] * math.sin(math.pi * s) ** 1.2 * fr
        # cheek planes: turn the face sides back so it isn't a flat mask
        zc = 0.5 * (T["z_cheek"] + T["z_chin"]) + 0.03
        cw = math.exp(-((p.z - zc) / 0.05) ** 2)
        p.y += T.get("plane", 0.0) * cw * math.exp(-((ang - 55.0) / 22.0) ** 2)
    me.update()

def sculpt(ob, F):
    if "taper" in F: taper(ob, F)
    me = ob.data; z0, z1 = F["zrange"]; gain = F.get("gain", 1.0)
    for v in me.vertices:
        p = v.co
        if not (z0 < p.z < z1) or p.y > 0: continue
        ang = math.degrees(math.atan2(abs(p.x), -p.y))
        fw = math.exp(-(ang / 55.0) ** 2)
        d = 0.0
        for x0, zc, wx, wz, a in F["feats"]:
            for sx in ((x0, -x0) if x0 > 0 else (0.0,)):
                d += gain * a * math.exp(-((p.x - sx) / wx) ** 2 - ((p.z - zc) / wz) ** 2)
        J = F["jaw"]   # sharpen the jaw corner: push out sideways at the jaw angle
        jx = J["amt"] * math.exp(-((abs(p.x) - J["x"]) / 0.015) ** 2 - ((p.z - J["z"]) / 0.012) ** 2)
        n = Vector((p.x, p.y, 0)).normalized() if (p.x or p.y) else Vector((0, -1, 0))
        v.co = p + Vector((0, -1, 0)) * d * fw + Vector((math.copysign(1, p.x) if p.x else 0, 0, 0)) * jx * 0.7 + n * jx * 0.3
    me.update()

def apply_subsurf(ob, levels=1):
    """Bake one Catmull-Clark level into the cage (rest pose), keeping weights."""
    ss = ob.modifiers.get("Subsurf")
    keep = ss.levels if ss else 2
    if ss is None: ss = ob.modifiers.new("Subsurf", 'SUBSURF')
    ss.levels = levels; ss.render_levels = levels
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=ss.name)
    ss = ob.modifiers.new("Subsurf", 'SUBSURF'); ss.levels = 1; ss.render_levels = 1

NS = dict(sculpt=sculpt, apply_subsurf=apply_subsurf, FEMALE=FEMALE, MALE=MALE)
