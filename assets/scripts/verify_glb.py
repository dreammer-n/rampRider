"""Run in a clean Blender:  blender -b --factory-startup --python verify_glb.py -- <file.glb> [max_bytes]
Rider GLB: bone names/hierarchy, custom props (rd_*, spring_*, rd_corrective, rd_limits incl. 'order',
spring_collide), 9 ride actions, corr_knee morphs, _GEAR attribute, LOD1 present, weights (<=4, sum 1) after
re-import, compression extension, texture list, file size. Helmet GLB (no skin): meshes + LOD1, attach extras,
textures, size. Bike GLB (node bike_body): hierarchy, hand_L/R on the real grips, LOD1 ratio, <=3 materials
with a paint slot, tris. Prints 'RESULT: PASS' or 'RESULT: FAIL <reasons>'."""
import bpy, sys, json, struct, os
import numpy as np

args = sys.argv[sys.argv.index("--") + 1:]
path = args[0]; max_bytes = int(args[1]) if len(args) > 1 else None
EXPECT = {"pelvis": None, "spine": "pelvis", "chest": "spine", "neck": "chest", "head": "neck",
          "upperarm_L": "chest", "forearm_L": "upperarm_L", "hand_L": "forearm_L",
          "upperarm_R": "chest", "forearm_R": "upperarm_R", "hand_R": "forearm_R",
          "thigh_L": "pelvis", "shin_L": "thigh_L", "foot_L": "shin_L",
          "thigh_R": "pelvis", "shin_R": "thigh_R", "foot_R": "shin_R",
          "chest_soft_L": "chest", "chest_soft_R": "chest", "glute_soft_L": "pelvis", "glute_soft_R": "pelvis",
          "hair_tail_1": "head", "hair_tail_2": "hair_tail_1"}
SOFT = ("chest_soft_L", "chest_soft_R", "glute_soft_L", "glute_soft_R", "hair_tail_1", "hair_tail_2")
RAG = ["rd_shape", "rd_radius", "rd_length", "rd_center", "rd_mass", "rd_limits", "rd_ragdoll"]
SPR = ["spring_stiffness", "spring_damping", "spring_max_offset_cm", "rd_ragdoll"]
ACTIONS = ["ride_sit", "ride_lean_forward", "ride_lean_back", "ride_wheelie", "ride_lean_left", "ride_lean_right",
           "ride_stand", "ride_air_superman", "ride_air_nohands"]
fail = []
def check(ok, msg):
    if not ok: fail.append(msg)
    return ok

with open(path, "rb") as f:
    f.read(12); ln, typ = struct.unpack("<II", f.read(8)); js = json.loads(f.read(ln))
size = os.path.getsize(path)
print("JSON: bytes", size, "limit", max_bytes, "extensions", js.get("extensionsUsed"))
if max_bytes: check(size <= max_bytes, f"size {size} > {max_bytes}")
check("EXT_meshopt_compression" in js.get("extensionsUsed", []), "no meshopt")
check("KHR_draco_mesh_compression" not in js.get("extensionsUsed", []), "draco used")
check(not js.get("cameras") and not js.get("extensions", {}).get("KHR_lights_punctual"), "camera/light exported")
nodes = js["nodes"]; skins = js.get("skins", [])
imgs = [(i.get("name"), i.get("mimeType"), js["bufferViews"][i["bufferView"]]["byteLength"]) for i in js.get("images", [])]
print("JSON: images", imgs)
check(len({i[0] for i in imgs}) == len(imgs), "duplicate images")
used = {t.get("source", t.get("extensions", {}).get("EXT_texture_webp", {}).get("source")) for t in js.get("textures", [])}
check(len(used) == len(imgs), "unused images")
tris = {m["name"]: sum(js["accessors"][p["indices"]]["count"] // 3 for p in m["primitives"]) for m in js["meshes"]}
print("JSON: tris", tris)
rider = bool(skins)
bike = any(n.get("name") == "bike_body" for n in nodes)
# bike: node -> expected parent (glTF), plus LOD1 copies of the moving parts
BIKE = {"bike_body": None, "fork": "bike_body", "wheel_front": "fork", "swingarm": "bike_body",
        "wheel_rear": "swingarm", "shock_rear": "bike_body", "seat_point": "bike_body", "foot_L": "bike_body",
        "foot_R": "bike_body", "hand_L": "fork", "hand_R": "fork",
        "bike_body_LOD1": None, "fork_LOD1": "bike_body_LOD1", "wheel_front_LOD1": "fork_LOD1",
        "swingarm_LOD1": "bike_body_LOD1", "wheel_rear_LOD1": "swingarm_LOD1", "shock_rear_LOD1": "bike_body_LOD1"}
# hand_L/R must sit on the real grips (Blender world, Z-up), fixed in the rider session
GRIPS = {"hand_L": (0.405, -0.218, 1.212), "hand_R": (-0.405, -0.224, 1.205)}

if bike:
    import numpy as _np
    par = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []): par[c] = i
    byname = {n.get("name"): i for i, n in enumerate(nodes)}
    wrong = [(k, v) for k, v in BIKE.items() if k not in byname or
             (nodes[par[byname[k]]]["name"] if byname[k] in par else None) != v]
    print("JSON: bike hierarchy problems", wrong); check(not wrong, "bike hierarchy")
    def world(i):
        def local(n):
            t = _np.array(n.get("translation", [0, 0, 0])); q = n.get("rotation", [0, 0, 0, 1]); s = n.get("scale", [1, 1, 1])
            x, y, z, w = q
            R = _np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                           [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]) * _np.array(s)
            M = _np.eye(4); M[:3, :3] = R; M[:3, 3] = t; return M
        M = local(nodes[i])
        while i in par: i = par[i]; M = local(nodes[i]) @ M
        return M
    for h, (bx, by, bz) in GRIPS.items():
        p = world(byname[h])[:3, 3]; blender = (p[0], -p[2], p[1])        # glTF Y-up -> Blender Z-up
        err = sum((a - b) ** 2 for a, b in zip(blender, (bx, by, bz))) ** .5
        print(f"JSON: {h} at {tuple(round(x, 3) for x in blender)} (Blender), error {err*1000:.1f} mm")
        check(err < 0.002, f"{h} not on grip")
    lod0 = sum(v for k, v in tris.items() if not k.endswith("_LOD1")); lod1 = sum(v for k, v in tris.items() if k.endswith("_LOD1"))
    print("JSON: LOD0 tris", lod0, "LOD1 tris", lod1, f"ratio {lod1/lod0:.2f}")
    check(lod0 <= 15500, "bike LOD0 > 15.5k"); check(0.3 <= lod1 / lod0 <= 0.5, "bike LOD1 ratio")
    mats = [m["name"] for m in js.get("materials", [])]; print("JSON: materials", mats)
    check(len(mats) <= 3 and "paint" in mats, "bike materials")

if rider:
    jn = {nodes[j]["name"]: nodes[j] for s in skins for j in s["joints"]}
    check(not [b for b in EXPECT if b not in jn], "missing joints")
    bad = []
    for b, n in jn.items():
        ex = n.get("extras", {}); need = SPR if b in SOFT else RAG
        m = [k for k in need if k not in ex]
        if m: bad.append((b, m))
        if b not in SOFT:
            lim = json.loads(ex.get("rd_limits", "{}"))
            if "x" in lim and "order" not in lim: bad.append((b, "rd_limits without order"))
    for b in ("hair_tail_1", "hair_tail_2"):
        if "spring_collide" not in jn[b].get("extras", {}): bad.append((b, "spring_collide"))
    for b in ("shin_L", "shin_R"):
        if "rd_corrective" not in jn[b].get("extras", {}): bad.append((b, "rd_corrective"))
    print("JSON: joints with missing extras", bad); check(not bad, "missing extras")
    print("JSON: total rd_mass", round(sum(n.get("extras", {}).get("rd_mass", 0) for n in jn.values()), 2))
    anims = [a["name"] for a in js.get("animations", [])]
    print("JSON: animations", len(anims), anims); check(sorted(anims) == sorted(ACTIONS), "actions")
    morph = {m["name"]: m.get("extras", {}).get("targetNames") for m in js["meshes"] if m.get("extras", {}).get("targetNames")}
    print("JSON: morphs", morph)
    for mn in ("body_female", "boots_01"): check(morph.get(mn) == ["corr_knee_L", "corr_knee_R"], f"morphs {mn}")
    gear = [m["name"] for m in js["meshes"] if any("_GEAR" in p["attributes"] for p in m["primitives"])]
    print("JSON: _GEAR on", gear)
    for mn in ("belt_01", "boots_01", "collar_01", "gloves_01", "zip_01", "rider_female_01_LOD1"): check(mn in gear, f"_GEAR {mn}")
    check("rider_female_01_LOD1" in tris, "LOD1 missing")
    lod0 = sum(v for k, v in tris.items() if not k.endswith("_LOD1"))
    print("JSON: LOD0 tris", lod0, "LOD1 tris", tris.get("rider_female_01_LOD1"))
    check(lod0 <= 12000, "LOD0 > 12k")
    for m in js["meshes"]:
        for p in m["primitives"]: check("JOINTS_1" not in p["attributes"], f"{m['name']} > 4 influences")
elif not bike:
    names = [n.get("name") for n in nodes]
    print("JSON: nodes", names, [n.get("extras") for n in nodes])
    check(any(n.endswith("_LOD1") for n in names), "LOD1 missing")
    check(all(n.get("extras", {}).get("attach_bone") == "head" for n in nodes if "mesh" in n), "attach_bone extras")
    check(sum(v for k, v in tris.items() if not k.endswith("_LOD1")) <= 3000, "helmet > 3k")

# ---- re-import into the empty factory scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=path)
if rider:
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE']; A = arm[0]; bones = A.data.bones
    wrong = [(b.name, b.parent.name if b.parent else None) for b in bones
             if b.name in EXPECT and (b.parent.name if b.parent else None) != EXPECT[b.name]]
    print("IMPORT: bones", len(bones), "unexpected", [b.name for b in bones if b.name not in EXPECT], "wrong parents", wrong)
    check(not wrong and len([b for b in bones if b.name in EXPECT]) == len(EXPECT), "hierarchy")
    print("IMPORT: actions", sorted(a.name for a in bpy.data.actions))
for o in bpy.data.objects:
    if o.type != 'MESH' or o.name.startswith("Icosphere"): continue
    me = o.data; n = len(me.vertices)
    cnt = np.array([sum(1 for g in v.groups if g.weight > 1e-4) for v in me.vertices]); sm = np.array([sum(g.weight for g in v.groups) for v in me.vertices])
    err = float(np.abs(sm - 1).max()) if cnt.max() else 0.0
    print(f"IMPORT mesh {o.name:22s} verts {n:5d} max_infl {cnt.max() if n else 0} unweighted {(cnt == 0).sum()} "
          f"sum_err {err:.4f} keys {[k.name for k in me.shape_keys.key_blocks] if me.shape_keys else []}")
    if rider: check(cnt.max() <= 4 and (cnt == 0).sum() == 0 and err < 2e-3, f"weights {o.name}")
print("RESULT:", "PASS" if not fail else "FAIL " + "; ".join(fail))
