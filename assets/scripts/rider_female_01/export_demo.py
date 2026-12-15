"""Export rider_female_01 for the web game demo: skinned meshes + helmet, rig with rd_/spring_ extras,
all ride_* actions as glTF animations, corr_knee_* morph targets, WebP textures. No Draco (morph targets)."""
import bpy, os, json, struct

OUT = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/export/"
MESHES = ["belt_01", "body_female", "boots_01", "collar_01", "gloves_01", "hair_female_01", "helmet_retro_01", "zip_01"]

def bake_with_keys(name):
    """apply the non-armature modifiers while keeping shape keys (the glTF exporter drops keys when it applies modifiers).
    Renames the source to <name>_src and returns (temp, src) so the caller can restore."""
    src = bpy.data.objects[name]; keys = src.data.shape_keys.key_blocks
    arm = [m for m in src.modifiers if m.type == 'ARMATURE']
    for m in arm: m.show_viewport = False
    vals = {k.name: (k.value, k.mute) for k in keys}
    # freeze angle-limited bevels to the basis edge set so every shape has the same topology
    import bmesh, math
    frozen = []
    for m in src.modifiers:
        if m.type == 'BEVEL' and m.limit_method == 'ANGLE':
            bm = bmesh.new(); bm.from_mesh(src.data)
            sel = [e.index for e in bm.edges if e.is_manifold and e.calc_face_angle(0) >= m.angle_limit]
            bm.free()
            at = src.data.attributes.get("bevel_weight_edge") or src.data.attributes.new("bevel_weight_edge", 'FLOAT', 'EDGE')
            w = [0.0] * len(src.data.edges)
            for i in sel: w[i] = 1.0
            at.data.foreach_set("value", w)
            frozen.append(m); m.limit_method = 'WEIGHT'
    def grab(active):
        for k in keys[1:]: k.mute = False; k.value = 1.0 if k.name == active else 0.0
        bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
        return bpy.data.meshes.new_from_object(src.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    base = grab(None); shapes = {k.name: grab(k.name) for k in keys[1:]}
    for k in keys: k.value, k.mute = vals[k.name]
    for m in arm: m.show_viewport = True
    for m in frozen: m.limit_method = 'ANGLE'
    if "bevel_weight_edge" in src.data.attributes and frozen: src.data.attributes.remove(src.data.attributes["bevel_weight_edge"])
    for kn, me in shapes.items():
        if len(me.vertices) != len(base.vertices): raise RuntimeError(f"{name}:{kn} topology differs")
    src.name = name + "_src"; src.data.name = src.data.name + "_src"; base.name = name
    tmp = bpy.data.objects.new(name, base); bpy.context.scene.collection.objects.link(tmp)
    tmp.parent = src.parent; tmp.matrix_parent_inverse = src.matrix_parent_inverse.copy(); tmp.matrix_basis = src.matrix_basis.copy()
    for g in src.vertex_groups: tmp.vertex_groups.new(name=g.name)
    for k, v in src.items():
        if not k.startswith("_"): tmp[k] = v
    md = tmp.modifiers.new("Armature", 'ARMATURE'); md.object = arm[0].object if arm else bpy.data.objects["rig_rider"]
    tmp.shape_key_add(name="Basis", from_mix=False)
    for kn, me in shapes.items():
        if len(me.vertices) != len(base.vertices): raise RuntimeError(f"{name}:{kn} topology differs")
        kb = tmp.shape_key_add(name=kn, from_mix=False)
        kb.data.foreach_set("co", [c for v in me.vertices for c in v.co]); bpy.data.meshes.remove(me)
    return tmp, src

def export(path=OUT + "rider_female_01_demo.glb", q=82):
    rig = bpy.data.objects["rig_rider"]
    if rig.animation_data:
        rig.animation_data.action = None
        for t in list(rig.animation_data.nla_tracks): rig.animation_data.nla_tracks.remove(t)
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    rig.location = (0, 0, 0); rig.rotation_euler = (0, 0, 0)
    # shape-key drivers would bake into the actions as morph animation; export the keys at 0 and let the game drive them
    muted = []
    for n in ("boots_01", "body_female"):
        for kb in bpy.data.objects[n].data.shape_keys.key_blocks[1:]:
            kb.mute = False; kb.value = 0.0
            ad = bpy.data.objects[n].data.shape_keys.animation_data
            if ad:
                for fc in ad.drivers: fc.mute = True; muted.append(fc)
    bpy.context.view_layer.update()
    try:
        tmp, src = bake_with_keys("boots_01")
    except Exception:
        for fc in muted: fc.mute = False
        raise
    # rider_gear is procedural (colour/roughness/metal chosen by the face attribute gear_id): ship the id as a
    # per-corner custom attribute (_GEAR in glTF) so the game shader can rebuild the material
    gear = []
    for n in ("belt_01", "boots_01", "collar_01", "gloves_01", "zip_01"):
        me = bpy.data.objects[n].data; src_a = me.attributes.get("gear_id")
        if not src_a: continue
        fv = [0.0] * len(me.polygons); src_a.data.foreach_get("value", fv)
        cv = [0.0] * len(me.loops)
        for p in me.polygons:
            for li in p.loop_indices: cv[li] = fv[p.index]
        a = me.attributes.get("_gear") or me.attributes.new("_gear", 'FLOAT', 'CORNER'); a.data.foreach_set("value", cv); gear.append(me)
    bpy.ops.object.select_all(action='DESELECT')
    for n in MESHES + ["rig_rider"]:
        o = bpy.data.objects[n]; o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True,
        export_skins=True, export_all_influences=False, export_influence_nb=4, export_apply=True, export_yup=True,
        export_rest_position_armature=True, export_def_bones=False, export_morph=True, export_morph_normal=True,
        export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
        export_frame_range=False, export_anim_single_armature=True, export_bake_animation=False,
        export_image_format='WEBP', export_image_quality=q, export_draco_mesh_compression_enable=False,
        export_tangents=False, export_attributes=True)
    for me in gear:
        if "_gear" in me.attributes: me.attributes.remove(me.attributes["_gear"])
    for fc in muted: fc.mute = False
    me = tmp.data; bpy.data.objects.remove(tmp, do_unlink=True); bpy.data.meshes.remove(me); src.name = "boots_01"; src.data.name = src.data.name[:-4]
    return summary(path)

def summary(path):
    with open(path, "rb") as f:
        f.read(12); ln, _ = struct.unpack("<II", f.read(8)); js = json.loads(f.read(ln))
    out = dict(bytes=os.path.getsize(path), anims=[a["name"] for a in js.get("animations", [])],
               meshes={m["name"]: [len(p.get("targets", [])) for p in m["primitives"]] for m in js["meshes"]},
               morph_names={m["name"]: m.get("extras", {}).get("targetNames") for m in js["meshes"] if m.get("extras")},
               images=[(i.get("name"), i.get("mimeType")) for i in js.get("images", [])],
               attrs={m["name"]: sorted(m["primitives"][0]["attributes"]) for m in js["meshes"]},
               skins=len(js.get("skins", [])))
    return out

NS = dict(export=export, summary=summary)
