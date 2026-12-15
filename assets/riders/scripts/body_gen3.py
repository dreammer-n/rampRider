"""Ramp Rider base-body generator v3 (half body + Mirror).
Torso half-rings (NT+1 verts), 12-vert arms with a socket hole, 16-vert legs,
procedural feet (heel/ankle/arch/ball/toes, optional heel pitch) and hands
(palm + 4 fingers + thumb, half grip). All quads.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix

# ---------------------------------------------------------------- helpers
def se(v, n): return math.copysign(abs(v) ** (2.0 / n), v)
def gs(dx, w): return math.exp(-(dx / w) ** 2)
def adiff(a, b): return (a - b + 180.0) % 360.0 - 180.0
def bumpsum(deg, bumps):
    s = 0.0
    for b in bumps or []:
        s += b[1] * gs(adiff(deg, b[0]), b[2] if len(b) > 2 else 45.0)
    return s

def match_perm(A, Bp):
    """offset/direction so that Bp[(o+dr*k)%n] ~ A[k] (shape-normalised)."""
    n = len(A); ca = sum(A, Vector()) / n; cb = sum(Bp, Vector()) / n
    a = [(p - ca).normalized() for p in A]; b = [(p - cb).normalized() for p in Bp]
    best = None
    for dr in (1, -1):
        for o in range(n):
            c = sum((a[k] - b[(o + dr * k) % n]).length_squared for k in range(n))
            if best is None or c < best[0]: best = (c, dr, o)
    return best[1], best[2]

class Bld:
    def __init__(s): s.bm = bmesh.new()
    def V(s, p): return s.bm.verts.new(p)
    def quad(s, *vs):
        try: s.bm.faces.new(vs)
        except ValueError: pass
    def bridge(s, A, B, skip=()):
        n = len(A)
        for k in range(n):
            if k in skip: continue
            s.quad(A[k], A[(k + 1) % n], B[(k + 1) % n], B[k])
    def ring(s, prev, pts, skip=()):
        """new ring keeps its own order; prev is re-indexed to match."""
        n = len(prev); dr, o = match_perm([v.co for v in prev], pts)
        p2 = [prev[(dr * (j - o)) % n] for j in range(n)]
        cur = [s.V(p) for p in pts]; s.bridge(p2, cur, skip); return cur

# ---------------------------------------------------------------- rings
def theta_list(NT, k):
    return [180.0 * (i / NT - k * math.sin(2 * math.pi * i / NT) / (2 * math.pi)) for i in range(NT + 1)]

def ellipsoid_push(p, BU):
    """Soft union of the surface point p with a breast ellipsoid.
    Rays are cast horizontally from the ellipsoid's own vertical axis (which lies inside the
    chest), so every slice gives exactly one hit and the result is continuous (no cliffs)."""
    c = BU["c"]; rx, ry = BU["r"][0], BU["r"][1]; k = BU.get("k", 0.012)
    rz = BU["rz_up"] if p.z > c[2] else BU["rz_dn"]
    fz = (p.z - c[2]) / rz
    if abs(fz) >= 1.0: return p
    s = math.sqrt(1.0 - fz * fz); ax, ay = rx * s, ry * s
    dx, dy = p.x - c[0], p.y - c[1]; r0 = math.hypot(dx, dy)
    if r0 < 1e-9: return p
    ux, uy = dx / r0, dy / r0
    t = 1.0 / math.sqrt((ux / ax) ** 2 + (uy / ay) ** 2)
    r = 0.5 * (r0 + t + math.sqrt((r0 - t) ** 2 + k * k))   # smooth max
    r -= 0.5 * k * math.exp(-((r0 - t) / k) ** 2) * 0.0
    return Vector((c[0] + ux * r, c[1] + uy * r, p.z))

def torso_ring(r, TH, BU=None):
    z, w, f, b = r["z"], r["w"], r["f"], r["b"]; n = r.get("n", 2.2); yc = r.get("yc", 0.0)
    pts = []
    for deg in TH:
        th = math.radians(deg); s, c = math.sin(th), math.cos(th)
        x = w * se(s, n); y = yc + (-f * se(c, n) if c > 0 else -b * se(c, n))
        y -= r.get("bust", 0.0) * gs(deg - r.get("bust_at", 40), r.get("bust_w", 20))
        y += r.get("glute", 0.0) * gs(deg - 145, 22)
        la = r.get("lat", 0.0); x += la * gs(deg - 115, 24); y += 0.4 * la * gs(deg - 115, 24)
        x += r.get("side", 0.0) * gs(deg - 90, 25)
        y -= r.get("spine", 0.0) * gs(deg - 180, 14)
        y += r.get("sternum", 0.0) * gs(deg, 10)
        p = Vector((x, y, z))
        if BU and 0.0 < deg < 100.0: p = ellipsoid_push(p, BU)
        pts.append(p)
    return pts

def limb_ring(r, nv=16):
    c = Vector(r["c"]); a = math.radians(r.get("alpha", 0.0))
    front = Vector((0, -math.cos(a), math.sin(a))); side = Vector((1, 0, 0)); n = r.get("n", 2.2)
    pts = []
    for k in range(nv):
        deg = 360.0 * k / nv; ph = math.radians(deg); s, co = math.sin(ph), math.cos(ph)
        x = r["w"] * se(s, n); yf = (r["f"] * se(co, n) if co > 0 else r["b"] * se(co, n))
        off = side * x + front * yf
        off = off + off.normalized() * bumpsum(deg, r.get("bumps"))
        pts.append(c + off)
    return pts

def arm_ring(J, d, u, r, nv=12):
    Y = Vector((0, 1, 0)); c = J + d * r["t"] + u * r.get("cu", 0.0) + Y * r.get("cy", 0.0); n = r.get("n", 2.0)
    pts = []
    for k in range(nv):
        deg = 360.0 * k / nv; p = math.radians(deg)
        off = Y * (-r["ry"] * se(math.cos(p), n)) + u * (r["ru"] * se(math.sin(p), n))
        off = off + off.normalized() * bumpsum(deg, r.get("bumps"))
        pts.append(c + off)
    return pts

# ---------------------------------------------------------------- caps
def cap_grid(B, ring, push_dir, push):
    n = len(ring); m = n // 4
    order = [(0, c) for c in range(m + 1)] + [(r, m) for r in range(1, m + 1)] + \
            [(m, c) for c in range(m - 1, -1, -1)] + [(r, 0) for r in range(m - 1, 0, -1)]
    G = {rc: ring[k] for k, rc in enumerate(order)}
    P = {rc: v.co.copy() for rc, v in G.items()}
    for r in range(1, m):
        for c in range(1, m):
            u = c / m; v = r / m
            p = (P[(0, c)] * (1 - v) + P[(m, c)] * v) + (P[(r, 0)] * (1 - u) + P[(r, m)] * u) - \
                ((P[(0, 0)] * (1 - u) + P[(0, m)] * u) * (1 - v) + (P[(m, 0)] * (1 - u) + P[(m, m)] * u) * v)
            dome = math.sin(math.pi * u) * math.sin(math.pi * v)
            G[(r, c)] = B.V(p + push_dir * push * dome ** 0.6)
    for r in range(m):
        for c in range(m): B.quad(G[(r, c)], G[(r, c + 1)], G[(r + 1, c + 1)], G[(r + 1, c)])

def head_cap(B, top, zt, C=3):
    R = len(top) - 1 - 2 * C
    G = {}
    for c in range(C + 1): G[(0, c)] = top[c]
    for r in range(1, R): G[(r, C)] = top[C + r]
    for c in range(C, -1, -1): G[(R, c)] = top[C + R + (C - c)]
    def P(r, c):
        if c < 0: q = G[(r, -c)].co; return Vector((-q.x, q.y, q.z))
        return G[(r, c)].co
    zr = sum(v.co.z for v in top) / len(top)
    for r in range(1, R):
        for c in range(0, C):
            u = (c + C) / (2 * C); v = r / R
            p = (P(0, c) * (1 - v) + P(R, c) * v) + (P(r, -C) * (1 - u) + P(r, C) * u) - \
                ((P(0, -C) * (1 - u) + P(0, C) * u) * (1 - v) + (P(R, -C) * (1 - u) + P(R, C) * u) * v)
            dome = math.sin(math.pi * u) * math.sin(math.pi * v)
            p.z = zr + (zt - zr) * dome ** 0.5
            G[(r, c)] = B.V(p)
    for r in range(R):
        for c in range(C): B.quad(G[(r, c)], G[(r, c + 1)], G[(r + 1, c + 1)], G[(r + 1, c)])

# ---------------------------------------------------------------- foot
# (alpha, dx, dy, dz, w, f, b, bumps) for a 26 cm foot; y<0 is forward, dz above sole
FOOT_T = [
    (0,  0.000,  0.000, 0.125, .034, .032, .023, [[180, -.002, 30]]),
    (0,  0.000,  0.006, 0.095, .037, .030, .025, [[90, .006, 28], [270, .007, 28], [180, -.002, 25]]),
    (18, 0.000,  0.012, 0.068, .036, .039, .047, [[90, .003, 30], [270, .004, 30]]),
    (38, 0.000,  0.010, 0.050, .037, .036, .062, []),
    (60, 0.001, -0.020, 0.040, .040, .038, .046, []),
    (76, 0.002, -0.058, 0.034, .044, .038, .034, [[225, -.009, 32]]),
    (85, 0.003, -0.094, 0.029, .047, .032, .028, [[225, -.007, 32]]),
    (90, 0.004, -0.132, 0.026, .050, .027, .023, [[270, .002, 30]]),
    (90, 0.004, -0.166, 0.022, .049, .023, .019, [[290, .003, 30]]),
    (90, 0.001, -0.196, 0.020, .044, .020, .017, [[300, .004, 35]]),
]
def foot_rings(F, target_xy):
    L = F["length"] / 0.26; ws = F.get("wscale", 1.0); z0 = F["z0"]; pitch = math.radians(F.get("pitch", 0.0))
    ball_y = -0.132 * L
    out = []
    for (al, dx, dy, dz, w, f, b, bumps) in FOOT_T:
        c = Vector((dx, dy * L, dz * L))
        a = al
        if pitch:
            wgt = 1.0 if dy * L > ball_y + 0.03 * L else max(0.0, (dy * L - ball_y) / (0.03 * L))
            th = pitch * wgt; vy = c.y - ball_y; vz = c.z
            c.y = ball_y + vy * math.cos(th) - vz * math.sin(th); c.z = vy * math.sin(th) + vz * math.cos(th)
            if al > 0: a = al - math.degrees(th) * (0.6 if al < 30 else 1.0)
        hb = F.get("heel", 1.0) if 10 < al < 50 else 1.0
        out.append(dict(c=[c.x, c.y, c.z + z0], alpha=a, w=w * L * ws, f=f * L * ws, b=b * L * ws * hb, n=(2.7 if al >= 50 else 2.2),
                        bumps=[[bb[0], bb[1] * L * ws, bb[2]] for bb in bumps]))
    sx = target_xy[0] - out[0]["c"][0]; sy = target_xy[1] - out[0]["c"][1]
    for r in out: r["c"][0] += sx; r["c"][1] += sy
    return out

# ---------------------------------------------------------------- hand
HEX = [(-0.5, 0.87), (0.5, 0.87), (1, 0), (0.5, -0.87), (-0.5, -0.87), (-1, 0)]
def palm_ring(c, a, u, Y, hw, ht, ka=(0, 0, 0, 0, 0), heel=1.0):
    ys = [-0.92, -0.44, 0.04, 0.50, 0.88]; ud = [0.70, 0.95, 1.0, 0.95, 0.70]; up = [0.66, 0.92, 0.98, 0.92, 0.70]
    pts = [c + Y * (-hw * 1.04) + a * ka[0]]
    for i in range(5): pts.append(c + Y * (ys[i] * hw) + u * (ud[i] * ht) + a * ka[i])
    pts.append(c + Y * (hw * 0.98) + a * ka[4])
    for i in range(4, -1, -1): pts.append(c + Y * (ys[i] * hw) - u * (up[i] * ht * heel) + a * ka[i])
    return pts

def digit(B, base, pos, A, D, plan, rw, rd):
    prev = base
    for op, val in plan:
        if op == "rot":
            k = D.cross(A).normalized(); M = Matrix.Rotation(math.radians(val), 3, k)
            A = (M @ A).normalized(); D = (M @ D).normalized()
        elif op == "mv":
            pos = pos + A * val
        elif op == "ring":
            lat = D.cross(A).normalized()
            prev = B.ring(prev, [pos + lat * (x * rw * val) + D * (y * rd * val) for x, y in HEX])
    tip = B.V(pos + A * rw * 0.8 - D * rd * 0.15)
    r = prev
    B.quad(r[0], r[1], r[2], tip); B.quad(r[2], r[3], r[4], tip); B.quad(r[4], r[5], r[0], tip)

def finger_plan(L, bends, sc):
    b0, b1, b2 = bends; L1, L2, L3 = L
    return [("rot", b0 / 2), ("mv", .007 * sc), ("ring", 1.02), ("rot", b0 / 2), ("mv", .008 * sc), ("ring", .97),
            ("mv", L1 - .022 * sc), ("ring", .92), ("rot", b1 / 2), ("mv", .007 * sc), ("ring", .95),
            ("rot", b1 / 2), ("mv", .007 * sc), ("ring", .90), ("mv", L2 - .019 * sc), ("ring", .86),
            ("rot", b2 / 2), ("mv", .005 * sc), ("ring", .87), ("rot", b2 / 2), ("mv", .006 * sc), ("ring", .82),
            ("mv", L3 - .017 * sc), ("ring", .74)]

def build_hand(B, wrist, W, a, u, H):
    Y = u.cross(a).normalized(); sc = H.get("scale", 1.0)
    Lp, hw, ht = H["palm"], H["hw"], H["ht"]
    R1 = B.ring(wrist, palm_ring(W + a * Lp * 0.26, a, u, Y, hw * 0.93, ht * 1.08, heel=1.12))
    R2pts = palm_ring(W + a * Lp * 0.58, a, u, Y, hw * 1.0, ht * 1.0)
    R2 = [B.V(p) for p in R2pts]; B.bridge(R1, R2, skip={11, 0})
    ka = [x * sc for x in (0.0, 0.004, 0.002, -0.004, -0.013)]
    R3 = B.ring(R2, palm_ring(W + a * Lp, a, u, Y, hw * 0.98, ht * 0.9, ka=ka))
    top = R3[1:6]; bot = [R3[11], R3[10], R3[9], R3[8], R3[7]]
    mid = [R3[0]] + [B.V((top[i].co + bot[i].co) / 2 + a * 0.004 * sc) for i in (1, 2, 3)] + [R3[6]]
    for j, F in enumerate(H["fingers"]):
        base = [top[j], top[j + 1], mid[j + 1], bot[j + 1], bot[j], mid[j]]
        c = sum((v.co for v in base), Vector()) / 6
        A = a.copy(); D = u.copy()
        spl = math.radians(F.get("splay", 0.0)); A = (Matrix.Rotation(spl, 3, D) @ A).normalized()
        digit(B, base, c, A, D, finger_plan(F["L"], F["b"], sc), F["r"][0], F["r"][1])
    T = H["thumb"]
    tb = [R1[11], R1[0], R1[1], R2[1], R2[0], R2[11]]
    c = sum((v.co for v in tb), Vector()) / 6
    At = (a * T["dir"][0] - Y * T["dir"][1] - u * T["dir"][2]).normalized()
    Dr = (u * T["dor"][0] - Y * T["dor"][1]); Dt = (Dr - At * Dr.dot(At)).normalized()
    L0, L1, L2 = T["L"]; b0, b1, b2 = T["b"]
    plan = [("mv", .010 * sc), ("ring", 1.30), ("mv", L0 - .010 * sc), ("ring", 1.12), ("rot", b0 / 2), ("mv", .006 * sc),
            ("ring", 1.05), ("rot", b0 / 2), ("mv", .007 * sc), ("ring", 1.0), ("mv", L1 - .020 * sc), ("ring", .93),
            ("rot", b1 / 2), ("mv", .006 * sc), ("ring", .95), ("rot", b1 / 2), ("mv", .007 * sc), ("ring", .9),
            ("rot", b2), ("mv", L2 - .016 * sc), ("ring", .78)]
    digit(B, tb, c, At, Dt, plan, T["r"][0], T["r"][1])

# ---------------------------------------------------------------- body
def build_half(name, S):
    B = Bld()
    TH = theta_list(S.get("NT", 13), S.get("thk", 0.3)); NT = len(TH) - 1
    rows = [[B.V(p) for p in torso_ring(r, TH, S.get("bust"))] for r in S["torso"]]
    ra = S["arm_row"]; hc = (NT - 3) // 2
    hole = {(j, i) for j in range(ra, ra + 3) for i in range(hc, hc + 3)}
    for j in range(len(rows) - 1):
        for i in range(NT):
            if (j, i) in hole: continue
            B.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i])
    for j in (ra + 1, ra + 2):
        for i in (hc + 1, hc + 2): B.bm.verts.remove(rows[j][i])
    H = [rows[ra][i] for i in range(hc, hc + 4)] + [rows[j][hc + 3] for j in (ra + 1, ra + 2)] + \
        [rows[ra + 3][i] for i in range(hc + 3, hc - 1, -1)] + [rows[j][hc] for j in (ra + 2, ra + 1)]
    head_cap(B, rows[-1], S["head_top"], S.get("headC", 3))
    # legs + feet
    prev = rows[0] + [B.V(p) for p in S["crotch"]]
    for r in S["leg"]: prev = B.ring(prev, limb_ring(r))
    fr = foot_rings(S["foot"], S["leg"][-1]["c"][:2])
    for r in fr: prev = B.ring(prev, limb_ring(r))
    al = math.radians(fr[-1]["alpha"])
    cap_grid(B, prev, Vector((0, -math.sin(al), -math.cos(al))), S["foot"].get("cap", 0.011))
    # arm + hand
    J = Vector(S["shoulder"]); ang = math.radians(S.get("apose", 45))
    d = Vector((math.sin(ang), 0, -math.cos(ang))); u = Vector((math.cos(ang), 0, math.sin(ang)))
    prev = H
    for r in S["arm"]: prev = B.ring(prev, arm_ring(J, d, u, r))
    build_hand(B, prev, J + d * S["arm"][-1]["t"], d, u, S["hand"])
    bm = B.bm
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    return me

def make_body(name, cx, S, coll, subsurf=2):
    old = bpy.data.objects.get(name)
    if old: m = old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(m)
    me = build_half(name, S); o = bpy.data.objects.new(name, me); coll.objects.link(o); o.location.x = cx
    mi = o.modifiers.new("Mirror", 'MIRROR'); mi.use_clip = True; mi.use_mirror_merge = True; mi.merge_threshold = 1e-4
    ss = o.modifiers.new("Subsurf", 'SUBSURF'); ss.levels = subsurf; ss.render_levels = subsurf
    mat = bpy.data.materials.get("clay")
    if mat: me.materials.append(mat)
    return o

NS = dict(make_body=make_body, build_half=build_half, foot_rings=foot_rings)
