"""Stylised female face paint (numpy -> 1024 RGBA image), front-projected in rest space.
Feature positions match face.py FEMALE (eyes x=+-0.032 z=1.616, mouth line z=1.5585, brows ~1.640)."""
import bpy, math
import numpy as np

X0, X1, Z0, Z1 = -0.08, 0.08, 1.50, 1.66
RES = 1024

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def paint(F=None):
    F = F or {}
    xs = np.linspace(X0, X1, RES); zs = np.linspace(Z0, Z1, RES)
    X, Z = np.meshgrid(xs, zs)                      # row = z (bottom->top), col = x
    px = (X1 - X0) / RES
    rgb = np.zeros((RES, RES, 3)); a = np.zeros((RES, RES))
    def over(col, alpha):
        nonlocal rgb, a
        alpha = np.clip(alpha, 0, 1)[..., None]
        rgb = rgb * (1 - alpha) + np.array(col) * alpha
        a = a + (1 - a) * alpha[..., 0]
    def over_img(colimg, alpha):
        nonlocal rgb, a
        alpha = np.clip(alpha, 0, 1)[..., None]
        rgb = rgb * (1 - alpha) + colimg * alpha
        a = a + (1 - a) * alpha[..., 0]
    aa = 1.2 * px
    # ---- blush + soft eyeshadow + under-brow highlight (low alpha)
    for sx in (1, -1):
        g = np.exp(-(((X - sx * 0.047) / 0.014) ** 2 + ((Z - 1.590) / 0.010) ** 2))
        over((0.78, 0.30, 0.30), 0.22 * g)
    for sx in (1, -1):
        dx = (X - sx * 0.032) * sx; dz = Z - 1.616
        g = np.exp(-((dx + 0.001) / 0.0145) ** 2 - ((dz - 0.0062) / 0.0042) ** 2)
        over((0.36, 0.20, 0.22), 0.38 * g)
    # ---- eyes
    for sx in (1, -1):
        dx = (X - sx * 0.032) * sx / 1.12; dz = (Z - 1.616) / 1.12    # dx>0 = outer corner (eye drawn 12% larger)
        tilt = 0.0012 * np.clip(dx / 0.0125, -1, 1)
        w = np.clip(1 - (dx / 0.0128) ** 2, 0, 1)
        up = 0.0057 * w ** 0.75 + tilt; lo = -0.0040 * np.clip(1 - (dx / 0.0122) ** 2, 0, 1) ** 0.9 + tilt * 0.6
        inside = ss(-aa, aa, up - dz) * ss(-aa, aa, dz - lo) * (np.abs(dx) < 0.0128)
        over((0.80, 0.78, 0.75), inside * (1 - 0.35 * ss(0.002, 0.0, up - dz)))      # sclera, lid shadow
        r = np.hypot(dx - 0.0002, dz - 0.0006)
        iris_c = np.stack([0.06 + 0.10 * ss(0.0055, 0.002, r), 0.030 + 0.055 * ss(0.0055, 0.002, r),
                           0.015 + 0.025 * ss(0.0055, 0.002, r)], -1)
        iris = ss(0.0054 + aa, 0.0054 - aa, r) * inside
        over_img(iris_c, iris)
        over((0.008, 0.006, 0.006), ss(0.0024 + aa, 0.0024 - aa, r) * inside)                       # pupil
        over((0.02, 0.012, 0.01), ss(0.0004, 0.0, np.abs(r - 0.0053)) * 0.0 + ss(0.0062, 0.0052, r) * ss(0.0049, 0.0055, r) * inside * 0.7)
        hl = np.hypot(dx + sx * 0 - (-0.0016), dz - 0.0024)
        over((1, 1, 1), ss(0.0010, 0.0006, hl) * inside)                                             # catchlight
        # upper lash line (thicker to the outer corner) + wing
        th = 0.0007 + 0.0009 * np.clip((dx + 0.004) / 0.016, 0, 1)
        lash = ss(th + aa, th - aa, np.abs(dz - up - th * 0.6)) * (np.abs(dx) < 0.0130)
        wx = np.clip((dx - 0.0115) / 0.0045, 0, 1)
        wing_z = up + 0.0030 * wx + 0.0004
        wing = ss(0.0009 * (1 - wx) + aa, 0.0009 * (1 - wx) - aa + 1e-9, np.abs(dz - wing_z)) * (dx > 0.0105) * (dx < 0.0160)
        over((0.015, 0.010, 0.010), np.maximum(lash, wing))
        low = ss(0.00045 + aa, 0.00045 - aa, np.abs(dz - lo + 0.0002)) * (np.abs(dx) < 0.0115) * ss(-0.010, -0.002, dx)
        over((0.08, 0.05, 0.05), 0.55 * low)
        crease = ss(0.0006 + aa * 2, 0.0, np.abs(dz - (up + 0.0036 - 0.0006 * (dx / 0.0125) ** 2))) * (np.abs(dx) < 0.0120)
        over((0.30, 0.17, 0.15), 0.35 * crease)
        # brows (unscaled coordinates)
        dx = (X - sx * 0.032) * sx; dz = Z - 1.616
        t = np.clip((dx + 0.0190) / 0.0400, 0, 1)                     # 0 inner .. 1 outer
        bz = 1.6395 - 1.616 + 0.0042 * np.sin(np.pi * np.clip(t * 1.15, 0, 1)) ** 0.8 - 0.0022 * t
        bt = 0.0024 * (1 - t) + 0.0009
        brow = ss(bt + aa, bt - aa, np.abs(dz - bz)) * ((dx > -0.0190) & (dx < 0.0210)) * ss(-0.0195, -0.0170, dx)
        over((0.045, 0.028, 0.020), 0.92 * brow)
    # ---- lips
    m = 1.5585 + 0.0007 * (X / 0.019) ** 2
    hw = 0.0190
    wu = np.clip(1 - (X / hw) ** 2, 0, 1)
    zu = 1.5585 + 0.0060 * wu ** 0.65 - 0.0011 * np.exp(-(X / 0.0028) ** 2) + 0.0004 * np.exp(-((np.abs(X) - 0.0052) / 0.003) ** 2)
    zl = 1.5585 - 0.0064 * np.clip(1 - (X / 0.0172) ** 2, 0, 1) ** 0.6
    lipw = ss(hw, hw - 0.0015, np.abs(X))
    upper = ss(-aa, aa, zu - Z) * ss(-aa, aa, Z - m) * lipw
    lower = ss(-aa, aa, Z - zl) * ss(-aa, aa, m - Z) * ss(0.0172, 0.0158, np.abs(X))
    lipc = np.stack([0.42 + 0.10 * ss(0.0, 0.004, (m - Z)) * lower, 0.025 + 0.02 * lower, 0.04 + 0.02 * lower], -1)
    over_img(lipc, upper + lower)
    over((0.10, 0.008, 0.015), ss(0.00055 + aa, 0.0, np.abs(Z - m)) * (np.abs(X) < hw))
    shine = np.exp(-((X / 0.006) ** 2 + ((Z - (1.5585 - 0.0034)) / 0.0011) ** 2))
    over((0.85, 0.55, 0.55), 0.35 * shine)
    # ---- nostril shadow (faint)
    for sx in (1, -1):
        g = np.exp(-(((X - sx * 0.0062) / 0.0026) ** 2 + ((Z - 1.5778) / 0.0011) ** 2))
        over((0.25, 0.10, 0.08), 0.45 * g)
    img = bpy.data.images.get("face_paint_female") or bpy.data.images.new("face_paint_female", RES, RES, alpha=True)
    if img.size[0] != RES: img.scale(RES, RES)
    px4 = np.concatenate([rgb, a[..., None]], -1).astype(np.float32)
    img.pixels.foreach_set(px4.ravel())
    img.colorspace_settings.name = "Non-Color" if False else img.colorspace_settings.name
    img.update(); img.filepath_raw = "C:/Users/simon/Desktop/rampRider/assets/riders/textures/face_paint_female.png"; img.file_format = "PNG"; img.save()
    return img

def setup(body, skin=(0.66, 0.43, 0.33)):
    me = body.data
    uv = me.uv_layers.get("face_proj") or me.uv_layers.new(name="face_proj")
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    li = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get("vertex_index", li)
    P = co[li]
    U = np.stack([(P[:, 0] - X0) / (X1 - X0), (P[:, 2] - Z0) / (Z1 - Z0)], -1)
    uv.data.foreach_set("uv", U.ravel())
    fr = me.attributes.get("front") or me.attributes.new("front", 'FLOAT', 'POINT')
    f = ss(0.035, 0.060, -co[:, 1]) * ss(1.50, 1.515, co[:, 2]) * ss(1.665, 1.650, co[:, 2])
    fr.data.foreach_set("value", f.astype(np.float32))
    img = paint()
    m = bpy.data.materials.get("skin_female") or bpy.data.materials.new("skin_female")
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
    uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "face_proj"
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img; tx.extension = 'CLIP'
    at = nt.nodes.new("ShaderNodeAttribute"); at.attribute_name = "front"
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = 'MULTIPLY'
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (*skin, 1)
    nt.links.new(uvn.outputs[0], tx.inputs[0]); nt.links.new(tx.outputs["Alpha"], mul.inputs[0]); nt.links.new(at.outputs["Fac"], mul.inputs[1])
    nt.links.new(mul.outputs[0], mx.inputs[0]); nt.links.new(tx.outputs["Color"], mx.inputs[7])
    nt.links.new(mx.outputs[2], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.48
    try:
        bs.inputs["Subsurface Weight"].default_value = 0.12; bs.inputs["Subsurface Radius"].default_value = (0.9, 0.35, 0.2)
        bs.inputs["Subsurface Scale"].default_value = 0.004
    except Exception: pass
    nt.links.new(bs.outputs[0], out.inputs[0])
    me.materials.clear(); me.materials.append(m)
    return m

NS = dict(paint=paint, setup=setup)
