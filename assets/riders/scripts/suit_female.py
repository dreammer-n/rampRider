"""outfit_female_01 - navy leather one-piece, modelled as its own garment mesh.
Own topology (horizontal torso rings with a 4x4 armhole, 16-sided sleeves, 20-sided legs), fitted to the
body with ease and bridging (normal-only Laplacian + push-out clamp, so it spans the under-bust crease,
spine groove and armpit instead of following them). Seams are bevelled grooves on real edge loops,
the full front zip is a raised bevelled ridge, the stand-up collar has real thickness and a snap tab."""
import bpy, bmesh, math
from mathutils import Vector, Matrix
from mathutils.kdtree import KDTree

NT = 21; HC = 9; HWC = 3; HWR = 5; IF = 4; IB = 17
ROWS_Z = [0.855, 0.885, 0.915, 0.945, 0.975, 1.005, 1.035, 1.065, 1.095, 1.125, 1.155, 1.185, 1.21, 1.234,
          1.258, 1.284, 1.31, 1.336, 1.362, 1.388, 1.408, 1.428, 1.446, 1.462]
RA = 14
TH_F = [(0.855, 38), (1.00, 38), (1.10, 34), (1.20, 27), (1.29, 24), (1.355, 30), (1.413, 45), (1.462, 58)]
TH_B = [(0.855, 150), (1.00, 148), (1.10, 152), (1.25, 140), (1.39, 126), (1.462, 116)]

def keyed(K, z):
    if z <= K[0][0]: return K[0][1]
    for (a, x), (b, y) in zip(K, K[1:]):
        if a <= z <= b: t = (z - a) / (b - a); t = t * t * (3 - 2 * t); return x + (y - x) * t
    return K[-1][1]

def row_thetas(z):
    """per-row column angles: princess seam columns follow TH_F/TH_B, armhole columns fixed."""
    anc = [(0, 0.0), (IF, keyed(TH_F, z)), (HC, 70.0), (HC + HWC, 104.0), (IB, keyed(TH_B, z)), (NT, 180.0)]
    out = []
    for i in range(NT + 1):
        for (a, x), (b, y) in zip(anc, anc[1:]):
            if a <= i <= b: out.append(x + (y - x) * (i - a) / (b - a)); break
    return out
ARM_T = [.045, .07, .10, .13, .16, .19, .22, .245, .268, .29, .315, .345, .375, .405, .43]
LEG_Z = [.80, .76, .72, .68, .64, .60, .565, .535, .51, .49, .465, .44, .41, .38, .35]
CROTCH = [[0, 0.040, 0.826], [0, -0.032, 0.824]]
EASE = 0.006
NAVY = (0.018, 0.028, 0.068); NAVY_SEAM = (0.010, 0.015, 0.038)
LEATHER = (0, 0.50, 0.12); ZIP = (0.30, 0.30, 0.31); ZIPMR = (1, 0.32, 0)
SILVER = (0.80, 0.79, 0.76); SILVERMR = (1, 0.22, 0)

def interp_torso(S, z):
    rows = S["torso"]; a = b = rows[0] if z < rows[0]["z"] else rows[-1]; t = 0.0
    for p, q in zip(rows, rows[1:]):
        if p["z"] <= z <= q["z"]: a, b, t = p, q, (z - p["z"]) / (q["z"] - p["z"]); break
    out = {}
    for k in set(a) | set(b):
        if k in ("bust_at", "bust_w", "n"): out[k] = a.get(k, b.get(k)); continue
        out[k] = a.get(k, 0.0) * (1 - t) + b.get(k, 0.0) * t
    out["z"] = z; return out

def interp_list(L, key, x, keys):
    L = sorted(L, key=lambda r: r[key] if key != "z" else r["c"][2])
    g = (lambda r: r[key]) if key != "z" else (lambda r: r["c"][2])
    if x <= g(L[0]): a = b = L[0]; t = 0
    elif x >= g(L[-1]): a = b = L[-1]; t = 0
    else:
        for p, q in zip(L, L[1:]):
            if g(p) <= x <= g(q): a, b, t = p, q, (x - g(p)) / (g(q) - g(p)); break
    return {k: (a[k] * (1 - t) + b[k] * t) if not isinstance(a[k], list) else
            [a[k][i] * (1 - t) + b[k][i] * t for i in range(len(a[k]))] for k in keys}

def trace(v, prev, steps, stop=None):
    """walk straight along a quad grid: returns list of edges."""
    out = []
    for _ in range(steps):
        d = (v.co - prev.co).normalized(); best = None
        for e in v.link_edges:
            w = e.other_vert(v)
            if w is prev: continue
            s = (w.co - v.co).normalized().dot(d)
            if best is None or s > best[0]: best = (s, e, w)
        if best is None or best[0] < 0.5: break
        out.append(best[1]); prev, v = v, best[2]
        if stop and stop(v): break
    return out

def build_half(BG, S):
    B = BG["Bld"](); B.bm.edges.layers.int.new("seamtag"); B.bm.faces.layers.int.new("ftag")
    tl = B.bm.verts.layers.float.new("theta"); rl = B.bm.verts.layers.int.new("trow")
    BU = dict(S["bust"]); BU["k"] = 0.045; BU["r"] = [BU["r"][0] + 0.004, BU["r"][1] + 0.004]
    rows = []
    for j, z in enumerate(ROWS_Z):
        r = interp_torso(S, z)
        for k in ("w", "f", "b"): r[k] += EASE
        r["spine"] = r.get("spine", 0) * 0.2; r["glute"] = r.get("glute", 0) * 0.6
        TH = row_thetas(z); ring = [B.V(p) for p in BG["torso_ring"](r, TH, BU)]
        for v, th in zip(ring, TH): v[tl] = th; v[rl] = j + 1
        rows.append(ring)
    hole = {(j, i) for j in range(RA, RA + HWR) for i in range(HC, HC + HWC)}
    for j in range(len(rows) - 1):
        for i in range(NT):
            if (j, i) not in hole: B.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i])
    for j in range(RA + 1, RA + HWR):
        for i in range(HC + 1, HC + HWC): B.bm.verts.remove(rows[j][i])
    H = [rows[RA][i] for i in range(HC, HC + HWC + 1)] + [rows[j][HC + HWC] for j in range(RA + 1, RA + HWR)] + \
        [rows[RA + HWR][i] for i in range(HC + HWC, HC - 1, -1)] + [rows[j][HC] for j in range(RA + HWR - 1, RA, -1)]
    # legs
    prev = rows[0] + [B.V(Vector(p)) for p in CROTCH]; legs = []
    for z in LEG_Z:
        r = interp_list(S["leg"], "z", z, ("c", "w", "f", "b")); r["c"][2] = z
        for k in ("w", "f", "b"): r[k] += EASE
        prev = B.ring(prev, BG["limb_ring"](r, nv=NT + 3)); legs.append(prev)
    # arm
    J = Vector(S["shoulder"]); ang = math.radians(S.get("apose", 45))
    d = Vector((math.sin(ang), 0, -math.cos(ang))); u = Vector((math.cos(ang), 0, math.sin(ang)))
    prev = H; arms = []
    for t in ARM_T:
        r = interp_list(S["arm"], "t", t, ("ru", "ry")); r["t"] = t; r["ru"] += EASE; r["ry"] += EASE
        prev = B.ring(prev, BG["arm_ring"](J, d, u, r, nv=16)); arms.append(prev)
    bm = B.bm
    # ---- seam edge paths (half), stored as position pairs (survive the mirror)
    E = lambda a, b: bm.edges.get((a, b))
    seams = {"zip": [], "seam": []}
    for j in range(1, len(rows) - 1): seams["zip"].append(E(rows[j][0], rows[j + 1][0]))
    for col in (IF, IB):                                   # front / back princess seams, down into the thigh
        for j in range(len(rows) - 1): seams["seam"].append(E(rows[j][col], rows[j + 1][col]))
        seams["seam"] += trace(rows[0][col], rows[1][col], 12, stop=lambda v: v.co.z < 0.575)
    for j in range(RA + HWR, len(rows) - 1): seams["seam"].append(E(rows[j][HC + 2], rows[j + 1][HC + 2]))   # shoulder
    seams["seam"] += [E(H[k], H[(k + 1) % len(H)]) for k in range(len(H))]                         # armhole
    for ring in (legs[LEG_Z.index(.565)], legs[LEG_Z.index(.44)]):                                  # knee panel
        cy = sum((v.co.y for v in ring), 0) / len(ring); n = len(ring)
        for k in range(n):
            a, b = ring[k], ring[(k + 1) % n]
            if a.co.y < cy - 0.004 and b.co.y < cy - 0.004: seams["seam"].append(E(a, b))
    up = legs[LEG_Z.index(.565)]; cy = sum((v.co.y for v in up), 0) / len(up)
    front = [v for v in up if v.co.y < cy - 0.004]
    for v in (min(front, key=lambda v: v.co.x), max(front, key=lambda v: v.co.x)):
        above = min((e.other_vert(v) for e in v.link_edges), key=lambda w: -w.co.z)
        seams["seam"] += trace(v, above, 6, stop=lambda w: w.co.z < 0.445)
    lay = bm.edges.layers.int["seamtag"]
    for code, key in ((1, "zip"), (2, "seam")):
        for e in seams[key]:
            if e: e[lay] = code
    pos = None
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    return bm, pos

def edges_at(bm, pairs):
    kd = KDTree(len(bm.verts))
    for v in bm.verts: kd.insert(v.co, v.index)
    kd.balance(); bm.verts.ensure_lookup_table(); out = set()
    for a, b in pairs:
        for sx in (1, -1):
            pa = Vector((a.x * sx, a.y, a.z)); pb = Vector((b.x * sx, b.y, b.z))
            va = bm.verts[kd.find(pa)[1]]; vb = bm.verts[kd.find(pb)[1]]
            e = bm.edges.get((va, vb))
            if e: out.add(e)
    return list(out)

def clearance(p):
    c = 0.0045
    c += 0.0035 * math.exp(-((p.z - 0.835) / 0.04) ** 2) * (1 if abs(p.x) < 0.07 else 0)   # crotch
    c += 0.0012 * math.exp(-((p.z - 1.40) / 0.06) ** 2)                                    # shoulders
    return c

ENV_Z = (0.82, 1.50, 0.005); ENV_KZ = 0.65; ENV_KT = 0.5; ENV_ZMAX = 1.395

def envelope(tree, off):
    """body radius R(z, theta) from horizontal rays cast out of the torso axis, then a slope-limited
    max (fabric cannot follow a crease steeper than k): bridges under-bust, cleavage, spine groove."""
    z0, z1, dz = ENV_Z; NZ = int(round((z1 - z0) / dz)) + 1; NTH = 91
    R = [[0.0] * NTH for _ in range(NZ)]
    for i in range(NZ):
        z = z0 + i * dz
        for j in range(NTH):
            th = math.radians(2.0 * j); d = Vector((math.sin(th), -math.cos(th), 0))
            hit = tree.ray_cast(Vector((0, 0, z)) + off, d, 0.6)
            R[i][j] = (hit[0] - off).xy.length if hit[0] is not None else -1
            if 1.20 < z < 1.43 and 54 < 2.0 * j < 122: R[i][j] = 0.0      # rays run into the arm here
        good = [r for r in R[i] if r > 0] or [0.1]
        for j in range(NTH):
            if R[i][j] < 0: R[i][j] = min(good)
    E = [row[:] for row in R]
    for j in range(NTH):                                  # vertical cone max
        for i in range(NZ):
            E[i][j] = max(R[k][j] - ENV_KZ * abs(i - k) * dz for k in range(max(0, i - 30), min(NZ, i + 31)))
    F = [row[:] for row in E]
    for i in range(NZ):                                   # around-the-body cone max (arc length ~ r*dtheta)
        for j in range(NTH):
            F[i][j] = max(E[i][k] - ENV_KT * abs(j - k) * math.radians(2.0) * 0.15 for k in range(max(0, j - 20), min(NTH, j + 21)))
    def at(z, thdeg):
        fi = max(0, min(NZ - 1.001, (z - z0) / dz)); fj = max(0, min(NTH - 1.001, abs(thdeg) / 2.0))
        i, j = int(fi), int(fj); a, b = fi - i, fj - j
        return (F[i][j] * (1 - a) * (1 - b) + F[i + 1][j] * a * (1 - b) + F[i][j + 1] * (1 - a) * b + F[i + 1][j + 1] * a * b)
    return at

def fit(bm, tree, off, iters=6):
    def near(p):
        loc, n, _, _ = tree.find_nearest(p + off); return loc - off, n
    for v in bm.verts:
        loc, n = near(v.co); v.co = loc + n * clearance(v.co)
    env = envelope(tree, off); tl = bm.verts.layers.float["theta"]; rl = bm.verts.layers.int["trow"]
    for v in bm.verts:
        if v[rl] and v.co.z <= ENV_ZMAX and not (1.20 < v.co.z < 1.43 and 58 < v[tl] < 116):
            th = math.radians(v[tl]); r = env(v.co.z, v[tl]) + clearance(v.co) + 0.0012
            r0 = v.co.xy.length
            v.co = Vector((math.copysign(1, v.co.x) * math.sin(th) * r if abs(v.co.x) > 1e-5 else 0.0, -math.cos(th) * r, v.co.z))
    for it in range(iters):
        bm.normal_update(); new = {}
        for v in bm.verts:
            nb = [e.other_vert(v).co for e in v.link_edges]
            avg = sum(nb, Vector()) / len(nb); m = avg - v.co
            new[v] = v.co + v.normal * m.dot(v.normal) * 0.55
        for v, p in new.items():
            loc, n = near(p); s = (p - loc).dot(n); c = clearance(p)
            v.co = p + n * (c - s) if s < c else p
            if abs(v.co.x) < 1e-4: v.co.x = 0.0
    for it in range(6):                     # faces must not cut through convex body parts between verts
        push = {}
        for f in bm.faces:
            c = f.calc_center_median(); loc, n = near(c); s = (c - loc).dot(n); need = clearance(c) * 0.8
            if s < need:
                for v in f.verts: push[v] = max(push.get(v, (0, n))[0], need - s), n
        if not push: break
        for v, (dd, n) in push.items():
            v.co += n * dd * 0.7
            if abs(v.co.x) < 1e-4: v.co.x = 0.0

def groove(bm, edges, offset, depth, segs=2):
    """bevel an edge path into a soft V groove (depth<0) or ridge (depth>0). Returns the new faces."""
    orig = [(e.verts[0].co.copy(), e.verts[1].co.copy()) for e in edges]
    res = bmesh.ops.bevel(bm, geom=list(edges), offset=offset, offset_type='OFFSET', segments=segs,
                          profile=0.5, affect='EDGES', clamp_overlap=True)
    bm.normal_update()
    def dist(p):
        best = 9
        for a, b in orig:
            ab = b - a; t = max(0, min(1, (p - a).dot(ab) / max(1e-12, ab.length_squared)))
            best = min(best, (a + ab * t - p).length)
        return best
    mids = [v for v in res["verts"] if dist(v.co) < offset * 0.45]
    for v in mids: v.co += v.normal * depth
    return set(res["faces"])

def collar_and_tab(bm, tree, off, G):
    """stand-up collar (outer, rolled top, inner = real 3 mm thickness) attached to the neck opening."""
    bnd = [e for e in bm.edges if e.is_boundary and e.verts[0].co.z > 1.40]
    vs = {v for e in bnd for v in e.verts}; cy = -0.003
    ang = lambda v: math.atan2(v.co.x, -(v.co.y - cy))
    loop = sorted(vs, key=ang)
    f0 = len(bm.faces)
    def skin(a, z):
        o = Vector((0, cy, z)) + off; dvec = Vector((math.sin(a), -math.cos(a), 0))
        hit = tree.ray_cast(o, dvec, 0.2)
        return (hit[0] - off) if hit[0] is not None else Vector((0, cy, z)) + dvec * 0.055, dvec
    prof = [(0.35, 0.0085), (0.68, 0.0105), (0.90, 0.0118), (1.0, 0.0102), (0.94, 0.0080), (0.60, 0.0074), (0.20, 0.0072)]
    rings = [loop]
    for h, o in prof:
        ring = []
        for v in loop:
            a = ang(v); Hh = 0.034 - 0.006 * math.cos(a)
            z = v.co.z + Hh * h; s, dvec = skin(a, z)
            ring.append(bm.verts.new(s + dvec * (o + 0.004 * h)))
        rings.append(ring)
    n = len(loop)
    for A, Bv in zip(rings, rings[1:]):
        for k in range(n):
            try: bm.faces.new((A[k], A[(k + 1) % n], Bv[(k + 1) % n], Bv[k]))
            except ValueError: pass
    collar = set(bm.faces[f0:] if hasattr(bm.faces, "__getitem__") else [])
    bm.faces.ensure_lookup_table(); collar = {bm.faces[i] for i in range(f0, len(bm.faces))}
    # snap tab across the front of the collar + snap dome; zip slider + pull at the collar base
    f1 = len(bm.faces); top = rings[3]
    P, N = [], []
    for k in range(-6, 7):
        a = math.radians(k * 4.2); z = loop[0].co.z + (0.034 - 0.006 * math.cos(a)) * 0.62
        s, dvec = skin(a, z); P.append(s + dvec * 0.0155); N.append(dvec)
    G["band"](bm, P, N, 0.017, 0.0026, closed=False)
    bm.faces.ensure_lookup_table(); tab = {bm.faces[i] for i in range(f1, len(bm.faces))}
    f2 = len(bm.faces)
    a = math.radians(17); z = loop[0].co.z + (0.034 - 0.006 * math.cos(a)) * 0.62; s, dvec = skin(a, z)
    G["dome"](bm, s + dvec * 0.0172, dvec, 0.0048, 0.0028, seg=10, rings=2)
    z = loop[0].co.z - 0.004; s, dvec = skin(0.0, z + 0.002)
    s = Vector((0, min(v.co.y for v in loop if abs(v.co.x) < 0.01) - 0.0035, z))
    G["tube"](bm, [s + Vector((0, 0, 0.007)), s + Vector((0, -0.0005, -0.007))], 0.0058, sides=4, closed=False, caps=True)
    G["tube"](bm, [s + Vector((0, -0.003, -0.008)), s + Vector((0, -0.004, -0.032))], 0.0042, sides=4, closed=False, caps=True)
    bm.faces.ensure_lookup_table(); metal = {bm.faces[i] for i in range(f2, len(bm.faces))}
    return collar, tab, metal

def build(G, BG, S, body, coll, cx):
    bm, pos = build_half(BG, S)
    bmesh.ops.mirror(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), axis='X', merge_dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    tree, tbm = G["bvh_of"](body); off = Vector((cx, 0, 0))
    fit(bm, tree, off)
    bm.normal_update()
    lay = bm.edges.layers.int["seamtag"]
    fl = bm.faces.layers.int["ftag"]
    for f in groove(bm, [e for e in bm.edges if e[lay] == 1], 0.0042, +0.0014): f[fl] = 1
    for f in groove(bm, [e for e in bm.edges if e[lay] == 2], 0.0026, -0.0011): f[fl] = 2
    collar, tab, metal = collar_and_tab(bm, tree, off, G)
    for f in tab: f[fl] = 4
    for f in metal: f[fl] = 5
    tbm.free()
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f[fl] < 4])
    old = bpy.data.objects.get("outfit_female_01")
    if old: m0 = old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(m0)
    me = bpy.data.meshes.new("outfit_female_01")
    col, mr = {}, {}
    bm.faces.index_update(); bm.faces.ensure_lookup_table()
    for f in bm.faces:
        i = f.index
        if f[fl] == 5: col[i], mr[i] = SILVER, SILVERMR
        elif f[fl] == 1: col[i], mr[i] = ZIP, ZIPMR
        elif f[fl] == 2: col[i], mr[i] = NAVY_SEAM, (0, 0.5, 0.2)
        else: col[i], mr[i] = NAVY, LEATHER
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new("outfit_female_01", me); coll.objects.link(ob); ob.location = off
    me.materials.append(G["attr_material"]("gear_body"))
    G["set_attr"](me, "Col", col); G["set_attr"](me, "MR", mr)
    return ob

NS = dict(build=build)
