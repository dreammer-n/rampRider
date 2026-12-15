import bpy, bmesh, math
from mathutils import Vector
BASE = "C:/Users/simon/Desktop/rampRider/assets/riders/scripts/"
OUT = "C:/Users/simon/Desktop/rampRider/assets/riders/renders/"
TMP = "C:/Users/simon/AppData/Local/Temp/claude/s/933886462079/scratchpad/"

def load(fn):
    ns = {}; exec(compile(open(BASE + fn).read(), fn, "exec"), ns); return ns

def rebuild():
    g = load("body_gen3.py"); sp = load("body_specs3.py"); cu = load("closeup.py")
    D = bpy.app.driver_namespace; D["bg3"] = g; D["sp3"] = sp; D["cu"] = cu
    coll = bpy.data.collections["bodies"]; rep = []
    for who, name, cx in [("female", "body_female", -1.5), ("male", "body_male", 1.5)]:
        o = g["make_body"](name, cx, sp["SPECS"][who], coll)
        bm = bmesh.new(); bm.from_mesh(o.data)
        nm = [e for e in bm.edges if not e.is_manifold and not (abs(e.verts[0].co.x) < 1e-5 and abs(e.verts[1].co.x) < 1e-5)]
        rep.append(f"{name}: {len(bm.faces)} half-cage quads, non-manifold {len(nm)}, non-quads {sum(len(f.verts) != 4 for f in bm.faces)}")
        bm.free()
    return rep

def hands_feet(tag):
    D = bpy.app.driver_namespace; cu = D["cu"]; sp = D["sp3"]["SPECS"]
    d = Vector((math.sin(math.radians(45)), 0, -math.cos(math.radians(45)))); u = Vector((d.x, 0, -d.z))
    paths = []
    for who, name, cx in [("male", "body_male", 1.5), ("female", "body_female", -1.5)]:
        S = sp[who]; J = Vector(S["shoulder"]); t = S["arm"][-1]["t"] + S["hand"]["palm"] * 0.75
        hc = J + d * t + Vector((cx, 0, 0))
        for k, vd in enumerate([(0, 1, 0), (-u.x, 0, -u.z), (u.x, 0, u.z), (0, -1, 0)]):
            p = TMP + f"h_{who}_{k}.png"; cu["closeup"]([name], hc, vd, 0.24, p, res=600, clip=0.15); paths.append(p)
        L = S["foot"]["length"]
        fc = Vector((cx + S["leg"][-1]["c"][0], S["leg"][-1]["c"][1] - 0.06, 0.08))
        for k, vd in enumerate([(-1, 0, 0), (1, 0, 0)]):
            p = TMP + f"f_{who}_{k}.png"; cu["closeup"]([name], fc, vd, 0.34, p, res=600, clip=0.2 if k == 0 else 0.1); paths.append(p)
    return cu["montage"](paths, OUT + f"{tag}.png", 6)

def full_build(face=True):
    """bodies -> rig_rider_* -> auto weights + post-process -> bake 1 subdiv level -> face sculpt."""
    rep = rebuild()
    D = bpy.app.driver_namespace
    rg = load("rig.py"); wt = load("weights.py"); fc = load("face.py")
    D["rig"] = rg; D["wt"] = wt; D["face"] = fc
    G = D["bg3"]; SP = D["sp3"]["SPECS"]; coll = bpy.data.collections["bodies"]
    for who, cx in [("female", -1.5), ("male", 1.5)]:
        rig = rg["build_armature"](f"rig_rider_{who}", cx, rg["joints"](SP[who], G), coll)
        body = bpy.data.objects[f"body_{who}"]
        rg["skin"](body, rig); wt["process"](body, rig, SP[who])
        if face:
            fc["apply_subsurf"](body, 1)
            fc["sculpt"](body, fc["FEMALE"] if who == "female" else fc["MALE"])
        rep.append(f"{who}: {len(body.data.polygons)} quads after bake")
    return rep
