"""Step 3 light styling of the generated hair (parts 2 = cap, 3 = ponytail + tie) on body_female (posed positions).
- ponytail moved to a LOW ponytail at the nape, just below the helmet's back edge, hanging down the back
- hair inside the helmet coverage compressed to <= HMAX above the skull (fits helmet_retro_01's inner surface)
Helmet inner surface = skull + HELMET_IN (shared with the helmet build in step 4)."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

C = np.array([0.0, 0.005, 1.625])
HMAX = 0.0065            # max hair height over the skull under the helmet
HELMET_IN = 0.010        # helmet liner surface above the skull
# helmet bottom edge (azimuth from the front, degrees -> z)
ZEDGE = [(0, 1.628), (35, 1.622), (60, 1.600), (78, 1.555), (100, 1.540), (130, 1.548), (155, 1.556), (180, 1.560)]

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def zedge(P):
    az = np.degrees(np.arctan2(np.abs(P[:, 0] - C[0]), -(P[:, 1] - C[1])))
    return np.interp(az, [a for a, _ in ZEDGE], [z for _, z in ZEDGE])

def arrays(ob):
    me = ob.data; n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    part = np.empty(n, np.int32); me.attributes["part"].data.foreach_get("value", part)
    return co, part

def skull_bvh(co, me, part):
    vs = [Vector(v) for v in co]
    polys = [list(p.vertices) for p in me.polygons
             if all(part[i] in (0, 1) for i in p.vertices) and min(co[i][2] for i in p.vertices) > 1.40]
    return BVHTree.FromPolygons(vs, polys)

def skull_r(bvh, P):
    """outermost head/neck surface radius from C along each point's direction."""
    out = np.full(len(P), np.nan); c = Vector(C)
    for i, p in enumerate(P):
        d = Vector(p - C)
        if d.length < 1e-6: continue
        d.normalize(); loc, n, fi, dist = bvh.ray_cast(c + d * 0.3, -d, 0.3)
        if loc is not None: out[i] = 0.3 - dist
    return out

def boundary_ring(me, part, which=3):
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    idx = sorted({v.index for e in bm.edges if e.is_boundary for v in e.verts if part[v.index] == which})
    bm.free(); return np.array(idx)

def frame(a, n):
    a = a / np.linalg.norm(a); n = n - a * (n @ a); n /= np.linalg.norm(n)
    return np.stack([a, n, np.cross(a, n)], 1)

def style(ob, tie_z=1.532, tail_dir=(0.0, 0.32, -1.0), out_dir=(0.0, 1.0, -0.25), scale=0.88, verbose=True):
    me = ob.data; co, part = arrays(ob)
    bvh = skull_bvh(co, me, part)
    pony = part == 3; cap = part == 2
    ring = boundary_ring(me, part, 3)
    T0 = co[ring].mean(0)
    tip = co[pony][np.argmax(np.linalg.norm(co[pony] - T0, axis=1))]
    a0 = tip - T0
    # outward normal of the ring (from skull centre through the ring)
    n0 = T0 - C
    # target: on the nape surface at tie_z
    o = Vector((0, 0.0, tie_z)); d = Vector((0, 1, 0))
    loc, _, _, dist = bvh.ray_cast(o + d * 0.3, -d, 0.3)
    nape_y = loc.y if loc else 0.07
    R = frame(np.array(tail_dir, float), np.array(out_dir, float)) @ frame(a0, n0).T
    Pp = co[pony] - T0
    # ring sits on the nape: place ring centre slightly outside the surface
    T1 = np.array([0.0, nape_y + 0.006, tie_z])
    new = (Pp * scale) @ R.T + T1
    co[pony] = new
    # gravity: the far part of the tail hangs a bit more and keeps clear of the back
    t = np.linalg.norm(co[pony] - T1, axis=1); L = t.max()
    w = ss(0.25 * L, L, t)
    back_y = co[pony][:, 1]
    co[pony, 1] = back_y - 0.020 * w                          # tuck in toward the back
    co[pony, 2] = co[pony, 2] - 0.006 * w
    # ---- cap: compress under the helmet
    rs = skull_r(bvh, co[cap]); d = co[cap] - C; r = np.linalg.norm(d, axis=1); dn = d / r[:, None]
    rs[np.abs(r - rs) > 0.03] = np.nan                         # ray hit the shoulders etc. - leave alone
    h = r - rs
    under = co[cap][:, 2] > zedge(co[cap]) - 0.012
    h2 = np.where(np.isnan(h), h, np.where(h > 0, HMAX * np.tanh(np.clip(h, 0, None) / HMAX), np.maximum(h, 0.0025)))
    h2 = np.where(under, np.clip(h2, 0.0025, HMAX), h)
    newc = np.where(np.isnan(h2)[:, None], co[cap], C + dn * (rs + np.nan_to_num(h2))[:, None])
    co[cap] = newc
    # ---- ponytail parts under the helmet (tie top) also compressed
    pm = np.where(pony)[0]; P3 = co[pm]
    rs3 = skull_r(bvh, P3); d3 = P3 - C; r3 = np.linalg.norm(d3, axis=1); rs3[np.abs(r3 - rs3) > 0.05] = np.nan
    und3 = (P3[:, 2] > zedge(P3) - 0.004) & ~np.isnan(rs3) & (r3 - rs3 > HMAX)
    co[pm[und3]] = C + d3[und3] / r3[und3, None] * (rs3[und3] + HMAX)[:, None]
    me.vertices.foreach_set("co", co.astype(np.float32).ravel()); me.update()
    if verbose:
        return dict(T0=T0.round(3), T1=T1.round(3), nape_y=round(nape_y, 3), tail_len=round(float(L), 3),
                    cap_h=np.nanpercentile(h2[under], [0, 50, 100]).round(4), pony_compressed=int(und3.sum()))

def fit_check(ob):
    """hair vertices that would poke through the helmet liner (inside coverage, above skull + HELMET_IN)."""
    me = ob.data; co, part = arrays(ob); bvh = skull_bvh(co, me, part)
    hm = np.isin(part, (2, 3)); P = co[hm]
    cov = P[:, 2] > zedge(P)
    rs = skull_r(bvh, P); r = np.linalg.norm(P - C, axis=1)
    bad = cov & (r - rs > HELMET_IN)
    return int(bad.sum()), float(np.nanmax(np.where(cov, r - rs, np.nan)))

def helmet_proxy(ob, name="_helmet_fit", naz=64, nel=24):
    """fit-test shell (inner = skull + HELMET_IN, 2 cm thick) cut at the helmet edge; cream, for renders only."""
    me = ob.data; co, part = arrays(ob); bvh = skull_bvh(co, me, part)
    rows = []
    for a in np.radians(np.linspace(-180, 180, naz, endpoint=False)):
        dh = np.array([math.sin(a), -math.cos(a), 0])
        ze = float(np.interp(abs(math.degrees(a)), [x for x, _ in ZEDGE], [z for _, z in ZEDGE]))
        col = []
        for e in np.radians(np.linspace(89, -60, 120)):
            d = dh * math.cos(e) + np.array([0, 0, math.sin(e)])
            r = skull_r(bvh, (C + d * 0.1)[None])[0]
            if np.isnan(r): continue
            p = C + d * (r + HELMET_IN)
            if p[2] < ze: break
            col.append(p)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(col, axis=0), axis=1))]); s /= s[-1]
        col = np.array(col); tt = np.linspace(0, 1, nel)
        rows.append(np.stack([np.interp(tt, s, col[:, k]) for k in range(3)], 1))
    G = np.array(rows); G[:, 0] = G[:, 0].mean(0)
    bm = bmesh.new(); Vv = [[bm.verts.new(G[i, k]) for k in range(nel)] for i in range(naz)]
    for i in range(naz):
        j = (i + 1) % naz
        for k in range(nel - 1):
            try: bm.faces.new([Vv[i][k], Vv[j][k], Vv[j][k + 1], Vv[i][k + 1]] if k else [Vv[i][0], Vv[j][1], Vv[i][1]])
            except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    m = bpy.data.meshes.get(name) or bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    for p in m.polygons: p.use_smooth = True
    o = bpy.data.objects.get(name) or bpy.data.objects.new(name, m); o.data = m
    if o.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(o)
    sol = o.modifiers.get("thick") or o.modifiers.new("thick", 'SOLIDIFY'); sol.thickness = 0.020; sol.offset = 1.0
    sol.use_even_offset = True; sol.use_rim = True
    mat = bpy.data.materials.get("_fit_cream") or bpy.data.materials.new("_fit_cream"); mat.use_nodes = True
    b = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.80, 0.74, 0.58, 1); b.inputs["Roughness"].default_value = 0.35
    m.materials.clear(); m.materials.append(mat)
    return o

NS = dict(style=style, fit_check=fit_check, helmet_proxy=helmet_proxy, zedge=zedge)
