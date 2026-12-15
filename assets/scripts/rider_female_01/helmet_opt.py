"""Optimise helmet_retro_01: low-poly shell (solidify -> voxel remesh -> decimate, done before) gets UVs and
1024 bakes from the high-res helmet: base colour, ORM (R=AO baked on the low mesh, G=roughness, B=metallic), normal."""
import bpy, os
import numpy as np

TEX = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/textures/"
RES = 1024

def build_low(hi, tris=4000, thick=0.002, voxel=0.0009):
    """world-space copy of hi -> solidify (closes the open sheets) -> voxel remesh -> symmetric decimate."""
    import mathutils
    old = bpy.data.objects.get("_hlo")
    if old: bpy.data.objects.remove(old)
    lo = hi.copy(); lo.data = hi.data.copy(); lo.name = "_hlo"; bpy.context.scene.collection.objects.link(lo)
    lo.data.transform(lo.matrix_world); lo.matrix_world = mathutils.Matrix.Identity(4)
    s = lo.modifiers.new("so", "SOLIDIFY"); s.thickness = thick; s.offset = 0
    m = lo.modifiers.new("rm", "REMESH"); m.mode = 'VOXEL'; m.voxel_size = voxel; m.adaptivity = 0
    _apply(lo)
    d = lo.modifiers.new("dec", "DECIMATE"); d.ratio = tris / (2 * len(lo.data.polygons))
    d.use_collapse_triangulate = True; d.use_symmetry = True; d.symmetry_axis = 'X'
    _apply(lo)
    for p in lo.data.polygons: p.use_smooth = True
    lo.data.materials.clear(); mt = bpy.data.materials.get("rider_helmet") or bpy.data.materials.new("rider_helmet")
    mt.use_nodes = True; lo.data.materials.append(mt)
    return lo

def _apply(o):
    dg = bpy.context.evaluated_depsgraph_get(); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); old = o.data; o.modifiers.clear(); o.data = me
    bpy.data.meshes.remove(old)

def snap_defects(lo, hi, tol=0.002, off=0.001, iters=3):
    """decimation pits/spikes: low verts further than tol from the high surface go back to it (+off on their side)."""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(hi, dg)
    Mi = hi.matrix_world.inverted(); M = hi.matrix_world; n = 0
    import bmesh
    bm = bmesh.new(); bm.from_mesh(lo.data)
    for it in range(iters):
        bad = []
        for v in bm.verts:
            loc, nrm, i, dist = bvh.find_nearest(Mi @ v.co)
            if loc is None: continue
            wl = M @ loc
            if (wl - v.co).length > tol: bad.append((v, wl))
        for v, wl in bad:
            d = v.co - wl; side = d.normalized() if d.length > 1e-6 else d
            v.co = wl + side * off
        n += len(bad)
        # one light relax of the moved verts' rings to avoid new creases
        ring = {e.other_vert(v) for v, _ in bad for e in v.link_edges} | {v for v, _ in bad}
        for v in ring:
            if v.is_boundary: continue
            avg = sum((e.other_vert(v).co for e in v.link_edges), v.co * 0) / len(v.link_edges)
            v.co = v.co.lerp(avg, 0.25)
    bm.to_mesh(lo.data); bm.free(); lo.data.update()
    return n

def uv_unwrap(lo):
    bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.6, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')

def _img(name, non_color):
    im = bpy.data.images.get(name)
    if im: bpy.data.images.remove(im)
    im = bpy.data.images.new(name, RES, RES, alpha=False, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    return im

def _bake_target(lo, im):
    mt = lo.data.materials[0]; nt = mt.node_tree
    for n in nt.nodes: n.select = False
    n = nt.nodes.get("_bake") or nt.nodes.new("ShaderNodeTexImage"); n.name = "_bake"
    n.image = im; n.select = True; nt.nodes.active = n

def bake(hi, lo, kind, im, selected=True, extrusion=0.006, dist=0.016):
    sc = bpy.context.scene; _bake_target(lo, im)
    bpy.ops.object.select_all(action='DESELECT')
    if selected: hi.select_set(True)
    lo.select_set(True); bpy.context.view_layer.objects.active = lo
    b = sc.render.bake; b.use_selected_to_active = selected; b.cage_extrusion = extrusion; b.max_ray_distance = dist
    b.margin = 6; b.use_clear = True
    kw = dict(type=kind)
    if kind == 'DIFFUSE': b.use_pass_direct = False; b.use_pass_indirect = False; b.use_pass_color = True
    bpy.ops.object.bake(**kw)

def hi_emit_from(hi, which):
    """temporarily route metallic (or base colour) to an emission shader on the high mesh."""
    mt = hi.data.materials[0]; nt = mt.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    em = nt.nodes.get("_em") or nt.nodes.new("ShaderNodeEmission"); em.name = "_em"
    src = bsdf.inputs[which].links[0].from_socket
    nt.links.new(src, em.inputs["Color"]); nt.links.new(em.outputs[0], out.inputs["Surface"])
    return lambda: (nt.links.new(bsdf.outputs[0], out.inputs["Surface"]), nt.nodes.remove(em))

def run(hi, lo):
    sc = bpy.context.scene
    eng_old = sc.render.engine; sc.render.engine = 'CYCLES'; sc.cycles.samples = 16
    if not lo.data.materials:
        mt = bpy.data.materials.new("rider_helmet"); lo.data.materials.append(mt)
    lo.data.materials[0].use_nodes = True
    ims = {}
    # base colour via emission: the DIFFUSE colour pass is black on metallic surfaces
    restore = hi_emit_from(hi, "Base Color"); ims["base"] = _img("helmet_basecolor", False); bake(hi, lo, 'EMIT', ims["base"]); restore()
    ims["rough"] = _img("_h_rough", True); bake(hi, lo, 'ROUGHNESS', ims["rough"])
    restore = hi_emit_from(hi, "Metallic"); ims["metal"] = _img("_h_metal", True); bake(hi, lo, 'EMIT', ims["metal"]); restore()
    ims["normal"] = _img("helmet_normal", True); bake(hi, lo, 'NORMAL', ims["normal"])
    sc.cycles.samples = 64; ims["ao"] = _img("_h_ao", True); bake(hi, lo, 'AO', ims["ao"], selected=False)
    px = lambda im: np.array(im.pixels[:], np.float32).reshape(RES, RES, 4)
    orm = np.ones((RES, RES, 4), np.float32)
    orm[..., 0] = 0.35 + 0.65 * px(ims["ao"])[..., 0]; orm[..., 1] = px(ims["rough"])[..., 0]; orm[..., 2] = px(ims["metal"])[..., 0]
    o = _img("helmet_orm", True); o.pixels.foreach_set(orm.ravel())
    # AO also multiplied softly into base colour (art bible: baked AO in base colour for simple WebGL renderers)
    bc = px(ims["base"]); bc[..., :3] *= (0.80 + 0.20 * px(ims["ao"])[..., :3]); ims["base"].pixels.foreach_set(bc.ravel())
    os.makedirs(TEX, exist_ok=True)
    for im, fn in ((ims["base"], "helmet_basecolor.png"), (o, "helmet_orm.png"), (ims["normal"], "helmet_normal.png")):
        im.filepath_raw = TEX + fn; im.file_format = 'PNG'; im.save(); im.use_fake_user = True
    for k in ("rough", "metal", "ao"): bpy.data.images.remove(ims[k])
    sc.render.engine = eng_old
    return ims["base"], o, ims["normal"]

def build_material(lo, base, orm, nrm):
    mt = lo.data.materials[0]; mt.name = "rider_helmet"; nt = mt.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tb = nt.nodes.new("ShaderNodeTexImage"); tb.image = base
    to = nt.nodes.new("ShaderNodeTexImage"); to.image = orm
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = nrm
    sp = nt.nodes.new("ShaderNodeSeparateColor"); nm = nt.nodes.new("ShaderNodeNormalMap")
    L = nt.links.new
    L(tb.outputs[0], b.inputs["Base Color"]); L(to.outputs[0], sp.inputs[0])
    L(sp.outputs[1], b.inputs["Roughness"]); L(sp.outputs[2], b.inputs["Metallic"])
    L(tn.outputs[0], nm.inputs["Color"]); L(nm.outputs[0], b.inputs["Normal"]); L(b.outputs[0], out.inputs[0])
    b.inputs["Coat Weight"].default_value = 0.0; b.inputs["Coat Roughness"].default_value = 0.15
    return mt

NS = dict(build_low=build_low, snap_defects=snap_defects, uv_unwrap=uv_unwrap, run=run, build_material=build_material)
