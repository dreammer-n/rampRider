"""Step 7 game export (run in rider_female_01_game.blend).
rider_female_01.glb    : LOD0 meshes + rider_female_01_LOD1, rig_rider (rd_/spring_ extras), 9 ride_* actions,
                         corr_knee_L/R morphs (LOD0 body + boots), 1024 textures, meshopt.
rider_female_01_hq.glb : same with the 2048 textures.
helmet_retro_01.glb    : helmet_retro_01 + helmet_retro_01_LOD1 at the A-pose rest position (world, Y-up), extras
                         attach_bone='head' -> game: local = inverse(head bind world) * helmet world. meshopt.
The gear material is procedural: per-corner _GEAR attribute (from face gear_id) as in the engine test."""
import bpy, os, json, struct

ROOT = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/"
OUT = ROOT + "export/"
TEX = ROOT + "textures/"
LOD0 = ["belt_01", "body_female", "boots_01", "collar_01", "gloves_01", "hair_female_01", "zip_01"]
LOD1 = ["rider_female_01_LOD1"]
GEAR = ["belt_01", "boots_01", "collar_01", "gloves_01", "zip_01", "rider_female_01_LOD1"]
HELMET = ["helmet_retro_01", "helmet_retro_01_LOD1"]
IMGS = ("rider_female_basecolor", "rider_female_orm", "rider_female_normal")

COMMON = dict(export_format='GLB', use_selection=True, export_extras=True, export_apply=True, export_yup=True,
              export_image_format='WEBP', export_draco_mesh_compression_enable=False,
              export_meshopt_compression_enable=True, export_meshopt_extension='EXT_meshopt_compression',
              export_tangents=False, export_attributes=True, export_cameras=False, export_lights=False)

def _select(names):
    bpy.ops.object.select_all(action='DESELECT')
    for n in names:
        o = bpy.data.objects[n]; o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = bpy.data.objects[names[-1]]

def _gear_attr(names):
    done = []
    for n in names:
        me = bpy.data.objects[n].data; a = me.attributes.get("gear_id")
        if not a: continue
        fv = [0.0] * len(me.polygons); a.data.foreach_get("value", fv)
        cv = [0.0] * len(me.loops)
        for p in me.polygons:
            for li in p.loop_indices: cv[li] = fv[p.index]
        g = me.attributes.get("_gear") or me.attributes.new("_gear", 'FLOAT', 'CORNER'); g.data.foreach_set("value", cv)
        done.append(me)
    return done

def _clear_attr(mes):
    for me in mes:
        if "_gear" in me.attributes: me.attributes.remove(me.attributes["_gear"])

def _set_tex(k1):
    for n in IMGS:
        im = bpy.data.images[n]; im.filepath = TEX + n + ("_1k.png" if k1 else ".png"); im.reload()

def rider(path, k1=True, q=80):
    EX = bpy.app.driver_namespace["load"]("export_demo.py")
    rig = bpy.data.objects["rig_rider"]
    if not rig.animation_data: rig.animation_data_create()
    rig.animation_data.action = None
    for t in list(rig.animation_data.nla_tracks): rig.animation_data.nla_tracks.remove(t)
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    muted = []
    for n in ("boots_01", "body_female"):
        ks = bpy.data.objects[n].data.shape_keys
        for kb in ks.key_blocks[1:]: kb.mute = False; kb.value = 0.0
        if ks.animation_data:
            for fc in ks.animation_data.drivers: fc.mute = True; muted.append(fc)
    bpy.context.view_layer.update()
    tmp = src = None; mes = []
    try:
        tmp, src = EX["bake_with_keys"]("boots_01")
        mes = _gear_attr(GEAR)
        _set_tex(k1)
        _select(LOD0 + LOD1 + ["rig_rider"])
        bpy.ops.export_scene.gltf(filepath=path, export_skins=True, export_all_influences=False, export_influence_nb=4,
            export_rest_position_armature=True, export_def_bones=False, export_morph=True, export_morph_normal=True,
            export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_range=False,
            export_anim_single_armature=True, export_bake_animation=False, export_image_quality=q, **COMMON)
    finally:
        _set_tex(False); _clear_attr(mes)
        for fc in muted: fc.mute = False
        if tmp:
            me = tmp.data; bpy.data.objects.remove(tmp, do_unlink=True); bpy.data.meshes.remove(me)
            src.name = "boots_01"; src.data.name = src.data.name[:-4]
    return os.path.getsize(path)

def helmet(path=OUT + "helmet_retro_01.glb", q=80):
    keep = {}
    for n in HELMET:
        o = bpy.data.objects[n]; keep[n] = (o.parent, o.parent_type, o.parent_bone, o.matrix_parent_inverse.copy(), o.matrix_basis.copy())
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        o["attach_bone"] = "head"; o["attach_space"] = "rest_world"
    # size target 0.25 MB: ORM + normal at 512 (the helmet is small on screen), base colour stays 1024
    for n in ("helmet_orm", "helmet_normal"):
        im = bpy.data.images[n]; im.filepath = TEX + n + "_512.png"; im.reload()
    try:
        _select(HELMET)
        bpy.ops.export_scene.gltf(filepath=path, export_skins=False, export_animations=False, export_morph=False,
                                  export_image_quality=q, **COMMON)
    finally:
        for n in ("helmet_orm", "helmet_normal"):
            im = bpy.data.images[n]; im.filepath = TEX + n + ".png"; im.reload()
        for n, (p, pt, pbn, mpi, mb) in keep.items():
            o = bpy.data.objects[n]; o.parent = p; o.parent_type = pt; o.parent_bone = pbn; o.matrix_parent_inverse = mpi; o.matrix_basis = mb
            for k in ("attach_bone", "attach_space"):
                if k in o: del o[k]
    return os.path.getsize(path)

def summary(path):
    with open(path, "rb") as f:
        f.read(12); ln, _ = struct.unpack("<II", f.read(8)); js = json.loads(f.read(ln))
    tris = {}
    for m in js["meshes"]:
        tris[m["name"]] = sum(js["accessors"][p["indices"]]["count"] // 3 for p in m["primitives"])
    imgs = [(i.get("name"), i.get("mimeType"), js["bufferViews"][i["bufferView"]]["byteLength"]) for i in js.get("images", [])]
    return dict(bytes=os.path.getsize(path), ext=js.get("extensionsUsed"), anims=[a["name"] for a in js.get("animations", [])],
                tris=tris, images=imgs, nodes=[n.get("name") for n in js["nodes"] if "mesh" in n or "children" not in n][:40])

NS = dict(rider=rider, helmet=helmet, summary=summary)
