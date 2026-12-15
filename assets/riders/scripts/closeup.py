import bpy, math
from mathutils import Vector

def closeup(objs, target, view_dir, scale, out, res=800, up=(0, 0, 1), clip=0.25):
    """Ortho clay render looking along view_dir (camera -> target) at a world target."""
    C = bpy.app.driver_namespace["cmp"]; cam = C["setup"]()
    sc = bpy.context.scene
    keep = (sc.render.resolution_x, sc.render.resolution_y, cam.data.ortho_scale, cam.location.copy(), cam.rotation_euler.copy())
    sc.render.resolution_x = res; sc.render.resolution_y = res
    cam.data.ortho_scale = scale; keepclip = cam.data.clip_start; cam.data.clip_start = 3.0 - clip
    vd = Vector(view_dir).normalized(); t = Vector(target)
    cam.location = t - vd * 3.0
    cam.rotation_euler = vd.to_track_quat('-Z', 'Y').to_euler()
    shown = set(objs); saved = {}
    for o in sc.objects:
        if o.type in ('MESH', 'CURVE'):
            saved[o.name] = o.hide_render; o.hide_render = o.name not in shown
    sc.render.filepath = out; bpy.ops.render.render(write_still=True)
    for n, v in saved.items(): bpy.data.objects[n].hide_render = v
    sc.render.resolution_x, sc.render.resolution_y = keep[0], keep[1]
    cam.data.ortho_scale = keep[2]; cam.location = keep[3]; cam.rotation_euler = keep[4]; cam.data.clip_start = keepclip
    return out

def montage(paths, out, cols):
    import numpy as np
    C = bpy.app.driver_namespace["cmp"]
    ims = [C["load"](p) for p in paths]; h, w = ims[0].shape[:2]
    rows = (len(ims) + cols - 1) // cols
    M = np.zeros((rows * h, cols * w, 4), np.float32); M[..., :3] = 0.2; M[..., 3] = 1
    for i, a in enumerate(ims):
        r, c = divmod(i, cols); al = a[..., 3:4]
        M[r * h:(r + 1) * h, c * w:(c + 1) * w, :3] = a[..., :3] * al + 0.2 * (1 - al)
    img = bpy.data.images.new("_montage", cols * w, rows * h, alpha=True)
    img.pixels.foreach_set(M[::-1].ravel()); img.filepath_raw = out; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img); return out

NS = dict(closeup=closeup, montage=montage)
