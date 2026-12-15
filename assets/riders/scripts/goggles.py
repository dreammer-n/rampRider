"""goggles_01: two grey rubber cups (back edge ray-cast onto the face), bezel, domed dark lenses,
nose bridge, side clips and a black strap around helmet_retro_01 at goggle height."""
import bpy, bmesh, math
from mathutils import Vector, Matrix

ZC = 1.614; XC = 0.0385; W, H = 0.0355, 0.0255; NPT = 20; YAW = 17.0; DEPTH = 0.019; SE = 2.5

def outline(cx, sgn):
    pts = []
    for k in range(NPT):
        a = 2 * math.pi * k / NPT
        x = W * math.copysign(abs(math.cos(a)) ** (2 / SE), math.cos(a))
        z = H * math.copysign(abs(math.sin(a)) ** (2 / SE), math.sin(a))
        z -= 0.004 * max(0.0, -math.cos(a) * sgn) * (1 if z < 0 else 0.3)   # deeper toward the nose side bottom
        pts.append(Vector((x, 0, z)))
    R = Matrix.Rotation(math.radians(-YAW * sgn), 3, 'Z')
    return [Vector((cx, 0, ZC)) + R @ p for p in pts], R

def build(G, BG, H_mod, body, coll, origin, cx):
    tree, tbm = G["bvh_of"](body); off = Vector((cx, 0, 0))
    bm = bmesh.new(); lens_faces = []; lens_bm = bmesh.new()
    clip_pts = []
    for sgn in (1, -1):
        base, R = outline(XC * sgn, sgn); fwd = R @ Vector((0, -1, 0))
        back = []
        for p in base:
            hit = tree.ray_cast(p + off + Vector((0, -0.3, 0)), Vector((0, 1, 0)))
            q = (hit[0] - off) if hit[0] is not None else p + Vector((0, -0.10, 0))
            back.append(q + Vector((0, -0.0025, 0)))
        ymin = min(q.y for q in back); c = Vector((XC * sgn, 0, ZC))
        front_c = Vector((c.x, ymin - DEPTH, c.z))
        def onplane(p, s, dy=0.0):
            v = p - c; return front_c + (v * s) + fwd * dy
        mid = [onplane(p, 1.04, 0.009) for p in base]
        for i, q in enumerate(mid): mid[i] = Vector((q.x, 0.5 * (back[i].y + front_c.y) - 0.002, q.z))
        fo = [onplane(p, 0.97) for p in base]; fi = [onplane(p, 0.84, 0.0015) for p in base]
        rings = [[bm.verts.new(p) for p in R_] for R_ in (back, mid, fo, fi)]
        for a, b in zip(rings, rings[1:]):
            for k in range(NPT): bm.faces.new((a[k], a[(k + 1) % NPT], b[(k + 1) % NPT], b[k]))
        # lens: separate bmesh (glass material) domed 4 mm
        lr = [lens_bm.verts.new(p + fwd * -0.001) for p in fi]
        for k in range(NPT): pass
        BG["cap_grid"](_B(lens_bm), lr[2:] + lr[:2], fwd, 0.004)
        clip_pts.append((Vector((c.x + sgn * (W + 0.006) * math.cos(math.radians(YAW)), front_c.y + 0.010 + sgn * 0.0, c.z)), sgn))
    # nose bridge
    yb = min(v.co.y for v in bm.verts) + DEPTH * 0.55
    bridge = [Vector((x, yb + 0.004 * (1 - (x / 0.012) ** 2), ZC + 0.006 - 0.002 * (x / 0.012) ** 2)) for x in (0.013, 0.0065, 0.0, -0.0065, -0.013)]
    G["tube"](bm, bridge, 0.0042, sides=6, closed=False, caps=True)
    nframe = len(bm.faces)
    # side clips (black)
    for p, sgn in clip_pts:
        seg = [p + Vector((-sgn * 0.006, 0.000, 0)), p + Vector((sgn * 0.004, 0.006, 0)), p + Vector((sgn * 0.010, 0.014, 0))]
        G["tube"](bm, seg, 0.0075, sides=4, closed=False, caps=True)
    nclip = len(bm.faces)
    # strap around the helmet shell at goggle height
    P, N = [], []
    zc = ZC + 0.002
    for k in range(0, 61):
        u = 72 + (360 - 144) * k / 60
        th = H_mod["th_end"](0) if False else (90 + math.degrees((H_mod["C"].z - zc) / H_mod["RZ"]) if zc < H_mod["C"].z else math.degrees(math.acos((zc - H_mod["C"].z) / H_mod["RZ"])))
        p = H_mod["surf"](u, th); n = Vector((p.x, p.y - H_mod["C"].y, 0)).normalized()
        P.append(p + n * 0.0035); N.append(n)
    # lead-ins from the clips to the shell
    a0 = clip_pts[0][0] + Vector((0.012, 0.018, 0)); a1 = clip_pts[1][0] + Vector((-0.012, 0.018, 0))
    P = [a0] + P + [a1]; N = [Vector((1, -0.3, 0)).normalized()] + N + [Vector((-1, -0.3, 0)).normalized()]
    G["band"](bm, P, N, 0.022, 0.0022, closed=False)
    tbm.free()
    # merge lens into the same object with material 2 (glass)
    nl0 = len(bm.faces); lens_me = bpy.data.meshes.new("_lens"); lens_bm.to_mesh(lens_me); lens_bm.free()
    bm.from_mesh(lens_me); bpy.data.meshes.remove(lens_me)
    mats = (G["attr_material"]("gear_body"), G["glass_material"]("gear_glass"))
    ob = G["finish"](bm, "goggles_01", coll, mats=mats)
    me = ob.data; col = {}; mr = {}
    for p in me.polygons:
        i = p.index
        if i < nframe: p.material_index = 0; col[i] = (0.20, 0.205, 0.21); mr[i] = (0.6, 0.38, 0.3)
        elif i < nclip: p.material_index = 0; col[i] = (0.02, 0.02, 0.02); mr[i] = (0, 0.4, 0.2)
        elif i < nl0: p.material_index = 0; col[i] = (0.015, 0.015, 0.015); mr[i] = (0, 0.7, 0)
        else: p.material_index = 1; col[i] = (0.05, 0.06, 0.07); mr[i] = (0, 0.04, 1)
    G["set_attr"](me, "Col", col); G["set_attr"](me, "MR", mr)
    o = Vector(origin); me.transform(Matrix.Translation(-o)); ob.location = o + off
    return ob

class _B:
    def __init__(s, bm): s.bm = bm
    def V(s, p): return s.bm.verts.new(p)
    def quad(s, *v):
        try: s.bm.faces.new(v)
        except ValueError: pass

NS = dict(build=build)
