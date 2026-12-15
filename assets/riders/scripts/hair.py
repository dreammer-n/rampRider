"""hair_female_01 (chin-length bob, side-swept fringe) + hair_female_helmet (only what shows under
helmet_retro_01). Surface = rays cast from inside the skull onto the head + per-direction volume."""
import bpy, bmesh, math
from mathutils import Vector, Matrix

CH = Vector((0.0, 0.004, 1.628))
NU = 40
# tip height by azimuth u (0 = front, + = character's left). Fringe in front, face frame at ~55 deg.
TIPS = [(-180, 1.552), (-120, 1.548), (-80, 1.546), (-62, 1.552), (-54, 1.600), (-45, 1.640), (-20, 1.647),
        (0, 1.650), (20, 1.655), (45, 1.660), (54, 1.612), (62, 1.556), (80, 1.546), (120, 1.548), (180, 1.552)]

def tip_z(u):
    u = ((u + 180) % 360) - 180
    for (a, za), (b, zb) in zip(TIPS, TIPS[1:]):
        if a <= u <= b:
            t = (u - a) / (b - a); t = t * t * (3 - 2 * t); return za + (zb - za) * t
    return TIPS[-1][1]

def vol(u, z):
    """outward hair thickness above the scalp (m)."""
    au = abs(((u + 180) % 360) - 180)
    base = 0.013
    side = 0.010 * math.exp(-((z - 1.575) / 0.040) ** 2) * min(1.0, max(0.0, (au - 40) / 30))   # bob fullness at jaw
    crown = 0.007 * math.exp(-((z - 1.70) / 0.035) ** 2)
    front = 0.002 if au < 45 else 0.0
    clump = 0.0018 * math.sin(math.radians(u) * 23 + 0.7) + 0.0012 * math.sin(math.radians(u) * 41 + 2.1)
    clump *= min(1.0, max(0.0, (1.70 - z) / 0.08))
    return base + side + crown + front + clump

def ray_head(tree, d, cx):
    o = CH + Vector((cx, 0, 0))
    hit = tree.ray_cast(o + d * 0.30, -d)    # from outside inward: first hit = outer skin
    return (hit[0] - Vector((cx, 0, 0))) if hit[0] is not None else CH + d * 0.09

def build(G, BG, body, coll, origin, cx, helmet=None):
    tree, tbm = G["bvh_of"](body)
    NR = 11; rows = []
    for k in range(NR):
        row = []
        for i in range(NU):
            u = 360.0 * i / NU; zt = tip_z(u)
            # polar angle range: crown (10 deg) to the tip height
            zz = max(-1.0, min(1.0, (zt - CH.z) / 0.105))
            th_end = math.degrees(math.acos(zz)) if zz > -1 else 180
            f = k / (NR - 1); f = 1 - (1 - f) ** 1.15
            th = 12 + (th_end - 12) * f
            d = Vector((math.sin(math.radians(th)) * math.sin(math.radians(u)), -math.sin(math.radians(th)) * math.cos(math.radians(u)), math.cos(math.radians(th))))
            p = ray_head(tree, d, cx)
            z = p.z; t = vol(u, z)
            if k == NR - 1: t *= 0.45; p = p + Vector((0, 0, 0.004))          # tuck the ends in
            if k == NR - 2: t *= 0.85
            n = (p - CH); n.z *= 0.6; n.normalize()
            q = p + n * t
            if k == NR - 1: q.z += 0.0022 * math.sin(math.radians(u) * 7 + 0.4) + 0.0014 * math.sin(math.radians(u) * 13 + 1.9)
            row.append(q)
        rows.append(row)
    tbm.free()
    bm = bmesh.new(); V = [[bm.verts.new(p) for p in r] for r in rows]
    for a, b in zip(V, V[1:]):
        for i in range(NU): bm.faces.new((a[i], b[i], b[(i + 1) % NU], a[(i + 1) % NU]))
    ring = V[0][-6:] + V[0][:-6]
    class _B:
        def V(s, p): return bm.verts.new(p)
        def quad(s, *v):
            try: bm.faces.new(v)
            except ValueError: pass
    BG["cap_grid"](_B(), ring, Vector((0, 0, 1)), 0.006)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if max(bm.faces, key=lambda f: f.calc_center_median().z).normal.z < 0:
        for f in bm.faces: f.normal_flip()
    ob = G["finish"](bm, "hair_female_01", coll, mats=(G["attr_material"]("gear_body"),))
    so = ob.modifiers.new("Solidify", 'SOLIDIFY'); so.thickness = 0.008; so.offset = -1; so.use_rim = True; so.use_even_offset = True
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True); bpy.ops.object.modifier_apply(modifier=so.name)
    paint_hair(G, ob)
    o = Vector(origin); ob.data.transform(Matrix.Translation(-o)); ob.location = o + Vector((cx, 0, 0))
    hh = helmet_version(G, ob, coll, helmet) if helmet else None
    return ob, hh

def paint_hair(G, ob):
    me = ob.data; col = {}; mr = {}
    for p in me.polygons:
        z = p.center.z
        k = 0.85 + 0.15 * math.sin(p.center.x * 300) * math.sin(p.center.y * 210)   # strand-clump value variation
        col[p.index] = (0.030 * k, 0.021 * k, 0.017 * k); mr[p.index] = (0, 0.42, 0.25)
    G["set_attr"](me, "Col", col); G["set_attr"](me, "MR", mr)

def helmet_version(G, hair, coll, helmet):
    """keep only hair below/just inside the helmet rim, pulled in 4 mm so it never pokes through."""
    name = "hair_female_helmet"; old = bpy.data.objects.get(name)
    if old: m0 = old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(m0)
    me = hair.data.copy(); me.name = name; ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
    ob.location = hair.location.copy(); bpy.context.view_layer.update()
    H = helmet; bm = bmesh.new(); bm.from_mesh(me); M = ob.matrix_world.copy()
    kill = []
    for f in bm.faces:
        c = M @ f.calc_center_median()
        c = c - Vector((M.translation.x, 0, 0))
        u = math.degrees(math.atan2(c.x, -(c.y - H["C"].y)))
        if c.z > H["rim_z"](u) + 0.012 or abs(u) < 58: kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    for v in bm.verts:
        w = M @ v.co; c = w - Vector((M.translation.x, 0, 0))
        n = Vector((c.x, c.y - 0.004, 0)).normalized(); v.co = v.co - (M.inverted().to_3x3() @ n) * 0.002
        if c.z < H["rim_z"](math.degrees(math.atan2(c.x, -(c.y - H["C"].y)))): v.co.z -= 0.012
    bm.to_mesh(me); bm.free(); return ob

NS = dict(build=build)
