"""Render + reference-overlay helpers for rider_female_01 (Blender 5.x, numpy only)."""
import bpy, math
import numpy as np
from mathutils import Vector

ROOT = "C:/Users/simon/Desktop/rampRider/assets/"
REF = ROOT + "reference/rider/"
OUT = ROOT + "rider_female_01/renders/"
TMP = "C:/Users/simon/AppData/Local/Temp/claude/s/933886462079/scratchpad/"
FIG_TOP = 1.755      # metres: top of the sheet figure (helmet ~+3.5 cm, block heel ~+4 cm on a 1.68 m body)

def setup():
    sc = bpy.context.scene
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try: sc.render.engine = eng; break
        except TypeError: pass
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard' if 'Standard' in [i.identifier for i in bpy.types.ColorManagedViewSettings.bl_rna.properties['view_transform'].enum_items] else sc.view_settings.view_transform
    if not sc.world: sc.world = bpy.data.worlds.new("World")
    w = sc.world; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.42, 0.44, 0.47, 1); bg.inputs[1].default_value = 0.9
    cam = bpy.data.objects.get("_cam")
    if not cam:
        cam = bpy.data.objects.new("_cam", bpy.data.cameras.new("_cam")); sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; sc.camera = cam; cam.data.clip_end = 20
    for name, rot, energy, size in (("_key", (55, 0, -35), 3.2, 4), ("_fill", (65, 0, 60), 1.2, 6), ("_rim", (60, 0, 165), 2.4, 3)):
        L = bpy.data.objects.get(name)
        if not L:
            L = bpy.data.objects.new(name, bpy.data.lights.new(name, 'SUN')); sc.collection.objects.link(L)
        L.data.energy = energy; L.rotation_euler = [math.radians(a) for a in rot]; L.data.angle = math.radians(size)
    return cam

VIEWS = dict(front=(0, 1, 0), side=(1, 0, 0), back=(0, -1, 0), q34=(0.62, 0.78, -0.05), q34b=(-0.62, -0.78, -0.05),
             sideL=(-1, 0, 0))

def render(objs, view, out, target=(0, 0, 0.88), scale=1.9, res=(600, 1200), clip=None):
    """ortho render; scale = ortho width in metres (render is res[0] wide)."""
    sc = bpy.context.scene; cam = setup()
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.resolution_percentage = 100
    cam.data.ortho_scale = scale * max(1, res[1] / res[0]) if res[1] > res[0] else scale
    vd = Vector(VIEWS.get(view, view)).normalized(); t = Vector(target)
    cam.location = t - vd * 6.0; cam.rotation_euler = vd.to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_start = 6.0 - clip if clip else 0.05
    shown = set(objs); saved = {}
    for o in sc.objects:
        if o.type in ('MESH', 'CURVE', 'EMPTY'):
            saved[o.name] = o.hide_render; o.hide_render = o.name not in shown
    sc.render.filepath = out; bpy.ops.render.render(write_still=True)
    for n, v in saved.items(): bpy.data.objects[n].hide_render = v
    return out

def load_px(path):
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1]          # row 0 = top

def save_px(arr, path):
    h, w = arr.shape[:2]
    im = bpy.data.images.new("_tmp_save", w, h, alpha=True)
    im.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).astype(np.float32).ravel())
    im.filepath_raw = path; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
    return path

def ref_mask(img):
    """figure mask of a reference image (light grey background)."""
    bgc = np.median(np.concatenate([img[:8, :, :3].reshape(-1, 3), img[-8:, :, :3].reshape(-1, 3)]), 0)
    d = np.abs(img[..., :3] - bgc).sum(-1)
    return d > 0.10

def fit_resize(img, H):
    """nearest-neighbour resize to height H (keeps aspect)."""
    h, w = img.shape[:2]; W = max(1, int(round(w * H / h)))
    yi = (np.arange(H) * h / H).astype(int); xi = (np.arange(W) * w / W).astype(int)
    return img[yi][:, xi]

def overlay(objs, view, ref_name, out, mpp=0.0016, target_x=0.0):
    """render the model at mpp metres/pixel with feet on the bottom row; draw its outline over the reference
    figure scaled so the figure's height = FIG_TOP. Returns path. Side views: reference faces left (-Y in the render)."""
    ref = load_px(REF + ref_name)
    m = ref_mask(ref); rows = np.where(m.any(1))[0]; cols = np.where(m.any(0))[0]
    top, bot = rows[0], rows[-1]
    s = (FIG_TOP / mpp) / (bot - top)                       # reference pixels -> canvas pixels
    Hc = int(round(1.85 / mpp)); Wc = int(round(1.10 / mpp)) if view not in ("side", "sideL") else int(round(0.80 / mpp))
    # reference placed with its feet on the canvas ground row, centred
    R = fit_resize(ref, max(2, int(round(ref.shape[0] * s))))
    rm = ref_mask(R); rr = np.where(rm.any(1))[0]; rc = np.where(rm.any(0))[0]
    ground = Hc - 10
    oy = ground - rr[-1]; ox = Wc // 2 - int((rc[0] + rc[-1]) / 2)
    canvas = np.zeros((Hc, Wc, 4), np.float32); canvas[..., :3] = 0.92; canvas[..., 3] = 1
    y0, x0 = max(0, oy), max(0, ox); y1 = min(Hc, oy + R.shape[0]); x1 = min(Wc, ox + R.shape[1])
    canvas[y0:y1, x0:x1, :3] = R[y0 - oy:y1 - oy, x0 - ox:x1 - ox, :3]
    # model render at the same scale: ortho width = Wc*mpp, camera centred so z=0 lands on the ground row
    sc = bpy.context.scene
    zc = (Hc / 2 - 10) * mpp      # world z at canvas centre
    tgt = (target_x, 0, zc) if view not in ("side", "sideL") else (0, 0, zc)
    p = render(objs, view, TMP + "_ov.png", target=tgt, scale=Wc * mpp, res=(Wc, Hc))
    M = load_px(p); a = M[..., 3] > 0.5
    edge = a ^ np.roll(a, 1, 0) | a ^ np.roll(a, 1, 1) | a ^ np.roll(a, -1, 0) | a ^ np.roll(a, -1, 1)
    edge = edge | np.roll(edge, 1, 1) | np.roll(edge, 1, 0)
    blend = canvas.copy()
    blend[..., :3] = canvas[..., :3] * 0.55 + M[..., :3] * M[..., 3:4] * 0.45 + canvas[..., :3] * (1 - M[..., 3:4]) * 0.45
    blend[edge, :3] = (1.0, 0.1, 0.05)
    # side-by-side: reference | model render | overlay
    mr = canvas.copy(); mr[..., :3] = M[..., :3] * M[..., 3:4] + 0.92 * (1 - M[..., 3:4])
    return save_px(np.concatenate([canvas, mr, blend], 1), out)

def montage(paths, out, cols, bgv=0.92):
    ims = [load_px(p) for p in paths]; H = max(i.shape[0] for i in ims)
    ims = [fit_resize(i, H) for i in ims]
    rows = (len(ims) + cols - 1) // cols; W = max(i.shape[1] for i in ims)
    M = np.zeros((rows * H, cols * W, 4), np.float32); M[..., :3] = bgv; M[..., 3] = 1
    for k, a in enumerate(ims):
        r, c = divmod(k, cols); al = a[..., 3:4]
        M[r * H:r * H + a.shape[0], c * W:c * W + a.shape[1], :3] = a[..., :3] * al + bgv * (1 - al)
    return save_px(M, out)

NS = dict(setup=setup, render=render, overlay=overlay, montage=montage, load_px=load_px, save_px=save_px, ref_mask=ref_mask)

def _runs(row):
    """list of (start, end) runs of True in a 1-D bool array."""
    d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
    s = np.where(d == 1)[0]; e = np.where(d == -1)[0] - 1
    return list(zip(s, e))

def profiles(objs, view, ref_name, mpp=0.002, zs=None):
    """per-height silhouette data in metres for reference and model, same calibration as overlay().
    front/back: half width of the run containing the body centre (and the full outer extent incl. legs).
    side (sideL, faces left): front edge and back edge relative to a common axis (aligned at knee height)."""
    ref = load_px(REF + ref_name)
    m = ref_mask(ref); rows = np.where(m.any(1))[0]; top, bot = rows[0], rows[-1]
    s = (FIG_TOP / mpp) / (bot - top)
    R = fit_resize(ref, max(2, int(round(ref.shape[0] * s)))); rm = ref_mask(R)
    rr = np.where(rm.any(1))[0]; ground_r = rr[-1]
    Hc = int(round(1.85 / mpp)); Wc = int(round(1.10 / mpp)) if view not in ("side", "sideL") else int(round(0.80 / mpp))
    zc = (Hc / 2 - 10) * mpp
    p = render(objs, view, TMP + "_pf.png", target=(0, 0, zc), scale=Wc * mpp, res=(Wc, Hc))
    M = load_px(p)[..., 3] > 0.5; ground_m = Hc - 10
    zs = zs if zs is not None else np.arange(0.05, 1.70, 0.01)
    out = {}
    for name, mask, g in (("ref", rm, ground_r), ("model", M, ground_m)):
        cx = None; data = []
        cols = np.where(mask.any(0))[0]
        for z in zs:
            r = int(round(g - z / mpp))
            if r < 0 or r >= mask.shape[0]: data.append(None); continue
            runs = _runs(mask[r])
            if not runs: data.append(None); continue
            data.append(runs)
        out[name] = data
    return out, mpp, zs

NS.update(profiles=profiles)
