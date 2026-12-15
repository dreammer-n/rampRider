"""Restyle hair_female_01 in place (no rebuild):
1. crown: remove the leftover patch/hole of the old high-ponytail base and fill it with a smooth, slightly
   flattened crown (relaxed + projected onto skull + h).
2. gather: cap verts near the tie are drawn toward it so the hair reads as gathered into the low ponytail.
3. strand flow: new UVs on the cap - meridians that start in front of the face and converge at the tie at the
   nape. They sample the ponytail's own strand texture region (along-strand = along meridian, across = triangle
   wave), so colour + strand look stay the original ones."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

C = np.array([0.0, 0.005, 1.625])
OLD_BASE = np.array([0.0, 0.088, 1.676])

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def skull_bvh(body):
    me = body.data; n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    part = np.empty(n, np.int32); me.attributes["part"].data.foreach_get("value", part)
    polys = [list(p.vertices) for p in me.polygons if all(part[i] in (0, 1) for i in p.vertices)
             and min(co[i][2] for i in p.vertices) > 1.40]
    return BVHTree.FromPolygons([Vector(v) for v in co], polys)

def rsk(bvh, p):
    d = Vector(p - C)
    if d.length < 1e-6: return None
    d.normalize(); loc, n, i, dist = bvh.ray_cast(Vector(C) + d * 0.3, -d, 0.3)
    return None if loc is None else 0.3 - dist

def crown(hair, body, radius=0.050, h_crown=0.0045):
    bvh = skull_bvh(body)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    pl = bm.verts.layers.int["part"]
    fl = bm.faces.layers.int.new("_old")                       # layers first, then element refs (bmesh gotcha)
    for f in bm.faces: f[fl] = 1
    kill = [f for f in bm.faces if all(v[pl] == 2 for v in f.verts)
            and np.linalg.norm(np.array(f.calc_center_median()[:]) - OLD_BASE) < radius]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # the crown boundary loop = open cap edges near the old base
    be = [e for e in bm.edges if e.is_boundary and all(v[pl] == 2 for v in e.verts)
          and np.linalg.norm(np.array(((e.verts[0].co + e.verts[1].co) / 2)[:]) - OLD_BASE) < radius + 0.03]
    bverts = {v for e in be for v in e.verts}
    bmesh.ops.triangle_fill(bm, edges=be, use_beauty=True, use_dissolve=False)
    inner = [e for e in bm.edges if len(e.link_faces) == 2 and all(f[fl] == 0 for f in e.link_faces)]
    bmesh.ops.subdivide_edges(bm, edges=inner, cuts=2, use_grid_fill=True)
    patch_faces = [f for f in bm.faces if f[fl] == 0]
    new_verts = [v for v in bm.verts if v.link_faces and all(f[fl] == 0 for f in v.link_faces) and not v.is_boundary]
    for v in new_verts: v[pl] = 2
    # relax (boundary fixed) + project to a flattened crown just above the skull
    for it in range(25):
        newco = {}
        for v in new_verts:
            nb = [e.other_vert(v).co for e in v.link_edges]
            newco[v] = sum(nb, Vector()) / len(nb)
        for v, c in newco.items(): v.co = c
        for v in new_verts:
            r = rsk(bvh, np.array(v.co[:]))
            if r: v.co = Vector(C + (np.array(v.co[:]) - C) / np.linalg.norm(np.array(v.co[:]) - C) * (r + h_crown))
    for f in patch_faces: f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(hair.data); bm.free(); hair.data.update()
    return len(kill), len(be), len(new_verts)

def compress(hair, body, hmax=0.0065, zedge=None):
    """everything on the cap above the helmet edge sits <= hmax over the skull (soft), crown smoothed."""
    bvh = skull_bvh(body); me = hair.data
    co = np.array([v.co[:] for v in me.vertices]); part = np.empty(len(co), np.int32); me.attributes["part"].data.foreach_get("value", part)
    for i in np.where(part == 2)[0]:
        p = co[i]
        if zedge is not None and p[2] < zedge(p[None])[0] - 0.012: continue
        r = rsk(bvh, p)
        if r is None: continue
        d = p - C; rr = np.linalg.norm(d)
        if abs(rr - r) > 0.03: continue
        h = rr - r; h2 = hmax * math.tanh(max(h, 0) / hmax) if h > 0 else 0.0025
        h2 = max(h2, 0.0025)
        co[i] = C + d / rr * (r + h2)
    me.vertices.foreach_set("co", co.astype(np.float32).ravel()); me.update()

def ring_info(hair):
    bm = bmesh.new(); bm.from_mesh(hair.data); pl = bm.verts.layers.int["part"]
    ring = [v for e in bm.edges if e.is_boundary for v in e.verts if v[pl] == 3]
    T = np.mean([v.co[:] for v in ring], axis=0); bm.free(); return T

def gather(hair, tie, radius=0.055, amt=0.35):
    """pull cap verts near the tie toward it (sliding over the head) so the hair is gathered into the tie."""
    me = hair.data; co = np.array([v.co[:] for v in me.vertices])
    part = np.empty(len(co), np.int32); me.attributes["part"].data.foreach_get("value", part)
    cap = part == 2
    d = np.linalg.norm(co - tie, axis=1)
    w = amt * ss(radius, 0.012, d) * cap
    co = co + (tie - co) * w[:, None] * 0.35
    me.vertices.foreach_set("co", co.astype(np.float32).ravel()); me.update()

def pony_strand_region(hair, tie, uvname="UVMap"):
    """UV frame of the ponytail's strand texture: along-strand direction g (UV), across direction q, ranges."""
    me = hair.data
    co = np.array([v.co[:] for v in me.vertices]); part = np.empty(len(co), np.int32); me.attributes["part"].data.foreach_get("value", part)
    uv = np.empty(len(me.loops) * 2); me.uv_layers[uvname].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    vi = np.empty(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", vi)
    m = part[vi] == 3
    t = np.linalg.norm(co[vi[m]] - tie, axis=1)                        # distance from the tie
    U = uv[m]
    A = np.c_[U, np.ones(len(U))]; coef, *_ = np.linalg.lstsq(A, t, rcond=None)
    g = coef[:2] / np.linalg.norm(coef[:2]); q = np.array([-g[1], g[0]])
    tmax = t.max(); keep = (t > 0.35 * tmax) & (t < 0.95 * tmax)            # skip the tie band and the tip
    a = U[keep] @ g; b = U[keep] @ q
    return dict(g=g, q=q, a0=np.percentile(a, 10), a1=np.percentile(a, 90), b0=np.percentile(b, 15), b1=np.percentile(b, 85),
                fit_r=float(np.corrcoef(A @ coef, t)[0, 1]))

def flow_uvs(hair, tie, R, face_pt=(0.0, -0.11, 1.60), bands=7):
    """cap UVs: polar angle from the tie (about the tie->face axis) runs along the strands, azimuth across."""
    me = hair.data
    co = np.array([v.co[:] for v in me.vertices]); part = np.empty(len(co), np.int32); me.attributes["part"].data.foreach_get("value", part)
    k = np.array(face_pt) - tie; k /= np.linalg.norm(k)
    e1 = np.cross(k, [1.0, 0, 0]); e1 /= np.linalg.norm(e1); e2 = np.cross(k, e1)
    ctr = (np.array(face_pt) + tie) / 2
    d = co - ctr; dn = d / np.linalg.norm(d, axis=1, keepdims=True)
    theta = np.arccos(np.clip(-(dn @ k), -1, 1))                          # 0 at the tie side
    phi = np.arctan2(dn @ e2, dn @ e1)
    capv = part == 2
    th0, th1 = theta[capv].min(), theta[capv].max()
    along = (theta - th0) / (th1 - th0)                                   # 0 at the tie -> 1 at the hairline
    P = bands / (2 * np.pi)
    x = phi * P; tri = np.abs((x % 2) - 1)                                # triangle wave 0..1, continuous
    a = R["a0"] + (R["a1"] - R["a0"]) * (1 - along)                       # ponytail texture: tie side at a0
    b = R["b0"] + (R["b1"] - R["b0"]) * tri
    UVv = np.outer(a, R["g"]) + np.outer(b, R["q"])
    vi = np.empty(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", vi)
    for nm in ("UVMap", "UVMap.001"):
        uv = np.empty(len(me.loops) * 2); me.uv_layers[nm].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
        m = capv[vi]; uv[m] = UVv[vi[m]]
        me.uv_layers[nm].data.foreach_set("uv", uv.ravel())
    return float(th0), float(th1)

NS = dict(crown=crown, compress=compress, ring_info=ring_info, gather=gather, pony_strand_region=pony_strand_region,
          flow_uvs=flow_uvs)

def gather2(hair, body, h_keep=0.004, iters=20):
    """pull the back hairline into the tie ring, relax the back of the cap, re-project onto skull/neck."""
    bvh = skull_bvh(body)
    bm = bmesh.new(); bm.from_mesh(hair.data); pl = bm.verts.layers.int["part"]
    ring = [v for e in bm.edges if e.is_boundary for v in e.verts if v[pl] == 3]
    RP = np.array([v.co[:] for v in ring]); tie = RP.mean(0)
    rr = np.linalg.norm(RP - tie, axis=1).mean()
    back_bd = [v for v in bm.verts if v[pl] == 2 and v.is_boundary and v.co.y > 0.0 and v.co.z < 1.60]
    moved = 0
    for v in back_bd:
        p = np.array(v.co[:]); d = np.linalg.norm(p - tie)
        w = np.clip(1 - (d - 0.015) / 0.085, 0, 1) ** 0.7 * 0.85
        if w <= 0: continue
        dirr = p - tie; dirr -= 0 * dirr
        tgt = tie + dirr / max(np.linalg.norm(dirr), 1e-6) * (rr * 1.05)
        v.co = Vector(p + (tgt - p) * w); moved += 1
    fixed = set(back_bd) | {v for v in bm.verts if v.is_boundary}
    region = [v for v in bm.verts if v[pl] == 2 and v not in fixed and v.co.y > -0.01 and v.co.z < 1.66]
    hgt = {}
    for v in region:
        r = rsk(bvh, np.array(v.co[:])); p = np.array(v.co[:])
        hgt[v] = (np.linalg.norm(p - C) - r) if r else h_keep
    for it in range(iters):
        new = {}
        for v in region:
            nb = [e.other_vert(v).co for e in v.link_edges]
            new[v] = v.co * 0.4 + sum(nb, Vector()) / len(nb) * 0.6
        for v, c in new.items(): v.co = c
        for v in region:
            p = np.array(v.co[:]); r = rsk(bvh, p)
            if r: v.co = Vector(C + (p - C) / np.linalg.norm(p - C) * (r + max(min(hgt[v], 0.0065), 0.003)))
    # ponytail spike: pony verts near the tie that stick out far beyond their neighbours
    fixd = 0
    for v in bm.verts:
        if v[pl] != 3: continue
        nb = [e.other_vert(v).co for e in v.link_edges]
        avg = sum(nb, Vector()) / len(nb)
        if (v.co - avg).length > 0.012: v.co = avg; fixd += 1
    bm.to_mesh(hair.data); bm.free(); hair.data.update()
    return moved, len(region), fixd

NS.update(gather2=gather2)

def nape_smooth(hair, body, iters=40, h_edge=0.0012, rings=3, keep_tie=0.016):
    """smooth the back/side hairline: 1-D relax of the open boundary loop (behind the ears -> nape), tuck the edge onto
    the skin (h_edge), relax the next rings with a height that blends from h_edge back to their own height."""
    bvh = skull_bvh(body)
    bm = bmesh.new(); bm.from_mesh(hair.data); pl = bm.verts.layers.int["part"]
    ring = [v for e in bm.edges if e.is_boundary for v in e.verts if v[pl] == 3]
    tie = np.mean([v.co[:] for v in ring], axis=0)
    bd = {v for e in bm.edges if e.is_boundary and all(x[pl] == 2 for x in e.verts) for v in e.verts}
    back = [v for v in bd if v.co.y > -0.035 and v.co.z < 1.66]
    fixed = {v for v in back if np.linalg.norm(np.array(v.co[:]) - tie) < keep_tie}
    nbr = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary and e.other_vert(v) in bd] for v in back}
    mov = [v for v in back if v not in fixed and len(nbr[v]) == 2]
    for it in range(iters):
        new = {v: v.co * 0.4 + (nbr[v][0].co + nbr[v][1].co) * 0.3 for v in mov}
        for v, c in new.items(): v.co = c
        for v in mov:
            p = np.array(v.co[:]); r = rsk(bvh, p)
            if r and abs(np.linalg.norm(p - C) - r) < 0.03:
                v.co = Vector(C + (p - C) / np.linalg.norm(p - C) * (r + h_edge))
    # next rings: relax toward neighbours, height blends from the edge to the original
    layer = set(mov); done = set(bd)
    for k in range(1, rings + 1):
        nxt = {e.other_vert(v) for v in layer for e in v.link_edges} - done
        nxt = {v for v in nxt if v[pl] == 2 and not v.is_boundary}
        hk = {}
        for v in nxt:
            p = np.array(v.co[:]); r = rsk(bvh, p); hk[v] = (np.linalg.norm(p - C) - r) if r else None
        for it in range(8):
            new = {v: v.co * 0.5 + sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges) * 0.5 for v in nxt}
            for v, c in new.items(): v.co = c
            for v in nxt:
                if hk[v] is None: continue
                p = np.array(v.co[:]); r = rsk(bvh, p)
                if r and abs(np.linalg.norm(p - C) - r) < 0.03:
                    t = k / (rings + 1); h = h_edge * (1 - t) + min(max(hk[v], h_edge), 0.0065) * t
                    v.co = Vector(C + (p - C) / np.linalg.norm(p - C) * (r + h))
        done |= nxt; layer = nxt
    bm.normal_update()
    bm.to_mesh(hair.data); bm.free(); hair.data.update()
    return len(mov), len(fixed)

NS.update(nape_smooth=nape_smooth)

def lift_off_skin(hair, body, hmin=0.0018, iters=4, spread=0):
    """cap verts and face centres that sit closer than hmin to the body surface (nearest point, body normal) are
    pushed out along the body normal -> no skin poking through the hair between vertices."""
    dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(body, dg)
    Mb = body.matrix_world; Mbi = Mb.inverted(); Mh = hair.matrix_world; Mhi = Mh.inverted()
    bm = bmesh.new(); bm.from_mesh(hair.data); pl = bm.verts.layers.int["part"]
    total = 0
    for it in range(iters):
        push = {}
        def need(p):
            loc, n, i, d = bvh.find_nearest(Mbi @ p)
            if loc is None: return None
            wl = Mb @ loc; wn = (Mb.to_3x3() @ n).normalized(); s = (p - wl).dot(wn)
            return wn * (hmin - s) if s < hmin else None
        for v in bm.verts:
            if v[pl] != 2: continue
            d = need(Mh @ v.co)
            if d is not None: push[v] = push.get(v, Vector()) + d
        for f in bm.faces:
            if any(v[pl] != 2 for v in f.verts): continue
            d = need(Mh @ f.calc_center_median())
            if d is not None:
                for v in f.verts: push[v] = push.get(v, Vector()) + d * 0.6
        if not push: break
        for k in range(spread):                        # soft bulge: spread the push into the neighbours
            nxt = dict(push)
            for v in {e.other_vert(u) for u in push for e in u.link_edges if e.other_vert(u)[pl] == 2}:
                nb = [push[e.other_vert(v)] for e in v.link_edges if e.other_vert(v) in push]
                if not nb: continue
                avg = sum(nb, Vector()) / len(v.link_edges) * 0.85
                if v not in push or avg.length > push[v].length: nxt[v] = avg
            push = nxt
        for v, d in push.items():
            if d.length > 0.012: d = d.normalized() * 0.012
            v.co = Mhi @ ((Mh @ v.co) + d)
        total += len(push)
    bm.normal_update(); bm.to_mesh(hair.data); bm.free(); hair.data.update()
    return total

NS.update(lift_off_skin=lift_off_skin)
