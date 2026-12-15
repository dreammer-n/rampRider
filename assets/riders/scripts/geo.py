"""Shared geometry + material helpers for rider gear (tubes, bands, attribute materials)."""
import bpy, bmesh, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

def frames(pts, closed, up_hint=None):
    """parallel-transport frames along a polyline -> list of (T, N, B)."""
    n = len(pts); out = []
    def tan(i):
        if closed: return (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        a = pts[min(n - 1, i + 1)]; b = pts[max(0, i - 1)]; return (a - b).normalized()
    T0 = tan(0); N = (up_hint or Vector((0, 0, 1))).cross(T0)
    if N.length < 1e-6: N = Vector((1, 0, 0)).cross(T0)
    N.normalize()
    for i in range(n):
        T = tan(i)
        if i: N = (N - T * N.dot(T)).normalized()
        out.append((T, N, T.cross(N).normalized()))
    return out

def tube(bm, pts, radius, sides=6, closed=True, caps=False, radii=None, frames_in=None):
    F = frames_in or frames(pts, closed); rings = []
    for i, p in enumerate(pts):
        T, N, B = F[i]; r = radii[i] if radii else radius
        rings.append([bm.verts.new(p + (N * math.cos(2 * math.pi * k / sides) + B * math.sin(2 * math.pi * k / sides)) * r) for k in range(sides)])
    segs = len(rings) if closed else len(rings) - 1
    for i in range(segs):
        a = rings[i]; b = rings[(i + 1) % len(rings)]
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    if caps and not closed and sides % 2 == 0:
        for r, rev in ((rings[0], True), (rings[-1], False)):
            c = bm.verts.new(sum((v.co for v in r), Vector()) / sides)
            for k in range(0, sides, 2):
                q = (r[k], r[(k + 1) % sides], r[(k + 2) % sides], c)
                bm.faces.new(q[::-1] if rev else q)
    return rings

def band(bm, pts, normals, width, thick, closed=False):
    """flat strap: rectangle section (width along side vector, thickness along surface normal)."""
    n = len(pts); rings = []
    for i in range(n):
        a = pts[min(n - 1, i + 1)] if not closed else pts[(i + 1) % n]
        b = pts[max(0, i - 1)] if not closed else pts[(i - 1) % n]
        T = (a - b).normalized(); Nn = (normals[i] - T * normals[i].dot(T)).normalized(); S = T.cross(Nn).normalized()
        w = width[i] if isinstance(width, (list, tuple)) else width
        p = pts[i]
        rings.append([bm.verts.new(p + S * (sx * w / 2) + Nn * (sy * thick / 2)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    segs = n if closed else n - 1
    for i in range(segs):
        a = rings[i]; b = rings[(i + 1) % n]
        for k in range(4): bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    if not closed:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    return rings

def dome(bm, center, normal, radius, height, seg=8, rings=2):
    """small snap / rivet dome (closed bottom), quads + tri fan at top."""
    n = normal.normalized(); t = n.orthogonal().normalized(); b = n.cross(t)
    loops = []
    for r in range(rings + 1):
        a = (math.pi / 2) * r / (rings + 1)
        loops.append([bm.verts.new(center + (t * math.cos(2 * math.pi * k / seg) + b * math.sin(2 * math.pi * k / seg)) * radius * math.cos(a) + n * height * math.sin(a)) for k in range(seg)])
    top = bm.verts.new(center + n * height)
    for r in range(rings):
        A, Bv = loops[r], loops[r + 1]
        for k in range(seg): bm.faces.new((A[k], A[(k + 1) % seg], Bv[(k + 1) % seg], Bv[k]))
    L = loops[-1]
    for k in range(seg): bm.faces.new((L[k], L[(k + 1) % seg], top))
    bm.faces.new(loops[0][::-1])

def bvh_of(ob):
    dg = bpy.context.evaluated_depsgraph_get(); e = ob.evaluated_get(dg)
    m = e.to_mesh(); bm = bmesh.new(); bm.from_mesh(m); bm.transform(ob.matrix_world)
    t = BVHTree.FromBMesh(bm); e.to_mesh_clear(); return t, bm

def snap(tree, p, off):
    loc, nrm, _, _ = tree.find_nearest(p)
    return loc + nrm * off, nrm

def set_attr(me, name, faces_vals):
    """faces_vals: dict face_index -> (r,g,b). Writes a FACE_CORNER byte colour attribute."""
    at = me.color_attributes.get(name) or me.color_attributes.new(name, 'BYTE_COLOR', 'CORNER')
    for poly in me.polygons:
        c = faces_vals.get(poly.index)
        if c is None: continue
        for li in poly.loop_indices: at.data[li].color = (c[0], c[1], c[2], 1.0)

def attr_material(name):
    """'body' material: base colour from Col, (metal, rough, clearcoat) from MR. Bakes cleanly later."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
    ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = "Col"
    mr = nt.nodes.new("ShaderNodeVertexColor"); mr.layer_name = "MR"
    sp = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(ca.outputs["Color"], bs.inputs["Base Color"])
    nt.links.new(mr.outputs["Color"], sp.inputs[0])
    nt.links.new(sp.outputs[0], bs.inputs["Metallic"]); nt.links.new(sp.outputs[1], bs.inputs["Roughness"])
    nt.links.new(sp.outputs[2], bs.inputs["Coat Weight"])
    nt.links.new(bs.outputs[0], out.inputs[0]); return m

def glass_material(name, tint=(0.018, 0.022, 0.028), alpha=0.86):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; nt = m.node_tree; bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (*tint, 1); bs.inputs["Roughness"].default_value = 0.04
    bs.inputs["Metallic"].default_value = 0.0; bs.inputs["Alpha"].default_value = alpha
    bs.inputs["Specular IOR Level"].default_value = 0.9
    try: m.surface_render_method = 'BLENDED'
    except Exception: pass
    return m

def finish(bm, name, coll, loc=(0, 0, 0), mats=(), smooth=True):
    old = bpy.data.objects.get(name)
    if old: me0 = old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(me0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me); coll.objects.link(ob); ob.location = loc
    for m in mats: me.materials.append(m)
    return ob

NS = dict(frames=frames, tube=tube, band=band, dome=dome, bvh_of=bvh_of, snap=snap, set_attr=set_attr,
          attr_material=attr_material, glass_material=glass_material, finish=finish)
