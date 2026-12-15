"""Step 3: hair_female_01 - short dark chin-length bob that sits close to the skull (fits under helmet_retro_01).
Columns of points run from the crown down each azimuth: along the skull (ray-cast + offset), then hang
vertically outside the head/neck to the bob length, with the tips curled under. Outer + inner layer, joined at the tip."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

C = np.array([0.0, 0.005, 1.625])          # skull centre
OUT = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/textures/"

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def head_bvh(ob, zmin=1.38):
    me = ob.data; part = np.empty(len(me.vertices), np.int32); me.attributes["part"].data.foreach_get("value", part)
    vs = [v.co.copy() for v in me.vertices]
    polys = [list(p.vertices) for p in me.polygons
             if all(part[i] in (0, 1, 2) for i in p.vertices) and min(vs[i].z for i in p.vertices) > zmin]
    return BVHTree.FromPolygons(vs, polys)

def ray_r(bvh, o, d, far=0.25):
    """distance from o along d to the LAST surface hit (outermost) - robust against ears/inner geometry."""
    o = Vector(o); d = Vector(d).normalized(); best = None
    loc, n, i, dist = bvh.ray_cast(o + d * far, -d, far)
    if loc is not None: best = far - dist
    return best

# bob outline (azimuth from the front, degrees) -> lowest z of the hair; front columns end at the fringe
ZL = [(0, 1.648), (25, 1.646), (42, 1.632), (55, 1.585), (66, 1.520), (80, 1.500), (110, 1.502), (150, 1.508), (180, 1.512)]
TH = 0.010            # thickness on the crown

def column(bvh, az, nrow, zl):
    """returns list of (outer point, outward normal-ish) from crown to tip for one azimuth (radians, 0 = front)."""
    dirh = np.array([math.sin(az), -math.cos(az), 0.0])
    pts = []
    # 1) along the skull: elevations 88 -> -40 deg until z reaches zl or we pass the ear ring
    els = np.radians(np.linspace(88, -45, 70))
    skull = []
    for e in els:
        d = dirh * math.cos(e) + np.array([0, 0, math.sin(e)])
        r = ray_r(bvh, C, d)
        if r is None: continue
        th = TH * (0.75 + 0.25 * ss(0.0, 1.2, e)) + 0.0035 * ss(0.3, -0.2, e) * ss(60, 90, abs(math.degrees(az)))  # puff over ears
        p = C + d * (r + th)
        skull.append(p)
        if p[2] <= zl: break
    skull = np.array(skull)
    # stop the skull part where the surface starts turning in (below the ear / jaw) -> hang from there
    hang_from = len(skull) - 1
    for k in range(1, len(skull)):
        rh_prev = np.hypot(*(skull[k - 1, :2] - C[:2])); rh = np.hypot(*(skull[k, :2] - C[:2]))
        if skull[k, 2] < C[2] - 0.02 and rh < rh_prev - 1e-4: hang_from = k - 1; break
    path = list(skull[:hang_from + 1])
    p0 = skull[hang_from]
    if p0[2] > zl + 0.004:
        # 2) hang straight down outside head/neck, slight bell, tip curls under
        rh0 = np.hypot(*(p0[:2] - C[:2])); zs = np.linspace(p0[2], zl, 10)[1:]
        for z in zs:
            t = (p0[2] - z) / max(p0[2] - zl, 1e-6)
            rh = rh0 + 0.006 * math.sin(min(t, 1) * math.pi * 0.8)
            # keep clear of the face / neck
            o = np.array([C[0], C[1], z]); r = ray_r(bvh, o, dirh)
            if r is not None: rh = max(rh, r + 0.007)
            path.append(np.array([C[0], C[1], z]) + dirh * rh)
    path = np.array(path)
    # resample to nrow points by arc length
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1); s = np.concatenate([[0], np.cumsum(seg)]); s /= s[-1]
    t = np.linspace(0, 1, nrow) ** 0.9
    out = np.stack([np.interp(t, s, path[:, k]) for k in range(3)], 1)
    return out, float(np.sum(seg))

def build(ob, ncol=44, nrow=15, name="hair_female_01"):
    bvh = head_bvh(ob)
    azs = np.radians(np.linspace(-180, 180, ncol, endpoint=False) + 180 / ncol)
    cols = []; lens = []
    for a in azs:
        zl = float(np.interp(abs(math.degrees(a)), [p[0] for p in ZL], [p[1] for p in ZL]))
        c, L = column(bvh, a, nrow, zl); cols.append(c); lens.append(L)
    G = np.array(cols)                                   # (ncol, nrow, 3) outer
    # smooth across columns (tips) to avoid zig-zags
    for _ in range(2):
        G[:, 1:] = 0.5 * G[:, 1:] + 0.25 * (np.roll(G, 1, 0)[:, 1:] + np.roll(G, -1, 0)[:, 1:])
    # crown: collapse row 0 to a common point
    top = G[:, 0].mean(0); G[:, 0] = top
    # inner layer: pulled toward the skull centre by the local thickness; tip curls under
    Ci = np.array([C[0], C[1], 0])
    inner = G.copy()
    for k in range(nrow):
        w = k / (nrow - 1)
        th = TH * 0.75 + 0.002
        d = G[:, k] - C; d /= np.linalg.norm(d, axis=1, keepdims=True)
        inner[:, k] = G[:, k] - d * th
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new("UVMap")
    O = [[bm.verts.new(G[i, k]) for k in range(nrow)] for i in range(ncol)]
    I = [[bm.verts.new(inner[i, k]) for k in range(nrow)] for i in range(ncol)]
    def quad(vs, uvs):
        try:
            f = bm.faces.new(vs)
        except ValueError: return None
        for l, uv in zip(f.loops, uvs): l[uvl].uv = uv
        return f
    U = lambda i: i / ncol
    for i in range(ncol):
        j = (i + 1) % ncol
        uj = U(i + 1)
        for k in range(nrow - 1):
            v0, v1 = k / (nrow - 1) * 0.5, (k + 1) / (nrow - 1) * 0.5
            if k == 0:
                quad([O[i][0], O[i][1], O[j][1]], [(U(i), 0), (U(i), v1), (uj, v1)])
                quad([I[j][1], I[i][1], I[i][0]], [(uj, 1 - v1), (U(i), 1 - v1), (U(i), 1)])
                continue
            quad([O[i][k], O[i][k + 1], O[j][k + 1], O[j][k]], [(U(i), v0), (U(i), v1), (uj, v1), (uj, v0)])
            quad([I[j][k], I[j][k + 1], I[i][k + 1], I[i][k]], [(uj, 1 - v0), (uj, 1 - v1), (U(i), 1 - v1), (U(i), 1 - v0)])
        # rim (rolled tip)
        k = nrow - 1
        quad([O[i][k], I[i][k], I[j][k], O[j][k]], [(U(i), 0.5), (U(i), 0.52), (uj, 0.52), (uj, 0.5)])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    obh = bpy.data.objects.get(name)
    if not obh:
        obh = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(obh)
    obh.data = me
    return obh, max(lens)

def hair_texture(res=512):
    """strand texture: base colour (dark brown, strand streaks), roughness in G of ORM, normal from streaks."""
    rng = np.random.default_rng(5)
    u = np.linspace(0, 1, res, endpoint=False)
    streak = np.zeros(res)
    for f in (24, 57, 113, 211):
        streak += np.sin(u * f * 2 * math.pi + rng.uniform(0, 6.28)) / math.sqrt(f)
    streak = (streak - streak.min()) / (streak.max() - streak.min())
    S = np.tile(streak, (res, 1))                                  # constant along v (strand direction)
    v = np.linspace(0, 1, res)[:, None]
    tipfade = ss(0.38, 0.5, v) * ss(0.62, 0.5, v)                  # darker into the inner layer / tips
    lum = 0.55 + 0.45 * S
    base = np.array([0.030, 0.018, 0.012]) * lum[..., None] * (1 - 0.35 * tipfade[..., None]) * 1.25
    rough = 0.42 + 0.12 * (1 - S)
    gx = np.gradient(S, axis=1) * 6
    n = np.stack([-gx, np.zeros_like(gx), np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    ims = {}
    for nm, arr, nc in (("hair_basecolor", base, False), ("hair_orm", np.stack([np.ones_like(rough), rough, np.zeros_like(rough)], -1), True),
                        ("hair_normal", n * 0.5 + 0.5, True)):
        im = bpy.data.images.get(nm) or bpy.data.images.new(nm, res, res)
        if nc: im.colorspace_settings.name = "Non-Color"
        a = np.concatenate([arr, np.ones((res, res, 1))], -1).astype(np.float32)
        im.pixels.foreach_set(a.ravel()); im.update(); im.filepath_raw = OUT + nm + ".png"; im.file_format = 'PNG'; im.save()
        ims[nm] = im
    return ims

def material(ims):
    m = bpy.data.materials.get("rider_hair") or bpy.data.materials.new("rider_hair")
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tb = nt.nodes.new("ShaderNodeTexImage"); tb.image = ims["hair_basecolor"]
    to = nt.nodes.new("ShaderNodeTexImage"); to.image = ims["hair_orm"]
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = ims["hair_normal"]
    sp = nt.nodes.new("ShaderNodeSeparateColor"); nm = nt.nodes.new("ShaderNodeNormalMap")
    L = nt.links.new
    L(tb.outputs[0], b.inputs["Base Color"]); L(to.outputs[0], sp.inputs[0]); L(sp.outputs[1], b.inputs["Roughness"])
    L(tn.outputs[0], nm.inputs["Color"]); L(nm.outputs[0], b.inputs["Normal"]); L(b.outputs[0], out.inputs[0])
    b.inputs["Specular IOR Level"].default_value = 0.6
    return m

NS = dict(build=build, hair_texture=hair_texture, material=material, head_bvh=head_bvh)
