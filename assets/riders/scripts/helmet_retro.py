"""helmet_retro_01: open-face cream shell, short peak, navy stripe (paint shader), rubber edge trim,
side snaps, leather chin strap with D-ring. Built in female body space, origin = head bone head."""
import bpy, bmesh, math
from mathutils import Vector

C = Vector((0.0, 0.002, 1.630)); RX, RYF, RYB, RZ = 0.108, 0.117, 0.113, 0.125
RIM = [(0, 1.657), (30, 1.651), (55, 1.628), (75, 1.580), (95, 1.548), (125, 1.553), (155, 1.564), (180, 1.568)]
NU = 32; ROWF = [0, .13, .26, .39, .52, .65, .77, .87, .94, 1.0]; TH0 = 20.0; THICK = 0.010

def rim_z(u):
    u = abs(((u + 180) % 360) - 180)
    for (a, za), (b, zb) in zip(RIM, RIM[1:]):
        if a <= u <= b:
            t = (u - a) / (b - a); t = t * t * (3 - 2 * t); return za + (zb - za) * t
    return RIM[-1][1]

def surf(u, th):
    ur = math.radians(u); cu = math.cos(ur)
    ry = RYF * (1 + cu) / 2 + RYB * (1 - cu) / 2
    if th <= 90:
        z = C.z + RZ * math.cos(math.radians(th)); s = math.sin(math.radians(th))
    else:
        z = C.z - RZ * math.radians(th - 90); s = 1 - 0.20 * ((C.z - z) / 0.10) ** 2
    return Vector((RX * s * math.sin(ur), C.y - ry * s * cu, z))

def th_end(u):
    zr = rim_z(u)
    if zr >= C.z: return math.degrees(math.acos(max(-1, min(1, (zr - C.z) / RZ))))
    return 90 + math.degrees((C.z - zr) / RZ)

class _B:
    def __init__(s, bm): s.bm = bm
    def V(s, p): return s.bm.verts.new(p)
    def quad(s, *v):
        try: s.bm.faces.new(v)
        except ValueError: pass

def build(G, BG, body, coll, origin, cx):
    bm = bmesh.new(); rows = []
    for k, f in enumerate(ROWF):
        row = []
        for i in range(NU):
            u = 360.0 * i / NU; te = th_end(u); th = TH0 + (te - TH0) * f
            p = surf(u, th)
            pk = max(0.0, math.cos(math.radians(min(90.0, abs(((u + 180) % 360) - 180) / 60 * 90)))) ** 1.5
            if k == len(ROWF) - 1: p += Vector((math.sin(math.radians(u)), -math.cos(math.radians(u)), 0)) * 0.017 * pk + Vector((0, 0, 0.005 * pk))
            if k == len(ROWF) - 2: p += Vector((math.sin(math.radians(u)), -math.cos(math.radians(u)), 0)) * 0.007 * pk
            row.append(bm.verts.new(p))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(NU): bm.faces.new((a[i], b[i], b[(i + 1) % NU], a[(i + 1) % NU]))
    # top cap: 32-ring -> 8x8 Coons grid; ring order must start at a grid corner
    ring = rows[0][-4:] + rows[0][:-4]
    nv0 = len(bm.verts); BG["cap_grid"](_B(bm), ring, Vector((0, 0, 1)), 0.0)
    for v in list(bm.verts)[nv0:]:
        d = v.co - C; cu = -d.y / max(1e-6, d.xy.length); ry = RYF * (1 + cu) / 2 + RYB * (1 - cu) / 2
        lam = math.sqrt((d.x / RX) ** 2 + (d.y / ry) ** 2 + (d.z / RZ) ** 2); v.co = C + d / lam
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    top = max(bm.faces, key=lambda f: f.calc_center_median().z)
    if top.normal.z < 0:
        for f in bm.faces: f.normal_flip()
    bm.normal_update()
    rim = [(v.co.copy(), Vector((v.co.x, v.co.y - C.y, 0)).normalized()) for v in rows[-1]]
    # snaps: 2 per side on the shell
    snaps = []
    for u, th in ((76, 84), (104, 103)):
        for sx in (1, -1):
            uu = u if sx > 0 else -u
            p = surf(uu, th); n = (surf(uu, th + 1) - surf(uu, th - 1)).cross(surf(uu + 1, th) - surf(uu - 1, th)).normalized()
            if n.dot(p - C) < 0: n = -n
            snaps.append((p, n))
    shell_faces = len(bm.faces)
    me = bpy.data.meshes.new("tmp"); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.get("helmet_retro_01")
    if ob: m0 = ob.data; bpy.data.objects.remove(ob); bpy.data.meshes.remove(m0)
    ob = bpy.data.objects.new("helmet_retro_01", me); coll.objects.link(ob)
    for p in me.polygons: p.use_smooth = True
    me.materials.append(paint_material()); me.materials.append(G["attr_material"]("gear_body"))
    so = ob.modifiers.new("Solidify", 'SOLIDIFY'); so.thickness = THICK; so.offset = -1; so.use_rim = True
    so.use_even_offset = True; so.material_offset = 1; so.material_offset_rim = 1
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True); bpy.ops.object.modifier_apply(modifier=so.name)
    # extra parts into a second bmesh, then join
    bm = bmesh.new(); bm.from_mesh(ob.data); nbase = len(bm.faces)
    pts = [p - n * (THICK * 0.5) for p, n in rim]
    nr = [n for _, n in rim]
    pts = catmull(pts + pts[:3], 2)[:2 * len(rim)]
    nrm = []
    for j in range(len(pts)):
        a = nr[(j // 2) % len(nr)]; b = nr[(j // 2 + 1) % len(nr)]; nrm.append((a if j % 2 == 0 else (a + b)).normalized())
    F = []
    for j in range(len(pts)):
        T = (pts[(j + 1) % len(pts)] - pts[j - 1]).normalized(); Nn = (nrm[j] - T * nrm[j].dot(T)).normalized(); F.append((T, Nn, T.cross(Nn).normalized()))
    G["tube"](bm, pts, 0.0062, sides=8, closed=True, frames_in=F)
    ntrim = len(bm.faces)
    for p, n in snaps: G["dome"](bm, p + n * 0.0005, n, 0.0058, 0.0032, seg=8, rings=1)
    nsnap = len(bm.faces)
    # chin strap following the jaw (snapped to the body surface)
    tree, tbm = G["bvh_of"](body)
    keys = [Vector(k) for k in ((0.093, 0.020, 1.590), (0.088, 0.000, 1.558), (0.076, -0.028, 1.534),
                                (0.054, -0.050, 1.514), (0.027, -0.063, 1.503), (0.0, -0.067, 1.500))]
    keys = keys + [Vector((-k.x, k.y, k.z)) for k in reversed(keys[:-1])]
    path = catmull(keys, 6)
    P, N = [], []
    for p in path:
        q, n = G["snap"](tree, p + Vector((cx, 0, 0)), 0.0045); P.append(q - Vector((cx, 0, 0))); N.append(n)
    W = [0.030 if (abs(p.z - 1.585) < 0.03 and abs(p.x) > 0.08) else 0.019 for p in P]
    G["band"](bm, P, N, W, 0.0032, closed=False)
    nstrap = len(bm.faces)
    # D-ring buckle on the left strap
    i = len(P) // 4; T = (P[i + 1] - P[i - 1]).normalized(); c = P[i] + N[i] * 0.004
    ringpts = [c + (T * math.cos(a) * 0.010 + N[i].cross(T) * math.sin(a) * 0.012) for a in [2 * math.pi * k / 10 for k in range(10)]]
    G["tube"](bm, ringpts, 0.0016, sides=4, closed=True)
    tbm.free()
    bm.to_mesh(ob.data); bm.free()
    me = ob.data
    for p in me.polygons:
        if p.index >= nbase: p.material_index = 1; p.use_smooth = True
    col = {}; mr = {}
    for p in me.polygons:
        i = p.index
        if i < nbase and p.material_index == 1: col[i] = (0.055, 0.040, 0.034); mr[i] = (0, 0.85, 0)   # suede liner
        elif nbase <= i < ntrim: col[i] = (0.018, 0.018, 0.018); mr[i] = (0, 0.55, 0)                 # rubber trim
        elif ntrim <= i < nsnap: col[i] = (0.80, 0.78, 0.74); mr[i] = (1, 0.25, 0)                     # chrome snaps
        elif nsnap <= i < nstrap: col[i] = (0.022, 0.020, 0.019); mr[i] = (0, 0.48, 0.15)              # leather strap
        elif i >= nstrap: col[i] = (0.75, 0.73, 0.70); mr[i] = (1, 0.3, 0)                             # D-ring
        else: col[i] = (0.8, 0.8, 0.8); mr[i] = (0, 0.4, 0)
    G["set_attr"](me, "Col", col); G["set_attr"](me, "MR", mr)
    # origin at the head bone head, then place over the character
    off = Vector(origin)
    me.transform(__import__("mathutils").Matrix.Translation(-off))
    ob.location = off + Vector((cx, 0, 0))
    return ob

def catmull(keys, sub):
    out = []
    for i in range(len(keys) - 1):
        p0 = keys[max(0, i - 1)]; p1 = keys[i]; p2 = keys[i + 1]; p3 = keys[min(len(keys) - 1, i + 2)]
        for s in range(sub):
            t = s / sub
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(keys[-1]); return out

def paint_material():
    """shell paint: cream with a navy centre stripe (object-space x), clearcoat. Recolourable slot."""
    m = bpy.data.materials.get("helmet_paint") or bpy.data.materials.new("helmet_paint")
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tc = nt.nodes.new("ShaderNodeTexCoord"); sx = nt.nodes.new("ShaderNodeSeparateXYZ")
    ab = nt.nodes.new("ShaderNodeMath"); ab.operation = 'ABSOLUTE'
    st = nt.nodes.new("ShaderNodeMapRange"); st.inputs[1].default_value = 0.0155; st.inputs[2].default_value = 0.0175
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = 'RGBA'
    mx.inputs[6].default_value = (0.030, 0.055, 0.150, 1); mx.inputs[7].default_value = (0.86, 0.80, 0.66, 1)
    nt.links.new(tc.outputs["Object"], sx.inputs[0]); nt.links.new(sx.outputs[0], ab.inputs[0])
    nt.links.new(ab.outputs[0], st.inputs[0]); nt.links.new(st.outputs[0], mx.inputs[0])
    nt.links.new(mx.outputs[2], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.32; bs.inputs["Coat Weight"].default_value = 0.6
    bs.inputs["Coat Roughness"].default_value = 0.08
    nt.links.new(bs.outputs[0], out.inputs[0]); return m

NS = dict(build=build)
