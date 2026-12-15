"""bike_1 game export (meshopt, no Draco). Run headless:
  blender -b assets/bike_1/bike_1.blend --python assets/bike_1/export_bike.py -- <out_dir>
Writes <out_dir>/bike_1.glb (1024 textures) and <out_dir>/bike_1_hq.glb (2048 textures).
Exports the bike_body hierarchy (LOD0: bike_body, fork, wheel_front, wheel_rear, swingarm, shock_rear and the
seat_point / hand_L/R / foot_L/R empties) plus the bike_body_LOD1 hierarchy. Y-up, real scale, no cameras/lights.
The .blend is not saved (texture paths and the hp_mats bookkeeping props are only changed in memory)."""
import bpy, os, sys

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = args[0] if args else os.path.join(os.path.dirname(bpy.data.filepath), "export")
os.makedirs(OUT, exist_ok=True)
TEX = os.path.join(os.path.dirname(bpy.data.filepath), "textures")
IMGS = ("bike_1_basecolor", "bike_1_orm", "bike_1_normal")
ROOTS = ("bike_body", "bike_body_LOD1")

def tree(o):
    yield o
    for c in o.children: yield from tree(c)

objs = [o for r in ROOTS for o in tree(bpy.data.objects[r])]
for o in objs:
    if "hp_mats" in o: del o["hp_mats"]          # bake bookkeeping, not game data
    for c in o.users_collection: c.hide_viewport = False   # the 'lod1' collection is viewport-disabled in the .blend

def set_tex(k1):
    for n in IMGS:
        im = bpy.data.images[n + ".png"]
        im.filepath = os.path.join(TEX, n + ("_1k.png" if k1 else ".png")); im.reload()

def export(path, k1, q=82):
    set_tex(k1)
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = bpy.data.objects["bike_body"]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True,
        export_apply=True, export_yup=True, export_image_format='WEBP', export_image_quality=q,
        export_draco_mesh_compression_enable=False, export_meshopt_compression_enable=True,
        export_meshopt_extension='EXT_meshopt_compression', export_tangents=False, export_cameras=False,
        export_lights=False, export_skins=False, export_animations=False, export_morph=False)
    print("EXPORTED", path, os.path.getsize(path))

export(os.path.join(OUT, "bike_1.glb"), True, q=75)
export(os.path.join(OUT, "bike_1_hq.glb"), False)
