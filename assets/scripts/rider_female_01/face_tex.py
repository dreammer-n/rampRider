"""Step 2 face refinement on a copy of the base colour texture: coral-red fuller lips, grey-brown eyes,
warmer skin + cheek blush. UV regions come from the 3D face landmarks (mirrored face UV island)."""
import bpy, colorsys
import numpy as np

OUT = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/textures/"

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def rgb_to_hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(-1); mn = a.min(-1); d = mx - mn + 1e-9
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    s = np.where(mx > 1e-6, (mx - mn) / (mx + 1e-9), 0); return np.stack([h, s, mx], -1)

def hsv_to_rgb(h, s, v):
    i = np.floor(h * 6) % 6; f = h * 6 - np.floor(h * 6)
    p = v * (1 - s); q = v * (1 - f * s); t = v * (1 - (1 - f) * s)
    out = np.zeros(h.shape + (3,))
    for k, (R, G, B) in enumerate(((v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q))):
        m = i == k; out[m] = np.stack([R[m], G[m], B[m]], -1)
    return out

def blur(a, r):
    k = np.exp(-np.linspace(-2, 2, 2 * r + 1) ** 2); k /= k.sum()
    a = np.apply_along_axis(lambda x: np.convolve(x, k, 'same'), 0, a)
    return np.apply_along_axis(lambda x: np.convolve(x, k, 'same'), 1, a)

def uv_of(me, co, part, cond):
    uv = np.empty(len(me.loops) * 2); me.uv_layers["UVMap"].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    U = []
    for p in me.polygons:
        c = co[list(p.vertices)].mean(0)
        if cond(c) and all(part[i] == 1 for i in p.vertices): U += [uv[l] for l in p.loop_indices]
    return np.array(U)

def point_uv(me, co, part, target):
    """UV of the closest head vertex to a 3D point (x>=0 half of the mirrored island)."""
    uv = np.empty(len(me.loops) * 2); me.uv_layers["UVMap"].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    vi = np.empty(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", vi)
    d = np.linalg.norm(co[vi] - np.array(target), axis=1); d[part[vi] != 1] = 9
    return uv[np.argmin(d)]

def run(ob, src="Image_0"):
    me = ob.data
    co = np.array(me.attributes["co0"].data[0].vector[:]) if False else None
    co = np.array([v.co[:] for v in me.vertices]); part = np.empty(len(me.vertices), np.int32)
    me.attributes["part"].data.foreach_get("value", part)
    im = bpy.data.images[src]; W, H = im.size
    px = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(H, W, 4).astype(np.float64)
    rgb = px[..., :3].copy(); hsv = rgb_to_hsv(rgb); hsv0 = hsv.copy()
    Y, X = np.mgrid[0:H, 0:W]; U = (X + 0.5) / W; V = (Y + 0.5) / H
    def boxmask(Ub, pad):
        lo = Ub.min(0) - pad; hi = Ub.max(0) + pad
        return ss(lo[0], lo[0] + pad, U) * ss(hi[0], hi[0] - pad, U) * ss(lo[1], lo[1] + pad, V) * ss(hi[1], hi[1] - pad, V)
    # ---- skin: warmer + slightly more saturated (skin-like texels everywhere)
    skin = ss(0.06, 0.16, hsv[..., 1]) * ss(0.45, 0.38, hsv[..., 1]) * ss(0.45, 0.60, hsv[..., 2]) * \
           ((hsv[..., 0] < 0.11) | (hsv[..., 0] > 0.95))
    warm = np.array([1.03, 0.975, 0.935])
    rgb = rgb * (1 - skin[..., None]) + np.clip(rgb * warm, 0, 1) * skin[..., None]
    # ---- lips: saturation mask in the mouth box, dilated (fuller), recoloured coral red
    Ub = uv_of(me, co, part, lambda c: abs(c[0]) < 0.03 and 1.492 < c[2] < 1.520 and c[1] < -0.07)
    box = boxmask(Ub, 0.004)
    hsv = rgb_to_hsv(rgb)
    smed = np.median(hsv0[..., 1][box > 0.9])
    lip = ss(smed + 0.045, smed + 0.10, hsv0[..., 1]) * box * ((hsv0[..., 0] < 0.08) | (hsv0[..., 0] > 0.93))
    lip = np.clip(blur(lip, 3) * 1.35, 0, 1) * box
    L = hsv[..., 2]
    lipc = hsv_to_rgb(np.full(L.shape, 0.008), np.full(L.shape, 0.56), np.clip(L * 1.10, 0, 0.95))
    rgb = rgb * (1 - lip[..., None]) + lipc * lip[..., None]
    # ---- irises: blue -> grey-brown hazel, keep luminance pattern
    Ue = uv_of(me, co, part, lambda c: 0.012 < abs(c[0]) < 0.055 and 1.550 < c[2] < 1.580 and c[1] < -0.05)
    ebox = boxmask(Ue, 0.003); hsv = rgb_to_hsv(rgb)
    iris = ss(0.48, 0.53, hsv[..., 0]) * ss(0.70, 0.65, hsv[..., 0]) * ss(0.15, 0.30, hsv[..., 1]) * ebox
    irc = hsv_to_rgb(np.full(L.shape, 0.075), np.full(L.shape, 0.42), np.clip(hsv[..., 2] * 0.62, 0, 1))
    rgb = rgb * (1 - iris[..., None]) + irc * iris[..., None]
    # ---- cheek blush (gaussian in UV around the cheek landmark)
    cu = point_uv(me, co, part, (0.042, -0.075, 1.525))
    r = 0.012
    g = np.exp(-(((U - cu[0]) / r) ** 2 + ((V - cu[1]) / (r * 0.8)) ** 2)) * 0.30
    rgb = rgb * (1 - g[..., None]) + np.array([0.90, 0.52, 0.50]) * g[..., None]
    out = bpy.data.images.get("rider_female_basecolor") or bpy.data.images.new("rider_female_basecolor", W, H, alpha=True)
    if tuple(out.size) != (W, H): out.scale(W, H)
    res = np.concatenate([rgb, px[..., 3:4]], -1).astype(np.float32)
    out.pixels.foreach_set(res.ravel()); out.update()
    out.filepath_raw = OUT + "rider_female_basecolor_v1.png"; out.file_format = 'PNG'; out.save()
    return out, float(lip.sum()), float(iris.sum())

NS = dict(run=run)
