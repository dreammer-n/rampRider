"""Female rider gear on top of outfit_female_01: belt with silver buckle, gauntlets, knee-high block-heel boots.
All built in body space (character faces -Y), objects placed at the rig origin (cx, 0, 0)."""
import bpy, bmesh, math
from mathutils import Vector, Matrix

BLACK = (0.018, 0.018, 0.019); BLACK_MR = (0, 0.55, 0.06)
SILVER = (0.86, 0.85, 0.81); SILVER_MR = (1, 0.16, 0)

def axis_hits(tree, off, z, n=72, yc=0.0):
    """ring of points on a surface at height z (rays from the vertical axis outward)."""
    P, N = [], []
    for k in range(n):
        a = 2 * math.pi * k / n; d = Vector((math.sin(a), -math.cos(a), 0))
        hit = tree.ray_cast(Vector((0, yc, z)) + off, d, 0.6)
        P.append(hit[0] - off); nn = Vector(hit[1]); nn.z *= 0.3; N.append(nn.normalized())
    return P, N

def finish(G, bm, name, coll, cx, parts):
    """parts: list of (face_start, face_end, col, mr)."""
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    old = bpy.data.objects.get(name)
    if old: m0 = old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(m0)
    me.name = name; ob = bpy.data.objects.new(name, me); coll.objects.link(ob); ob.location = (cx, 0, 0)
    for p in me.polygons: p.use_smooth = True
    me.materials.append(G["attr_material"]("gear_body"))
    col, mr = {}, {}
    for a, b, c, m in parts:
        for i in range(a, b): col[i], mr[i] = c, m
    G["set_attr"](me, "Col", col); G["set_attr"](me, "MR", mr)
    return ob

def rrect(c, X, Z, w, h, r, n=3):
    """rounded rectangle polyline in plane spanned by X (width) and Z (height)."""
    pts = []
    for cx_, cz_, a0 in ((w / 2 - r, h / 2 - r, 0), (-(w / 2 - r), h / 2 - r, 90), (-(w / 2 - r), -(h / 2 - r), 180), (w / 2 - r, -(h / 2 - r), 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append(c + X * (cx_ + r * math.cos(a)) + Z * (cz_ + r * math.sin(a)))
    return pts

def belt(G, suit, coll, cx, z=1.092):
    tree, tbm = G["bvh_of"](suit); off = Vector((cx, 0, 0))
    P, N = axis_hits(tree, off, z); tbm.free()
    P = [p + n * 0.0026 for p, n in zip(P, N)]
    bm = bmesh.new()
    G["band"](bm, P, N, 0.032, 0.0036, closed=True)
    f_band = len(bm.faces)
    # tongue: from the buckle across the wearer's left hip, raised over the belt, rounded tip
    ks = list(range(0, 8)); T = [P[k] + N[k] * 0.0040 for k in ks]; TN = [N[k] for k in ks]
    W = [0.030] * (len(T) - 2) + [0.022, 0.010]
    G["band"](bm, T, TN, W, 0.0034, closed=False)
    # keeper loop around belt + tongue
    k = 5; n = N[k]; t = (P[k + 1] - P[k - 1]).normalized(); up = Vector((0, 0, 1))
    c = P[k] + n * 0.0022
    loop = rrect(c, n, up, 0.013, 0.041, 0.003, 2)
    G["band"](bm, loop, [t] * len(loop), 0.010, 0.0016, closed=True)
    f_keep = len(bm.faces)
    # buckle frame + centre bar + prong at the front
    n0 = N[0]; X = Vector((1, 0, 0)); c0 = P[0] + n0 * 0.0068
    frame = rrect(c0, X, up, 0.050, 0.044, 0.008, 3)
    G["tube"](bm, frame, 0.0033, sides=6, closed=True)
    G["tube"](bm, [c0 + up * 0.019, c0 - up * 0.019], 0.0024, sides=6, closed=False, caps=True)
    G["tube"](bm, [c0 + n0 * 0.001, c0 + X * 0.022 + n0 * 0.0025], 0.0017, sides=6, closed=False, caps=True)
    f_buckle = len(bm.faces)
    return finish(G, bm, "belt_female_01", coll, cx, [(0, f_keep, BLACK, BLACK_MR), (f_keep, f_buckle, SILVER, SILVER_MR)])

NS = dict(belt=belt, axis_hits=axis_hits, finish=finish, rrect=rrect)

# ------------------------------------------------------------------ gauntlets
import copy

def solidify_bm(bm, thick, offset=1.0):
    """apply a Solidify (with rim) to a bmesh through a temp object; returns a new bmesh."""
    me = bpy.data.meshes.new("_tmp_sol"); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("_tmp_sol", me); bpy.context.scene.collection.objects.link(ob)
    so = ob.modifiers.new("S", 'SOLIDIFY'); so.thickness = thick; so.offset = offset; so.use_rim = True; so.use_even_offset = True
    dg = bpy.context.evaluated_depsgraph_get(); e = ob.evaluated_get(dg)
    out = bmesh.new(); out.from_mesh(e.to_mesh()); e.to_mesh_clear()
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return out

def relax_fit(bm, tree, off, clear, iters=3, verts=None):
    def near(p):
        loc, n, _, _ = tree.find_nearest(p + off); return loc - off, n
    vs = verts or list(bm.verts)
    for v in vs:
        loc, n = near(v.co); s = (v.co - loc).dot(n)
        v.co = loc + n * clear
    for it in range(iters):
        bm.normal_update(); new = {}
        for v in vs:
            nb = [e.other_vert(v).co for e in v.link_edges]; avg = sum(nb, Vector()) / len(nb)
            new[v] = v.co + v.normal * (avg - v.co).dot(v.normal) * 0.5
        for v, p in new.items():
            loc, n = near(p); s = (p - loc).dot(n); v.co = p + n * (clear - s) if s < clear else p

def glove_half(G, BG, S, body_tree, suit_tree, off):
    """left gauntlet (x>0): glove from the hand generator with ease + flared cuff with real thickness."""
    J = Vector(S["shoulder"]); ang = math.radians(S.get("apose", 45))
    d = Vector((math.sin(ang), 0, -math.cos(ang))); u = Vector((math.cos(ang), 0, math.sin(ang)))
    H = copy.deepcopy(S["hand"]); e = 0.0022
    H["hw"] += e; H["ht"] += e
    for F in H["fingers"]: F["r"] = [F["r"][0] + 0.0016, F["r"][1] + 0.0016]
    H["thumb"]["r"] = [H["thumb"]["r"][0] + 0.0017, H["thumb"]["r"][1] + 0.0017]
    B = BG["Bld"](); B.bm.faces.layers.int.new("pad")
    arm = lambda t: BG["interp"](S["arm"], t) if "interp" in BG else None
    def ar(t):
        L = S["arm"]
        for p, q in zip(L, L[1:]):
            if p["t"] <= t <= q["t"]:
                k = (t - p["t"]) / (q["t"] - p["t"]); return dict(t=t, ru=p["ru"] * (1 - k) + q["ru"] * k + e, ry=p["ry"] * (1 - k) + q["ry"] * k + e)
        return dict(t=t, ru=L[-1]["ru"] + e, ry=L[-1]["ry"] + e)
    prev = [B.V(p) for p in BG["arm_ring"](J, d, u, ar(0.405), nv=12)]
    first = prev
    for t in (0.435, 0.465): prev = B.ring(prev, BG["arm_ring"](J, d, u, ar(t), nv=12))
    BG["build_hand"](B, prev, J + d * 0.465, d, u, H)
    bm = B.bm; bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    relax_fit(bm, body_tree, off, 0.0017, iters=3)
    nglove = len(bm.faces)
    # knuckle pad: raise the back-of-hand faces over the knuckles 1.6 mm (moulded leather pad, own colour)
    Wc = J + d * 0.465 + d * S["hand"]["palm"] * 0.98
    bm.normal_update()
    kn = [f for f in bm.faces if -0.016 < (f.calc_center_median() - Wc).dot(d) < 0.013 and f.normal.dot(u) > 0.55]
    kv = {v for f in kn for v in f.verts}
    for v in kv: v.co += v.normal * 0.0016
    fl = bm.faces.layers.int["pad"]
    for f in bm.faces: f[fl] = 0
    for f in kn: f[fl] = 1
    gb = None
    # cuff: flared cone over the sleeve end, 16 sides, real thickness
    cb = bmesh.new(); rings = []
    Y = u.cross(d).normalized()
    for t, flare in ((0.335, 0.0095), (0.36, 0.0058), (0.40, 0.0032), (0.447, 0.0016)):
        c = J + d * t; ring = []
        for k in range(16):
            a = 2 * math.pi * k / 16; dv = (u * math.cos(a) + Y * math.sin(a)).normalized()
            hit = suit_tree.ray_cast(c + off, dv, 0.2)
            if hit[0] is None: hit = body_tree.ray_cast(c + off, dv, 0.2)
            r = ((hit[0] - off) - c).length if hit[0] is not None else 0.04
            ring.append(cb.verts.new(c + dv * (r + 0.0028 + flare)))
        rings.append(ring)
    for A, Bv in zip(rings, rings[1:]):
        for k in range(16): cb.faces.new((A[k], A[(k + 1) % 16], Bv[(k + 1) % 16], Bv[k]))
    bmesh.ops.recalc_face_normals(cb, faces=cb.faces)
    if cb.faces[0].normal.dot(cb.faces[0].calc_center_median() - (J + d * 0.34)) < 0:
        for f in cb.faces: f.normal_flip()
    cb = solidify_bm(cb, 0.0022, -1.0)
    # wrist strap around the cuff + snap on the back
    c = J + d * 0.392; P, N = [], []
    for k in range(17):
        a = 2 * math.pi * k / 16; dv = (u * math.cos(a) + Y * math.sin(a)).normalized()
        hit = suit_tree.ray_cast(c + off, dv, 0.2); r = ((hit[0] - off) - c).length if hit[0] is not None else 0.04
        P.append(c + dv * (r + 0.0028 + 0.0039 + 0.0020)); N.append(dv)
    strap = bmesh.new(); G["band"](strap, P[:-1], N[:-1], 0.016, 0.0024, closed=True)
    nst = len(strap.faces)
    G["dome"](strap, P[0] + N[0] * 0.0014, N[0], 0.0046, 0.0026, seg=8, rings=1)
    return bm, nglove, gb, cb, strap, nst

def merge(dst, src):
    me = bpy.data.meshes.new("_m"); src.to_mesh(me); src.free(); n0 = len(dst.faces); dst.from_mesh(me); bpy.data.meshes.remove(me)
    return n0, len(dst.faces)

def gauntlets(G, BG, S, body, suit, coll, cx):
    off = Vector((cx, 0, 0))
    bt, btb = G["bvh_of"](body); st, stb = G["bvh_of"](suit)
    bm, ng, gb, cb, strap, nst = glove_half(G, BG, S, bt, st, off)
    btb.free(); stb.free()
    fl = bm.faces.layers.int["pad"]; bm.faces.index_update()
    parts = [(f.index, f.index + 1, (0.032, 0.032, 0.034) if f[fl] else BLACK, (0, 0.42, 0.15) if f[fl] else BLACK_MR) for f in bm.faces]
    a, b = merge(bm, cb); parts.append((a, b, BLACK, BLACK_MR))
    a, b = merge(bm, strap); parts.append((a, a + nst, BLACK, (0, 0.40, 0.3))); parts.append((a + nst, b, SILVER, SILVER_MR))
    # mirror to the right hand
    n_half = len(bm.faces)
    bmesh.ops.mirror(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), axis='X', merge_dist=0.0)
    parts += [(a + n_half, b + n_half, c, m) for a, b, c, m in parts]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(G, bm, "gauntlets_female_01", coll, cx, parts)

NS.update(gauntlets=gauntlets, solidify_bm=solidify_bm, relax_fit=relax_fit, merge=merge)

# ------------------------------------------------------------------ boots
SOLE = (0.012, 0.012, 0.012); SOLE_MR = (0, 0.80, 0)

def leg_at(S, z, e):
    L = sorted(S["leg"], key=lambda r: r["c"][2])
    if z <= L[0]["c"][2]: a = b = L[0]; t = 0
    elif z >= L[-1]["c"][2]: a = b = L[-1]; t = 0
    else:
        for p, q in zip(L, L[1:]):
            if p["c"][2] <= z <= q["c"][2]: a, b, t = p, q, (z - p["c"][2]) / (q["c"][2] - p["c"][2]); break
    c = [a["c"][i] * (1 - t) + b["c"][i] * t for i in range(3)]; c[2] = z
    return dict(c=c, w=a["w"] * (1 - t) + b["w"] * t + e, f=a["f"] * (1 - t) + b["f"] * t + e, b=a["b"] * (1 - t) + b["b"] * t + e)

def push_out(bm, trees, iters=4, verts=None):
    """trees: list of (tree, off, clearance). Normal-only smoothing + push-out (stiff material, no pull-in)."""
    vs = verts or list(bm.verts)
    def clamp(p):
        for tree, off, c in trees:
            loc, n, _, _ = tree.find_nearest(p + off)
            if loc is None: continue
            loc = loc - off; s = (p - loc).dot(n)
            if s < c: p = p + n * (c - s)
        return p
    for v in vs: v.co = clamp(v.co)
    for it in range(iters):
        bm.normal_update(); new = {}
        for v in vs:
            nb = [e.other_vert(v).co for e in v.link_edges]; avg = sum(nb, Vector()) / len(nb)
            new[v] = v.co + v.normal * (avg - v.co).dot(v.normal) * 0.5
        for v, p in new.items(): v.co = clamp(p)

def boot_half(G, BG, S, body_tree, suit_tree, off):
    B = BG["Bld"](); tag = B.bm.faces.layers.int.new("part")
    shaft = [(0.468, 0.0105), (0.452, 0.0085), (0.425, 0.0072), (0.39, 0.0064), (0.345, 0.0058), (0.29, 0.0050), (0.225, 0.0042)]
    prev = None; rings = []
    for z, e in shaft:
        pts = BG["limb_ring"](leg_at(S, z, e), nv=16)
        prev = [B.V(p) for p in pts] if prev is None else B.ring(prev, pts); rings.append(prev)
    fr = BG["foot_rings"](S["foot"], S["leg"][-1]["c"][:2])
    for i, r in enumerate(fr):
        r = dict(r); e = 0.0035 + (0.0025 if i >= len(fr) - 3 else 0.0)
        r["w"] += e; r["f"] += e; r["b"] += e
        if i == 0: r["b"] += 0.002
        r["f"] += (0.0, 0.004, 0.009, 0.010, 0.006, 0.002, 0, 0, 0, 0)[i]          # instep fill (boot leather bridges the ankle crease)
        prev = B.ring(prev, BG["limb_ring"](r, nv=16)); rings.append(prev)
    al = math.radians(fr[-1]["alpha"])
    BG["cap_grid"](B, prev, Vector((0, -math.sin(al), -math.cos(al))), S["foot"].get("cap", 0.011) + 0.006)
    bm = B.bm; bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    push_out(bm, [(body_tree, off, 0.0042), (suit_tree, off, 0.0038)], iters=9)
    top = rings[0]
    # ---- sole: extrude the downward faces of the foot 6 mm, widen 2 mm (welt), flatten tread at z=0
    bm.normal_update()
    bot = [f for f in bm.faces if f.normal.z < -0.45 and f.calc_center_median().z < 0.085]
    ext = bmesh.ops.extrude_face_region(bm, geom=bot)
    nv = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
    cxy = sum((v.co for v in nv), Vector()) / max(1, len(nv))
    for v in nv:
        h = Vector((v.co.x - cxy.x, 0, 0)); v.co += Vector((0, 0, -0.0062)) + h.normalized() * 0.0022 if h.length > 1e-6 else Vector((0, 0, -0.0062))
        if v.co.z < 0.0: v.co.z = 0.0
    sole_faces = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMFace)] + bot
    for f in sole_faces: f[tag] = 1
    for f in bot: f[tag] = 1
    # side walls of the sole (new faces between the old and the new boundary) are tagged too
    for v in nv:
        for f in v.link_faces: f[tag] = 1
    # ---- block heel under the heel: rounded box from the sole to the ground
    hv = [v for v in nv if v.co.y > max(w.co.y for w in nv) - 0.06]
    hy0 = max(v.co.y for v in hv) - 0.004; hy1 = hy0 - 0.050; hx = sum((v.co.x for v in hv), 0) / len(hv)
    def sole_z(x, y):
        hit = None
        tb = bmesh.ops.triangulate(bm.copy(), faces=[]) if False else None
        zz = [v.co.z for v in hv if abs(v.co.y - y) < 0.012 and abs(v.co.x - x) < 0.03]
        return (min(zz) if zz else min(v.co.z for v in hv)) + 0.002
    hb = bmesh.new()
    prof = []
    for k in range(16):
        a = 2 * math.pi * k / 16
        prof.append((hx + 0.0235 * math.copysign(abs(math.cos(a)) ** 0.5, math.cos(a)),
                     (hy0 + hy1) / 2 + 0.025 * math.copysign(abs(math.sin(a)) ** 0.5, math.sin(a))))
    zt = sole_z(hx, (hy0 + hy1) / 2)
    ringsh = []
    for z, s in ((zt, 1.0), (zt * 0.55, 0.95), (0.009, 0.90), (0.0, 0.90)):
        ringsh.append([hb.verts.new(Vector((hx + (x - hx) * s, (hy0 + hy1) / 2 + (y - (hy0 + hy1) / 2) * s, z))) for x, y in prof])
    for A, Bv in zip(ringsh, ringsh[1:]):
        for k in range(16): hb.faces.new((A[k], A[(k + 1) % 16], Bv[(k + 1) % 16], Bv[k]))
    hb.faces.new(ringsh[-1][::-1]); hb.faces.new(ringsh[0])
    bmesh.ops.recalc_face_normals(hb, faces=hb.faces)
    # ---- shaft top welt + inner-side zip
    tb = bmesh.new()
    P = [v.co.copy() for v in top]; c = sum(P, Vector()) / len(P)
    P = sorted(P, key=lambda p: math.atan2(p.x - c.x, -(p.y - c.y)))
    G["tube"](tb, P, 0.0034, sides=6, closed=True)
    nwelt = len(tb.faces)
    zp, zn = [], []
    for z in (0.455, 0.40, 0.34, 0.28, 0.22, 0.16, 0.125):
        o = Vector((0.0, c.y + 0.004, z)) + off; o.x = off.x + leg_at(S, max(z, 0.226), 0)["c"][0]
        hit = None
        bt2 = BVHTree.FromBMesh(bm)
        h = bt2.ray_cast(o - off, Vector((-1, 0, 0)), 0.2)
        if h[0] is not None: zp.append(h[0] + Vector((-0.0012, 0, 0))); zn.append(Vector((-1, 0, 0)))
    if len(zp) > 2: G["band"](tb, zp, zn, 0.007, 0.0016, closed=False)
    nzip = len(tb.faces)
    G["tube"](tb, [zp[0] + Vector((-0.003, 0, -0.002)), zp[0] + Vector((-0.004, 0, -0.022))], 0.0030, sides=4, closed=False, caps=True)
    return bm, hb, tb, nwelt, nzip

def boots(G, BG, S, body, suit, coll, cx):
    off = Vector((cx, 0, 0))
    bt, btb = G["bvh_of"](body); st, stb = G["bvh_of"](suit)
    bm, hb, tb, nwelt, nzip = boot_half(G, BG, S, bt, st, off)
    btb.free(); stb.free()
    tag = bm.faces.layers.int["part"]; bm.faces.index_update()
    parts = [(f.index, f.index + 1, SOLE if f[tag] else BLACK, SOLE_MR if f[tag] else (0, 0.38, 0.35)) for f in bm.faces]
    a, b = merge(bm, hb); parts.append((a, b, (0.03, 0.03, 0.03), (0, 0.45, 0.2)))
    a, b = merge(bm, tb); parts += [(a, a + nwelt, BLACK, (0, 0.5, 0.1)), (a + nwelt, a + nzip, (0.25, 0.25, 0.26), (1, 0.35, 0)),
                                    (a + nzip, b, SILVER, SILVER_MR)]
    n_half = len(bm.faces)
    bmesh.ops.mirror(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), axis='X', merge_dist=0.0)
    parts += [(a + n_half, b + n_half, c, m) for a, b, c, m in parts]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(G, bm, "boots_female_01", coll, cx, parts)

from mathutils.bvhtree import BVHTree
NS.update(boots=boots, push_out=push_out, leg_at=leg_at)
