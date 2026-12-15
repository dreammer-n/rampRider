"""Step 3: paint the leather suit onto body_female's existing UV atlas (2048).
Rasterises UV triangles into a texel -> 3D map (posed positions), evaluates seams / wrinkles / leather
mottling as 3D functions (symmetric in |x| because the UVs are mirrored), then writes
  rider_female_basecolor (suit over the step-2 skin texture), rider_female_orm (AO, rough, metal=0),
  rider_female_normal (suit: bump-derived tangent normal; skin: original normal map)."""
import bpy, math
import numpy as np

OUT = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/textures/"
NAVY = np.array([0.028, 0.054, 0.190])          # linear (sRGB ~ 47, 65, 120)
NECK_Z = 1.455                                    # suit ends under the collar

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def interp(z, pts):
    pts = np.array(pts); o = np.argsort(pts[:, 0]); return np.interp(z, pts[o, 0], pts[o, 1])

def noise3(P, freq, n=6, seed=1):
    rng = np.random.default_rng(seed); out = np.zeros(len(P))
    for _ in range(n):
        k = rng.normal(size=3); k = k / np.linalg.norm(k) * freq * rng.uniform(0.7, 1.4)
        out += np.sin(P @ k + rng.uniform(0, 6.283))
    return out / math.sqrt(n / 2)

# ------------------------------------------------------------------ texel map
def texel_map(ob, W=2048, uvname="UVMap"):
    me = ob.data; me.calc_loop_triangles()
    nv = len(me.vertices)
    co = np.empty(nv * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    vn = np.empty(nv * 3); me.vertices.foreach_get("normal", vn); vn = vn.reshape(-1, 3)
    part = np.empty(nv, np.int32); me.attributes["part"].data.foreach_get("value", part)
    uv = np.empty(len(me.loops) * 2); me.uv_layers[uvname].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    nt = len(me.loop_triangles)
    lt = np.empty(nt * 3, np.int64); me.loop_triangles.foreach_get("loops", lt); lt = lt.reshape(-1, 3)
    vt = np.empty(nt * 3, np.int64); me.loop_triangles.foreach_get("vertices", vt); vt = vt.reshape(-1, 3)
    P = np.zeros((W, W, 3), np.float32); N = np.zeros((W, W, 3), np.float32)
    PART = np.full((W, W), -1, np.int8); TU = np.zeros((W, W), np.float32); TV = np.zeros((W, W), np.float32)
    area3 = 0.0; areauv = 0.0
    for t in range(nt):
        u = uv[lt[t]] * W - 0.5; p = co[vt[t]]; n = vn[vt[t]]
        x0, y0 = np.floor(u.min(0)).astype(int); x1, y1 = np.ceil(u.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, W - 1), min(y1, W - 1)
        if x1 < x0 or y1 < y0: continue
        a, b, c = u
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12: continue
        gy, gx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        l0 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
        l1 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
        l2 = 1 - l0 - l1
        e = -0.6 / max(1.0, abs(den) ** 0.5)          # slightly conservative-plus to close cracks
        m = (l0 >= e) & (l1 >= e) & (l2 >= e)
        if not m.any(): continue
        L = np.stack([l0[m], l1[m], l2[m]], 1)
        yy, xx = gy[m], gx[m]
        P[yy, xx] = L @ p; N[yy, xx] = L @ n
        PART[yy, xx] = np.bincount(part[vt[t]]).argmax()
        # tangent frame lengths |dP/du|, |dP/dv| (metres per UV unit)
        du1, du2 = (u[1] - u[0]) / W, (u[2] - u[0]) / W; dp1, dp2 = p[1] - p[0], p[2] - p[0]
        dd = du1[0] * du2[1] - du2[0] * du1[1]
        if abs(dd) > 1e-14:
            dPdu = (dp1 * du2[1] - dp2 * du1[1]) / dd; dPdv = (dp2 * du1[0] - dp1 * du2[0]) / dd
            TU[yy, xx] = np.linalg.norm(dPdu); TV[yy, xx] = np.linalg.norm(dPdv)
        area3 += np.linalg.norm(np.cross(dp1, dp2)) / 2; areauv += abs(dd) / 2
    N /= np.linalg.norm(N, axis=-1, keepdims=True) + 1e-9
    return dict(P=P, N=N, PART=PART, TU=TU, TV=TV, W=W, texel_mm=1000 * math.sqrt(area3 / max(areauv, 1e-9)) / W)

# ------------------------------------------------------------------ body landmarks (posed)
def landmarks(ob):
    me = ob.data; nv = len(me.vertices)
    co = np.empty(nv * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    part = np.empty(nv, np.int32); me.attributes["part"].data.foreach_get("value", part)
    leg = co[np.isin(part, (0, 6, 7)) & (co[:, 0] > 0.012) & (co[:, 2] < 0.80)]
    zz = []; cx = []; cy = []
    for z in np.arange(0.02, 0.81, 0.02):
        s = leg[np.abs(leg[:, 2] - z) < 0.02]
        if len(s) < 4: continue
        zz.append(z); cx.append((s[:, 0].min() + s[:, 0].max()) / 2); cy.append((s[:, 1].min() + s[:, 1].max()) / 2)
    zz = np.array(zz); cx = np.array(cx); cy = np.array(cy); k = zz <= 0.76
    zs = np.linspace(0.0, 0.82, 42)
    cx = np.polyval(np.polyfit(zz[k], cx[k], 3), zs); cy = np.polyval(np.polyfit(zz[k], cy[k], 3), zs)
    arm = co[(part == 4) & (co[:, 0] > 0)]
    c = arm.mean(0); _, _, vt = np.linalg.svd(arm - c); ax = vt[0]
    if ax[2] > 0: ax = -ax
    t = (arm - c) @ ax
    sh = c + ax * t.min(); wr = c + ax * t.max()
    return dict(zs=zs, cx=np.array(cx), cy=np.array(cy), arm_c=c, arm_ax=ax, sh=sh, wr=wr)

# ------------------------------------------------------------------ suit fields
def seg_dist(px, pz, a, b):
    a = np.array(a); b = np.array(b); d = b - a
    t = np.clip(((px - a[0]) * d[0] + (pz - a[1]) * d[1]) / (d @ d), 0, 1)
    return np.hypot(px - (a[0] + t * d[0]), pz - (a[1] + t * d[1])), t

def suit_fields(P, N, part, LM):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]; ax = np.abs(x)
    ny = N[:, 1]
    front = ss(-0.05, -0.35, ny); back = ss(0.05, 0.35, ny)
    torso = part == 0; legs = np.isin(part, (0, 6, 7)) & (z < 0.80)
    seams = []          # (distance field in metres, weight)
    # centre front placket stitch lines either side of the zip
    pl = (z > 0.86) & (z < NECK_Z) & torso
    seams.append((np.abs(ax - 0.010), front * pl * 0.7))
    # centre back seam
    seams.append((ax, back * ((z > 0.84) & (z < NECK_Z)) * torso))
    # raglan (neck -> underarm), front and back
    rd, rt = seg_dist(ax, z, (0.056, 1.448), (0.142, 1.288))
    seams.append((rd, ss(0.10, 0.25, np.abs(ny)) * (part != 1) * (part != 5)))
    # front princess: from the raglan over the bust apex, in at the waist, down the leg front
    xs_f = interp(z, [(1.345, 0.111), (1.30, 0.110), (1.25, 0.104), (1.20, 0.093), (1.15, 0.076), (1.12, 0.066),
                      (1.05, 0.066), (0.98, 0.074), (0.90, 0.082), (0.83, 0.083)])
    leg_cx = np.interp(z, LM["zs"], LM["cx"])
    xs_f = np.where(z < 0.83, leg_cx - 0.010, xs_f)
    pw = ss(1.350, 1.335, z) * (z > 0.20)
    seams.append((np.abs(ax - xs_f), front * pw * np.isin(part, (0, 6))))
    # back princess: from the raglan down to the waist, over the glute, down the leg back
    xs_b = interp(z, [(1.37, 0.100), (1.30, 0.092), (1.22, 0.080), (1.14, 0.066), (1.06, 0.070), (0.98, 0.082),
                      (0.90, 0.086), (0.83, 0.084)])
    xs_b = np.where(z < 0.83, leg_cx + 0.004, xs_b)
    pwb = ss(1.375, 1.355, z) * (z > 0.20)
    seams.append((np.abs(ax - xs_b), back * pwb * np.isin(part, (0, 6))))
    # knee panel: horizontal seams above and below the knee on the leg front
    for kz in (0.590, 0.488):
        kw = ss(0.0, -0.25, ny) * legs * ss(0.80, 0.70, z)
        seams.append((np.abs(z - kz), kw))
    # leg side seams from the hip to the ankle (outer side)
    side = ss(0.55, 0.85, np.abs(N[:, 0])) * (np.sign(N[:, 0]) == np.sign(x)) * legs * (z < 0.86)
    leg_cy = np.interp(z, LM["zs"], LM["cy"])
    seams.append((np.abs(y - leg_cy), side * 0.8))
    # ---- seam height: groove + topstitch ridge on one side
    h = np.zeros(len(P)); groove = np.zeros(len(P)); stitch = np.zeros(len(P))
    for d, w in seams:
        g = np.exp(-(d / 0.0019) ** 2) * w
        s = np.exp(-((d - 0.0050) / 0.0011) ** 2) * w
        groove = np.maximum(groove, g); stitch = np.maximum(stitch, s * (1 - g))
    h += -0.0014 * groove + 0.00035 * stitch
    # panel puff: leather rises slightly away from each seam
    puff = np.zeros(len(P))
    for d, w in seams: puff = np.maximum(puff, np.exp(-(d / 0.007) ** 2) * w)
    h += -0.00045 * puff
    # ---- wrinkles
    wr = np.zeros(len(P))
    # elbows: folds around the inner elbow, perpendicular to the arm axis
    for sgn in (1, -1):
        c = LM["arm_c"] * [sgn, 1, 1]; axv = LM["arm_ax"] * [sgn, 1, 1]
        sh = LM["sh"] * [sgn, 1, 1]; wrp = LM["wr"] * [sgn, 1, 1]
        L = np.linalg.norm(wrp - sh); t = (P - sh) @ axv / L
        rel = P - sh - np.outer(t * L, axv); rn = rel / (np.linalg.norm(rel, axis=1, keepdims=True) + 1e-9)
        inner = ss(-0.2, 0.7, rn @ np.array([0, -1, 0.2]) / 1.02)                 # crease side faces forward
        armm = (part == 4) & (np.sign(x) == sgn)
        ph = t * L / 0.016 * 6.283 + 1.6 * noise3(P, 40, 4, 3) + 2.0 * (rn @ np.array([0, 0, 1]))
        wr += np.sin(ph) * np.exp(-((t - 0.52) / 0.10) ** 2) * (0.35 + 0.65 * inner) * armm
        # bunching above the glove cuff
        wr += 0.6 * np.sin(t * L / 0.013 * 6.283 + 2 * noise3(P, 50, 4, 5)) * np.exp(-((t - 0.86) / 0.05) ** 2) * armm
    # waist: horizontal folds at the sides / small of the back, broken up with noise
    wz = 0.7 * np.exp(-((z - 1.112) / 0.032) ** 2) * torso * (0.3 + 0.7 * ss(0.05, 0.11, ax)) * ss(-0.3, 0.9, noise3(P, 22, 4, 31))
    wr += np.sin((z - 1.112) / 0.019 * 6.283 + 2.6 * noise3(P, 35, 5, 7) + 9 * ax) * wz
    # knees: folds behind and either side of the knee, softer on the kneecap panel
    kz = np.exp(-((z - 0.535) / 0.040) ** 2) * legs
    kb = (0.2 + 0.8 * ss(-0.1, 0.5, ny)) * ss(-0.3, 0.9, noise3(P, 25, 4, 33))
    wr += np.sin((z - 0.535) / 0.013 * 6.283 + 2.0 * noise3(P, 45, 5, 9) + 6 * (y - leg_cy)) * kz * kb
    # hip crease at the front of the hip joint
    hc = np.exp(-((z - 0.865 - 0.25 * (ax - 0.08)) / 0.03) ** 2) * front * legs * ss(0.03, 0.08, ax)
    wr += 0.6 * np.sin((z - 0.865) / 0.012 * 6.283 + 2 * noise3(P, 40, 4, 11)) * hc
    h += 0.00050 * np.tanh(1.6 * wr)                         # sharpen crests a little
    # ---- leather mottling / grain (colour + roughness)
    mott = 0.6 * noise3(P, 90, 6, 21) + 0.4 * noise3(P, 260, 6, 22)
    fold = np.clip(-np.tanh(1.6 * wr), 0, 1)                 # valleys of the wrinkles
    grain = np.abs(noise3(P, 2300, 8, 41)) + 0.6 * np.abs(noise3(P, 3900, 6, 43))
    h += 0.000045 * np.clip(grain, 0, 2.0)                    # pebbled leather grain (fine creases at the zeros)
    mott = mott + 0.25 * (grain - 1.1)
    return h, groove, stitch, mott, fold

def bump_to_normal(H, TU, TV, valid, W, strength=1.0):
    """tangent-space normal from a height image (metres) using per-texel |dP/du|, |dP/dv|."""
    Hd = H.copy()
    # edge padding so island borders get sane gradients
    for _ in range(4):
        m = valid.copy()
        for sh in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            r = np.roll(Hd, sh, (0, 1)); rm = np.roll(m, sh, (0, 1))
            fill = ~valid & rm
            Hd[fill] = r[fill]; valid = valid | fill
    gy, gx = np.gradient(Hd)                                # per pixel (rows = v)
    su = gx * W / np.maximum(TU, 1e-6); sv = gy * W / np.maximum(TV, 1e-6)
    n = np.stack([-su * strength, -sv * strength, np.ones_like(su)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n

def img_px(name):
    im = bpy.data.images[name]; W, H = im.size
    a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(H, W, 4)

def write_img(name, arr, path, noncolor=False):
    H, W = arr.shape[:2]
    im = bpy.data.images.get(name) or bpy.data.images.new(name, W, H, alpha=True)
    if tuple(im.size) != (W, H): im.scale(W, H)
    if noncolor: im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(np.ascontiguousarray(arr, np.float32).ravel()); im.update()
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    return im

def dilate(arr, valid, n=8):
    a = arr.copy(); v = valid.copy()
    for _ in range(n):
        for sh in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            r = np.roll(a, sh, (0, 1)); rv = np.roll(v, sh, (0, 1)); f = ~v & rv
            a[f] = r[f]; v = v | f
    return a

def scalp_mask(ob, TM):
    """head texels that lie under the hair cap (ray from the skull centre outward hits hair within 4 cm)."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    me = ob.data; n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    part = np.empty(n, np.int32); me.attributes["part"].data.foreach_get("value", part)
    bvh = BVHTree.FromPolygons([Vector(v) for v in co], [list(p.vertices) for p in me.polygons
                                                          if all(part[i] in (2, 3) for i in p.vertices)])
    C = Vector((0, 0.005, 1.625))
    idx = np.where(TM["PART"] == 1); P = TM["P"][idx]
    hit = np.zeros(len(P), bool)
    for k, p in enumerate(P):
        if p[2] < 1.53: continue
        o = Vector(p); d = o - C
        if d.length < 1e-6: continue
        d.normalize(); loc, _, _, dist = bvh.ray_cast(o - d * 0.002, d, 0.04)
        hit[k] = loc is not None
    # plus everything above the hair cap's hairline (holes in the cap), ears excluded
    az = np.degrees(np.arctan2(np.abs(P[:, 0]), -(P[:, 1] - 0.005)))
    hl = np.interp(az, [0, 30, 45, 55, 62, 75, 90, 105, 120, 150, 180],
                   [1.672, 1.665, 1.655, 1.640, 1.620, 1.585, 1.580, 1.565, 1.565, 1.553, 1.550])
    ear = (np.abs(P[:, 0]) > 0.064) & (P[:, 2] > 1.555) & (P[:, 2] < 1.662) & (P[:, 1] > -0.015) & (P[:, 1] < 0.055)
    above = (P[:, 2] > hl + 0.008) & ~ear
    m = np.zeros(TM["PART"].shape, bool); m[idx] = hit | above
    return m

def run(ob, TM=None):
    TM = TM or texel_map(ob)
    W = TM["W"]; LM = landmarks(ob)
    PART = TM["PART"]; P = TM["P"]; N = TM["N"]
    # Blender image rows go bottom -> top = v; texel_map already indexes [v_pixel, u_pixel]
    valid = PART >= 0
    suit = valid & np.isin(PART, (0, 4, 6, 7)) & (P[..., 2] < NECK_Z)
    # soft edge at the neck line (hidden under the collar anyway)
    idx = np.where(valid)
    Pv = P[idx].astype(np.float64); Nv = N[idx].astype(np.float64); pv = PART[idx]
    h, groove, stitch, mott, fold = suit_fields(Pv, Nv, pv, LM)
    sm = suit[idx].astype(np.float64)
    # ---- base colour
    if "skin_v1" not in bpy.data.images:
        im = bpy.data.images.load(OUT + "rider_female_basecolor_v1.png", check_existing=False); im.name = "skin_v1"
    base = img_px("skin_v1")[..., :3].astype(np.float64)
    ao = img_px("Image_1")[..., 0].astype(np.float64)
    col = NAVY * (1 + 0.10 * mott)[:, None]
    col = col * (1 - 0.55 * groove)[:, None] * (1 - 0.30 * fold)[:, None]
    col = col + np.array([0.010, 0.014, 0.030]) * stitch[:, None]            # topstitch thread catches light
    zc = Pv[:, 2]
    col = col * (1 - 0.10 * np.exp(-((zc - 1.112) / 0.05) ** 2))[:, None]  # under-belt darkening
    B = base.copy(); bv = B[idx]; B[idx] = bv * (1 - sm[:, None]) + col * sm[:, None]
    # scalp under the hair -> dark hair colour so no gap in the hair can show skin
    sc = scalp_mask(ob, TM)
    hairc = np.median(base[TM["PART"] == 2], axis=0)
    B[sc] = hairc * 0.85
    B = dilate(B, valid, 6)
    # ---- ORM
    rough = 0.555 + 0.035 * mott + 0.08 * groove - 0.05 * stitch + 0.04 * fold
    orm0 = img_px("Image_1").astype(np.float64)
    O = np.zeros((W, W, 4)); O[..., 3] = 1
    O[..., 0] = ao; O[..., 1] = orm0[..., 1]; O[..., 2] = 0
    ov = O[idx]; ov[:, 1] = ov[:, 1] * (1 - sm) + np.clip(rough, 0.45, 0.62) * sm; O[idx] = ov
    O = dilate(O, valid, 6)
    # ---- normal
    Hm = np.zeros((W, W)); Hm[idx] = h * sm
    nsuit = bump_to_normal(Hm, TM["TU"], TM["TV"], valid.copy(), W)
    n0 = img_px("Image_2")[..., :3].astype(np.float64) * 2 - 1
    sfull = np.zeros((W, W)); sfull[idx] = sm
    sfull = dilate(sfull, valid, 6)
    n = n0 * (1 - sfull[..., None]) + nsuit * sfull[..., None]
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    Nimg = np.concatenate([n * 0.5 + 0.5, np.ones((W, W, 1))], -1)
    Bimg = np.concatenate([B, np.ones((W, W, 1))], -1)
    write_img("rider_female_basecolor", Bimg, OUT + "rider_female_basecolor.png")
    write_img("rider_female_orm", O, OUT + "rider_female_orm.png", True)
    write_img("rider_female_normal", Nimg, OUT + "rider_female_normal.png", True)
    return dict(texel_mm=TM["texel_mm"], suit_texels=int(sm.sum()))

NS = dict(texel_map=texel_map, landmarks=landmarks, run=run, suit_fields=suit_fields)
