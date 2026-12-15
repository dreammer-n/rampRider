"""Step 3 gear for rider_female_01 (all fitted to the posed body_female):
gloves_01 (black leather gauntlets, half-grip), boots_01 (knee-high, ~6 cm block heel), collar_01 (stand-up, silver snap),
zip_01 (zip tape + teeth + pull), belt_01 (black leather, rectangular silver buckle).
Gear material 'rider_gear': point/face attribute 'gear_id' 0 black leather, 1 silver metal, 2 rubber sole, 3 navy leather."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def body_arrays(ob):
    me = ob.data; n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    vn = np.empty(n * 3); me.vertices.foreach_get("normal", vn); vn = vn.reshape(-1, 3)
    part = np.empty(n, np.int32); me.attributes["part"].data.foreach_get("value", part)
    return co, vn, part

def bvh_parts(ob, parts, cond=None):
    co, _, part = body_arrays(ob); me = ob.data
    polys = [list(p.vertices) for p in me.polygons if all(part[i] in parts for i in p.vertices)
             and (cond is None or cond(co[list(p.vertices)].mean(0)))]
    return BVHTree.FromPolygons([Vector(v) for v in co], polys)

def outer_hit(bvh, o, d, far=0.25):
    """outermost surface along ray o + t d (t>0): cast inward from far away."""
    o = Vector(o); d = Vector(d).normalized()
    loc, n, i, dist = bvh.ray_cast(o + d * far, -d, far)
    return None if loc is None else far - dist

def rot(axis, ang):
    return np.array(Matrix.Rotation(ang, 3, Vector(axis)))

# ------------------------------------------------------------------ gear material
def gear_material():
    m = bpy.data.materials.get("rider_gear") or bpy.data.materials.new("rider_gear")
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    out = nt.nodes.new("ShaderNodeOutputMaterial"); b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    at = nt.nodes.new("ShaderNodeAttribute"); at.attribute_name = "gear_id"; at.attribute_type = 'GEOMETRY'
    def eq(v):
        c = nt.nodes.new("ShaderNodeMath"); c.operation = 'COMPARE'; c.inputs[1].default_value = v; c.inputs[2].default_value = 0.5
        L(at.outputs["Fac"], c.inputs[0]); return c.outputs[0]
    # colour / roughness / metal per id via mix chains
    def chain(vals, typ):
        cur = None
        for k, v in enumerate(vals):
            if typ == 'RGBA':
                node = nt.nodes.new("ShaderNodeMix"); node.data_type = 'RGBA'
                a_in, b_in, o = node.inputs[6], node.inputs[7], node.outputs[2]
                b_in.default_value = (*v, 1)
            else:
                node = nt.nodes.new("ShaderNodeMix"); node.data_type = 'FLOAT'
                a_in, b_in, o = node.inputs[2], node.inputs[3], node.outputs[0]
                b_in.default_value = v
            L(eq(k), node.inputs[0])
            if cur is None:
                if typ == 'RGBA': a_in.default_value = (*vals[0], 1)
                else: a_in.default_value = vals[0]
            else: L(cur, a_in)
            cur = o
        return cur
    # grain noise (leather) modulates colour + roughness slightly
    tc = nt.nodes.new("ShaderNodeTexCoord"); nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 900.0; nz.inputs["Detail"].default_value = 4.0
    L(tc.outputs["Object"], nz.inputs["Vector"])
    cols = [(0.012, 0.012, 0.013), (0.62, 0.62, 0.64), (0.018, 0.018, 0.018), (0.016, 0.031, 0.110)]
    col = chain(cols, 'RGBA')
    rough = chain([0.42, 0.22, 0.80, 0.52], 'FLOAT'); metal = chain([0.0, 1.0, 0.0, 0.0], 'FLOAT')
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 0.25; L(col, mul.inputs[6]); L(nz.outputs["Fac"], mul.inputs[7])
    L(mul.outputs[2], b.inputs["Base Color"]); L(rough, b.inputs["Roughness"]); L(metal, b.inputs["Metallic"])
    bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.12; bump.inputs["Distance"].default_value = 0.0004
    L(nz.outputs["Fac"], bump.inputs["Height"]); L(bump.outputs[0], b.inputs["Normal"])
    try:
        b.inputs["Coat Weight"].default_value = 0.0
    except KeyError: pass
    L(b.outputs[0], out.inputs[0])
    return m

def finish(bm, name, gear_id_layer=None, smooth=True, mat=None):
    me = bpy.data.meshes.get(name)
    if me is None: me = bpy.data.meshes.new(name)
    bm.normal_update(); bm.to_mesh(me)
    for p in me.polygons: p.use_smooth = smooth
    ob = bpy.data.objects.get(name) or bpy.data.objects.new(name, me); ob.data = me
    if ob.name not in bpy.context.scene.collection.objects: bpy.context.scene.collection.objects.link(ob)
    me.materials.clear(); me.materials.append(mat or gear_material())
    return ob

def set_face_ids(me, ids):
    a = me.attributes.get("gear_id")
    if a is None or a.domain != 'FACE':
        if a: me.attributes.remove(a)
        a = me.attributes.new("gear_id", 'FLOAT', 'FACE')
    a.data.foreach_set("value", np.asarray(ids, np.float32))

def add_mods(ob, bevel=0.0015, segs=2, weighted=True, angle=40):
    for m in list(ob.modifiers): ob.modifiers.remove(m)
    if bevel:
        bv = ob.modifiers.new("bevel", 'BEVEL'); bv.width = bevel; bv.segments = segs; bv.limit_method = 'ANGLE'
        bv.angle_limit = math.radians(angle); bv.harden_normals = False
    if weighted:
        wn = ob.modifiers.new("wnormal", 'WEIGHTED_NORMAL'); wn.keep_sharp = True

# ------------------------------------------------------------------ hands: half-grip curl
GRIP = dict(mcp=0.62, pip=0.80, dip=0.45, thumb_rot=0.55, thumb_flex=0.35, s_mcp=0.083)

def hand_frame(co, part, sgn, W):
    hi = np.where((part == 5) & (np.sign(co[:, 0]) == sgn))[0]; Hd = co[hi] * [sgn, 1, 1]
    c = Hd.mean(0); _, _, vt = np.linalg.svd(Hd - c); a = vt[0]; n = vt[2]
    if (Hd - W).mean(0) @ a < 0: a = -a
    s = (Hd - W) @ a
    t0 = np.cross(a, n); q = (Hd - W) @ t0
    thumbside = q < np.percentile(q, 4) if abs(np.percentile(q, 1)) > abs(np.percentile(q, 99)) else q > np.percentile(q, 96)
    if ((Hd[thumbside] - c) @ n).mean() < 0: n = -n            # palm side = the side the thumb sits on
    t = np.cross(a, n)
    return hi, a, n, t

def geodesic(P, edges, seeds):
    import heapq
    nb = [[] for _ in range(len(P))]
    for i, j in edges:
        d = float(np.linalg.norm(P[i] - P[j])); nb[i].append((j, d)); nb[j].append((i, d))
    dist = np.full(len(P), np.inf); hq = []
    for s in seeds: dist[s] = 0; hq.append((0.0, s))
    heapq.heapify(hq)
    while hq:
        d, i = heapq.heappop(hq)
        if d > dist[i]: continue
        for j, w in nb[i]:
            if d + w < dist[j]: dist[j] = d + w; heapq.heappush(hq, (d + w, j))
    return dist

def curl_hand2(P, edges, a, n, t, W, g=None):
    """geodesic finger curl. P: hand verts (right-hand space), edges: local index pairs."""
    g = g or GRIP
    rel = P - W; s = rel @ a; q = rel @ t; h = rel @ n
    sg = 1.0 if abs(np.percentile(q, 1)) > abs(np.percentile(q, 99)) else -1.0
    ql = q * sg
    thumb = ((ql < -0.072) & (s < 0.085)) | ((ql < -0.060) & (s < 0.035))
    palm = (s < g["s_mcp"] - 0.008) & (h > -0.034) & ~thumb             # knuckle/palm seed region
    E = [(i, j) for i, j in edges if not thumb[i] and not thumb[j]]
    d = geodesic(P, E, np.where(palm)[0])
    fing = ~palm & ~thumb & np.isfinite(d)
    nb = [[] for _ in range(len(P))]
    for i, j in E:
        if fing[i] and fing[j]: nb[i].append(j); nb[j].append(i)
    # seeds: separated finger tubes (s > 0.092), then grow over the remaining finger verts (multi-source BFS)
    core = fing & (s > 0.092)
    comp = np.full(len(P), -1); cid = 0
    for v in np.where(core)[0]:
        if comp[v] >= 0: continue
        st = [v]
        while st:
            x = st.pop()
            if comp[x] >= 0: continue
            comp[x] = cid; st += [y for y in nb[x] if comp[y] < 0 and core[y]]
        cid += 1
    from collections import deque
    dq = deque(np.where(comp >= 0)[0])
    while dq:
        x = dq.popleft()
        for y in nb[x]:
            if comp[y] < 0: comp[y] = comp[x]; dq.append(y)
    out = P.copy()
    for c in range(cid):
        idx = np.where(comp == c)[0]
        if len(idx) < 12: continue
        L = d[idx].max()
        Q = out[idx]; dd = d[idx]
        for frac, ang in ((0.72, g["dip"]), (0.42, g["pip"]), (0.0, g["mcp"])):
            dj = frac * L + (0.004 if frac == 0 else 0)
            ring = np.abs(dd - dj) < max(0.004, 0.08 * L)
            if frac == 0:
                piv = P[palm][np.argsort(np.linalg.norm(P[palm] - Q[np.argmin(dd)], axis=1))[:6]].mean(0)
                w = ss(-0.002, 0.010, dd)
            else:
                piv = Q[ring].mean(0); w = ss(dj - 0.005, dj + 0.005, dd)
            piv = piv + n * 0.003
            for k in np.where(w > 0)[0]:
                R = rot(t, ang * w[k]); Q[k] = piv + R @ (Q[k] - piv)
        out[idx] = Q
    # thumb (as before)
    idx = np.where(thumb)[0]; Q = out[idx]; tl = t * sg
    base = W + a * 0.010 - tl * 0.035
    rel_t = (Q - base) @ (-tl); w = ss(0.005, 0.03, rel_t)
    for j in range(len(idx)):
        R = rot(a, sg * g["thumb_rot"] * w[j]); Q[j] = base + R @ (Q[j] - base)
    out[idx] = Q
    return out, dict(thumb=int(thumb.sum()), palm=int(palm.sum()), fingers=[int((comp == c).sum()) for c in range(cid)],
                     lengths=[round(float(d[comp == c].max()), 3) for c in range(cid)])

def finger_chains(P, edges, a, n, t, W):
    """centreline joints per finger (MCP, PIP, DIP, tip) + thumb chain, from geodesic bands. Right-hand space."""
    rel = P - W; s = rel @ a; q = rel @ t; h = rel @ n
    sg = 1.0 if abs(np.percentile(q, 1)) > abs(np.percentile(q, 99)) else -1.0
    ql = q * sg
    thumb = ((ql < -0.072) & (s < 0.085)) | ((ql < -0.060) & (s < 0.035))
    palm = (s < GRIP["s_mcp"] - 0.008) & (h > -0.034) & ~thumb
    E = [(i, j) for i, j in edges if not thumb[i] and not thumb[j]]
    d = geodesic(P, E, np.where(palm)[0])
    fing = ~palm & ~thumb & np.isfinite(d)
    nb = [[] for _ in range(len(P))]
    for i, j in E:
        if fing[i] and fing[j]: nb[i].append(j); nb[j].append(i)
    core = fing & (s > 0.092); comp = np.full(len(P), -1); cid = 0
    for v in np.where(core)[0]:
        if comp[v] >= 0: continue
        st = [v]
        while st:
            x = st.pop()
            if comp[x] >= 0: continue
            comp[x] = cid; st += [y for y in nb[x] if comp[y] < 0 and core[y]]
        cid += 1
    from collections import deque
    dq = deque(np.where(comp >= 0)[0])
    while dq:
        x = dq.popleft()
        for y in nb[x]:
            if comp[y] < 0: comp[y] = comp[x]; dq.append(y)
    chains = []
    for c in range(cid):
        m = comp == c; L = d[m].max(); dm = d[m]; Pm = P[m]
        def band(f, w=0.09):
            k = np.abs(dm - f * L) < w * L
            return Pm[k].mean(0)
        base = band(0.0, 0.12) - (band(0.25) - band(0.0, 0.12)) * 0.35      # knuckle slightly inside the palm
        tip = Pm[np.argmax(dm)]
        chains.append(dict(joints=[base, band(0.40), band(0.70), tip], lat=float((band(0.2) - W) @ t * sg)))
    chains.sort(key=lambda c: c["lat"])                               # index .. pinky
    # thumb: order thumb verts by distance from the wrist-side base
    Tm = P[thumb]; tb = W + a * 0.012 - t * sg * 0.030
    dt = np.linalg.norm(Tm - tb, axis=1); Lt = dt.max()
    def tband(f, w=0.12):
        k = np.abs(dt - f * Lt) < w * Lt
        return Tm[k].mean(0) if k.any() else tb
    thumb_chain = dict(joints=[tb, tband(0.45), tband(0.75), Tm[np.argmax(dt)]])
    return chains, thumb_chain, sg

def curl_with_armature(hand_ob, chains, thumb_chain, a, n, t, sg, W, ang=None, side=1):
    """temporary armature (palm + 3 bones per finger + 3 thumb bones), automatic weights, pose, apply."""
    ang = ang or dict(mcp=0.42, pip=0.68, dip=0.38, t1=0.45, t2=0.40, t3=0.30)
    M = np.diag([side, 1, 1])
    arm = bpy.data.armatures.new("_hand_rig"); rig = bpy.data.objects.new("_hand_rig", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = rig; rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    palm = eb.new("palm"); palm.head = Vector(M @ (W - a * 0.02)); palm.tail = Vector(M @ (W + a * 0.06))
    names = []
    tl = M @ (t * sg)
    for fi, ch in enumerate(chains + [thumb_chain]):
        J = ch["joints"]; prev = palm
        for k in range(3):
            b = eb.new(f"f{fi}_{k}"); b.head = Vector(M @ J[k]); b.tail = Vector(M @ J[k + 1])
            zr = M @ n if fi < len(chains) else M @ (0.6 * n + 0.8 * t * sg)
            b.align_roll(Vector(zr)); b.parent = prev; b.use_connect = k > 0; prev = b; names.append(b.name)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT'); hand_ob.select_set(True); rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    # pose: rotate about the bone's local X (aligned to the lateral axis) toward the palm
    pn = M @ n
    for nm in names:
        pb = rig.pose.bones[nm]; fi, k = nm[1:].split("_"); fi = int(fi); k = int(k)
        thumb = fi == len(chains)
        val = [ang["t1"], ang["t2"], ang["t3"]][k] if thumb else [ang["mcp"], ang["pip"], ang["dip"]][k]
        if not thumb and fi == 0: val *= 0.85                          # index slightly more open
        if not thumb and fi == 3: val *= 1.08                          # pinky slightly more closed
        # pick the sign that moves the bone tail toward the palm
        bone = rig.data.bones[nm]; tail = np.array(bone.tail_local); head = np.array(bone.head_local)
        best = None
        for sgn in (1, -1):
            R = np.array(Matrix.Rotation(sgn * val, 3, bone.x_axis))
            nt = head + R @ (tail - head)
            sc = (nt - tail) @ (pn if not thumb else (pn * 0.6 + tl * 0.8))
            if best is None or sc > best[0]: best = (sc, sgn)
        pb.rotation_mode = 'XYZ'; pb.rotation_euler = (best[1] * val, 0, 0)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT'); hand_ob.select_set(True); bpy.context.view_layer.objects.active = hand_ob
    mod = next(m for m in hand_ob.modifiers if m.type == 'ARMATURE')
    bpy.ops.object.modifier_apply(modifier=mod.name)
    hand_ob.parent = None
    for vg in list(hand_ob.vertex_groups): hand_ob.vertex_groups.remove(vg)
    bpy.data.objects.remove(rig); bpy.data.armatures.remove(arm)
    return hand_ob

def curl_hand(P, a, n, t, W, g=None):
    """P: hand points in right-hand space. Fingers flex about t-parallel axes at MCP/PIP/DIP; thumb rotates
    toward the palm about the hand axis and flexes. Returns curled points."""
    g = g or GRIP
    P = P.copy(); rel = P - W
    s = rel @ a; q = rel @ t
    sg = 1.0 if abs(np.percentile(q, 1)) > abs(np.percentile(q, 99)) else -1.0   # thumb side -> negative lateral
    q = q * sg
    thumb = (q < -0.072) & (s < 0.085) | ((q < -0.060) & (s < 0.035))
    # finger lengths per lateral band (fingertip s per finger)
    lines = np.array([-0.076, -0.058, -0.035, -0.011])            # index .. pinky lateral positions
    fid = np.argmin(np.abs(q[:, None] - lines[None]), 1)
    tips = np.array([s[(fid == k) & ~thumb].max() for k in range(4)])
    out = P.copy()
    for k in range(4):
        m = (fid == k) & ~thumb
        L = tips[k] - g["s_mcp"]
        joints = [(g["s_mcp"], g["mcp"]), (g["s_mcp"] + 0.42 * L, g["pip"]), (g["s_mcp"] + 0.72 * L, g["dip"])]
        idx = np.where(m)[0]; Q = out[idx]
        for sj, ang in reversed(joints):                         # distal first
            sp = (Q - W) @ a
            w = ss(sj - 0.006, sj + 0.006, sp)
            piv = W + a * sj + n * 0.004
            for j in np.where(w > 0)[0]:
                R = rot(t, ang * w[j]); Q[j] = piv + R @ (Q[j] - piv)
        out[idx] = Q
    # thumb: swing toward the palm about the hand axis through its base, then flex the distal part
    idx = np.where(thumb)[0]; Q = out[idx]
    tl = t * sg                                                  # unit vector toward the pinky side
    base = W + a * 0.010 - tl * 0.035
    rel_t = (Q - base) @ (-tl); w = ss(0.005, 0.03, rel_t)
    for j in range(len(idx)):
        R = rot(a, sg * g["thumb_rot"] * w[j]); Q[j] = base + R @ (Q[j] - base)
    # distal thumb flexes toward the index finger (about the palm normal)
    tip_d = ((Q - base) @ (-tl)); w2 = ss(0.035, 0.055, tip_d)
    tb = base - tl * 0.045
    for j in range(len(idx)):
        R = rot(n, -sg * g["thumb_flex"] * w2[j]); Q[j] = tb + R @ (Q[j] - tb)
    out[idx] = Q
    return out, thumb, fid

NS = dict(body_arrays=body_arrays, bvh_parts=bvh_parts, outer_hit=outer_hit, gear_material=gear_material, finish=finish,
          set_face_ids=set_face_ids, add_mods=add_mods, hand_frame=hand_frame, curl_hand=curl_hand, GRIP=GRIP)

# ------------------------------------------------------------------ gloves_01
ARM = dict(sh=np.array([0.166, 0.076, 1.363]), wr=np.array([0.424, 0.044, 1.106]))
CUFF_T = 0.600           # gauntlet top along shoulder->wrist (0..1); ~mid-forearm

def arm_t(P, sgn):
    sh = ARM["sh"] * [sgn, 1, 1]; wr = ARM["wr"] * [sgn, 1, 1]; L = np.linalg.norm(wr - sh); ax = (wr - sh) / L
    return (P - sh) @ ax / L, ax

def glove_side(ob, sgn, name):
    co, vn, part = body_arrays(ob)
    W = ARM["wr"].copy()                                         # right-hand space wrist
    hi, a, n, t = hand_frame(co, part, sgn, W)
    tt, ax = arm_t(co, sgn)
    side = np.sign(co[:, 0]) == sgn
    sel = side & ((part == 5) | ((part == 4) & (tt > 0.86)))
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(sel[v.index] for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # keep only the uv / attributes we need later
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.get(name)
    if o: bpy.data.objects.remove(o)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    # curl (finger chains from the body hand, right-hand space)
    P = co[hi] * [sgn, 1, 1]; mp = {int(i): k for k, i in enumerate(hi)}
    E = [(mp[e.vertices[0]], mp[e.vertices[1]]) for e in ob.data.edges if e.vertices[0] in mp and e.vertices[1] in mp]
    chains, th, sg = finger_chains(P, E, a, n, t, W)
    curl_with_armature(o, chains, th, a, n, t, sg, W, side=sgn)
    # inflate: hand 1.6 mm, cuff flares from the wrist to the top
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    pl = bm.verts.layers.int["part"]
    Pv = np.array([v.co[:] for v in bm.verts]); tv, _ = arm_t(Pv, sgn)
    off = 0.0016 + 0.0030 * ss(0.95, 0.80, tv)
    for v, d in zip(bm.verts, off): v.co += v.normal * float(d)
    top = [e for e in bm.edges if e.is_boundary and np.mean(arm_t(np.array([e.verts[0].co[:], e.verts[1].co[:]]), sgn)[0]) < 0.99]
    sh = ARM["sh"] * [sgn, 1, 1]; axv = (ARM["wr"] - ARM["sh"]) * [sgn, 1, 1]; axv /= np.linalg.norm(axv)
    Larm = np.linalg.norm((ARM["wr"] - ARM["sh"]))
    # gauntlet: extrude the wrist-side loop up the forearm in steps, flaring out (body forearm radius + flare)
    bvh_arm = bvh_parts(ob, (4,), cond=lambda c: np.sign(c[0]) == sgn)
    t_top = float(np.mean([arm_t(np.array([v.co[:] for v in e.verts]), sgn)[0].mean() for e in top]))
    steps = [(t_top + (CUFF_T - t_top) * f, f) for f in (0.15, 0.32, 0.50, 0.68, 0.85, 1.0)]
    w1 = np.cross(axv, [0, 0, 1.0]); w1 /= np.linalg.norm(w1); w2 = np.cross(axv, w1)
    for si, (t_new, f) in enumerate(steps):
        r = bmesh.ops.extrude_edge_only(bm, edges=top)
        nv = [g for g in r["geom"] if isinstance(g, bmesh.types.BMVert)]
        top = [e for e in r["geom"] if isinstance(e, bmesh.types.BMEdge) and all(v in nv for v in e.verts)]
        flare = 0.0105 * f ** 1.8                                     # slight, soft flare (~1 cm at the top)
        rads = {}
        for v in nv:
            p = np.array(v.co[:]); tc = (p - sh) @ axv / Larm
            c_old = sh + axv * tc * Larm; rd = p - c_old; rd /= np.linalg.norm(rd)
            c_new = sh + axv * t_new * Larm
            rb = outer_hit(bvh_arm, c_new, rd, far=0.12) or np.linalg.norm(p - c_old)
            ang = math.atan2(rd @ w2, rd @ w1)
            wob = 0.0010 * f * math.sin(3 * ang + 2.3 * f + sgn) + 0.0006 * f * math.sin(5 * ang - 1.1)   # soft leather creases
            rads[v] = (c_new, rd, rb + 0.0020 + flare + wob)
        # smooth radii along the loop (no facets / dents)
        nbr = {v: [e.other_vert(v) for e in v.link_edges if e in top] for v in nv}
        for _ in range(2):
            new = {v: 0.5 * rads[v][2] + 0.5 * np.mean([rads[u][2] for u in nbr[v] if u in rads] or [rads[v][2]]) for v in nv}
            for v in nv: rads[v] = (rads[v][0], rads[v][1], new[v])
        for v in nv:
            c_new, rd, rr = rads[v]; v.co = Vector(c_new + rd * rr)
    # thin turned edge: a narrow lip folding inward, then a short lining
    r = bmesh.ops.extrude_edge_only(bm, edges=top)
    nv = [g for g in r["geom"] if isinstance(g, bmesh.types.BMVert)]
    for v in nv:
        p = np.array(v.co[:]); c = sh + axv * ((p - sh) @ axv); rad = p - c; rad /= np.linalg.norm(rad)
        v.co = Vector(p - rad * 0.0014 - axv * 0.0008)
    top2 = [e for e in r["geom"] if isinstance(e, bmesh.types.BMEdge) and all(v in nv for v in e.verts)]
    r2 = bmesh.ops.extrude_edge_only(bm, edges=top2)
    nv2 = [g for g in r2["geom"] if isinstance(g, bmesh.types.BMVert)]
    for v in nv2: v.co = Vector(np.array(v.co[:]) + axv * 0.018)          # inner lining going down the sleeve
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()
    # clean attributes not needed on gear
    for nm in ("co0", "part"):
        if nm in o.data.attributes: o.data.attributes.remove(o.data.attributes[nm])
    set_face_ids(o.data, np.zeros(len(o.data.polygons)))
    o.data.materials.clear(); o.data.materials.append(gear_material())
    for p in o.data.polygons: p.use_smooth = True
    return o

def gloves(ob, name="gloves_01"):
    R = glove_side(ob, 1, "_glove_R"); L = glove_side(ob, -1, "_glove_L")
    bpy.ops.object.select_all(action='DESELECT'); R.select_set(True); L.select_set(True)
    bpy.context.view_layer.objects.active = R; bpy.ops.object.join()
    R.name = name; R.data.name = name
    add_mods(R, bevel=0, weighted=False)
    return R

NS.update(gloves=gloves, glove_side=glove_side, arm_t=arm_t, finger_chains=finger_chains, curl_with_armature=curl_with_armature)

# ------------------------------------------------------------------ boots_01
BOOT = dict(top=0.468, nphi=20, sole_t=0.009, heel_y0=0.066)

def zb(y):
    """top of the outsole / bottom of the boot upper (forefoot flat, arch rising to the heel seat)."""
    return 0.0095 + 0.0545 * ss(-0.008, 0.070, y)

def catmull(pts, n):
    P = np.array(pts, float); seg = np.linalg.norm(np.diff(P, axis=0), axis=1); s = np.concatenate([[0], np.cumsum(seg)])
    # dense Catmull-Rom then arc-length resample
    dense = []
    Pp = np.vstack([P[0] * 2 - P[1], P, P[-1] * 2 - P[-2]])
    for i in range(1, len(Pp) - 2):
        p0, p1, p2, p3 = Pp[i - 1], Pp[i], Pp[i + 1], Pp[i + 2]
        for t in np.linspace(0, 1, 20, endpoint=False):
            dense.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    dense.append(P[-1]); D_ = np.array(dense)
    sd = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(D_, axis=0), axis=1))])
    return D_, sd

def boot_side(ob, sgn, LM):
    co, vn, part = body_arrays(ob)
    bvh = bvh_parts(ob, (0, 6, 7), cond=lambda c: np.sign(c[0]) == sgn and c[2] < 0.62)
    cx = lambda z: float(np.interp(z, LM["zs"], LM["cx"])); cy = lambda z: float(np.interp(z, LM["zs"], LM["cy"]))
    ctrl = [(cx(z), cy(z), z) for z in (BOOT["top"], 0.40, 0.32, 0.24, 0.17)]
    ctrl += [(0.056, 0.074, 0.120), (0.056, 0.045, 0.080), (0.054, 0.005, 0.045), (0.052, -0.030, 0.030)]
    ctrl = [(sgn * x, y, z) for x, y, z in ctrl]
    Dd, sd = catmull(ctrl, 0)
    # ring stations: denser on the foot
    L = sd[-1]; u_foot = sd[np.argmin(np.abs(Dd[:, 2] - 0.15))]
    st = list(np.linspace(0, u_foot, 15)) + list(np.linspace(u_foot, L, 12)[1:])
    C = np.array([[np.interp(u, sd, Dd[:, k]) for k in range(3)] for u in st])
    T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    # parallel-transport frames starting with e1 = outward x
    e1 = np.array([1.0, 0, 0]); frames = []
    for k in range(len(C)):
        e1 = e1 - T[k] * (e1 @ T[k]); e1 /= np.linalg.norm(e1); e2 = np.cross(T[k], e1); frames.append((e1.copy(), e2))
    nphi = BOOT["nphi"]; phis = np.linspace(0, 2 * np.pi, nphi, endpoint=False)
    rings = []; prev = None
    for k, c in enumerate(C):
        e1, e2 = frames[k]; z = c[2]
        off = 0.0048 + 0.0105 * ss(0.17, BOOT["top"], z) ** 0.8 + 0.0015 * ss(0.12, 0.06, z)
        ring = []
        for j, ph in enumerate(phis):
            d = math.cos(ph) * e1 + math.sin(ph) * e2
            r = outer_hit(bvh, c, d, far=0.16)
            if r is None or r > 0.13: r = prev[j] * 0.92 if prev is not None else 0.04
            ring.append(r)
        ring = np.array(ring)
        # smooth the radius profile around the ring (no dents), slight shaft rounding
        for _ in range(2): ring = 0.5 * ring + 0.25 * (np.roll(ring, 1) + np.roll(ring, -1))
        prev = ring
        pts = np.array([c + (math.cos(ph) * e1 + math.sin(ph) * e2) * (r + off) for ph, r in zip(phis, ring)])
        dirs = np.array([math.cos(ph) * e1 + math.sin(ph) * e2 for ph in phis])
        if z < 0.16:                                                      # flat bottom on the sole plane
            down = dirs[:, 2] < -0.35
            pts[down, 2] = np.maximum(zb(pts[down, 1]), 0.0)
            pts[:, 2] = np.maximum(pts[:, 2], zb(pts[:, 1]))
        rings.append(pts)
    R = np.array(rings)
    # toe: extend slightly and round off
    tip = C[-1] + T[-1] * 0.014; tip[2] = zb(tip[1]) + 0.016
    bm = bmesh.new()
    Vv = [[bm.verts.new(p) for p in ring] for ring in R]
    for k in range(len(R) - 1):
        for j in range(nphi):
            jj = (j + 1) % nphi
            bm.faces.new([Vv[k][j], Vv[k + 1][j], Vv[k + 1][jj], Vv[k][jj]])
    # toe cap: one inset ring then a fan
    cen = R[-1].mean(0); inset = [bm.verts.new(tuple(cen + (p - cen) * 0.55 + T[-1] * 0.010)) for p in R[-1]]
    for j in range(nphi):
        jj = (j + 1) % nphi; bm.faces.new([Vv[-1][j], inset[j], inset[jj], Vv[-1][jj]])
    tv = bm.verts.new(tuple(tip))
    for j in range(nphi):
        jj = (j + 1) % nphi; bm.faces.new([inset[j], tv, inset[jj]])
    for v in inset:
        v.co.z = max(v.co.z, zb(v.co.y))
    # rolled top hem + inner lining
    top = [e for e in bm.edges if e.is_boundary]
    c0 = C[0]; ax = T[0]
    r1 = bmesh.ops.extrude_edge_only(bm, edges=top); n1 = [g for g in r1["geom"] if isinstance(g, bmesh.types.BMVert)]
    for v in n1:
        p = np.array(v.co[:]); rad = p - c0 - ax * ((p - c0) @ ax); rad /= np.linalg.norm(rad)
        v.co = Vector(p - rad * 0.0045 + ax * 0.003)
    e1_ = [e for e in r1["geom"] if isinstance(e, bmesh.types.BMEdge) and all(v in n1 for v in e.verts)]
    r2 = bmesh.ops.extrude_edge_only(bm, edges=e1_)
    for v in [g for g in r2["geom"] if isinstance(g, bmesh.types.BMVert)]: v.co = Vector(np.array(v.co[:]) + ax * 0.04)
    upper_faces = len(bm.faces)
    # ---- outsole (forefoot + arch) following zb, 2.5 mm proud of the upper
    bot = []
    for k in range(len(R)):
        if C[k][2] > 0.16: continue
        P = R[k]; low = P[:, 2] <= zb(P[:, 1]) + 0.0015
        if low.sum() < 2: continue
        Pl = P[low]; bot.append((Pl[np.argmin(Pl[:, 0] * sgn)], Pl[np.argmax(Pl[:, 0] * sgn)]))
    sole_ids = []
    if bot:
        inner = [b[0] for b in bot]; outer = [b[1] for b in bot]
        inner.append(tip.copy()); outer.append(tip.copy())
        def lay(pts, dz, grow, sgx):
            out = []
            for p in pts:
                q = np.array(p, float); q[0] += sgx * grow; q[2] = zb(q[1]) + dz; out.append(bm.verts.new(tuple(q)))
            return out
        heel_front = BOOT["heel_y0"]
        oi_t = lay(inner, 0.0005, -0.0025 * sgn, 1); oo_t = lay(outer, 0.0005, 0.0025 * sgn, 1)
        oi_b = lay(inner, -BOOT["sole_t"], -0.0025 * sgn, 1); oo_b = lay(outer, -BOOT["sole_t"], 0.0025 * sgn, 1)
        for vl in (oi_b, oo_b):
            for v in vl: v.co.z = max(v.co.z, 0.0) if v.co.y < 0.0 else v.co.z
        n = len(inner)
        for k in range(n - 1):
            for quad in ([oi_t[k], oo_t[k], oo_t[k + 1], oi_t[k + 1]], [oi_b[k + 1], oo_b[k + 1], oo_b[k], oi_b[k]],
                         [oo_t[k], oo_b[k], oo_b[k + 1], oo_t[k + 1]], [oi_t[k + 1], oi_b[k + 1], oi_b[k], oi_t[k]]):
                try: f = bm.faces.new(quad); sole_ids.append(f)
                except ValueError: pass
        try: sole_ids.append(bm.faces.new([oi_t[0], oi_b[0], oo_b[0], oo_t[0]]))
        except ValueError: pass
    # ---- block heel: tapered box from the heel seat to the ground
    Pall = R[C[:, 2] < 0.16].reshape(-1, 3)
    hs = Pall[(Pall[:, 1] > BOOT["heel_y0"]) & (Pall[:, 2] <= zb(Pall[:, 1]) + 0.002)]
    if len(hs) == 0: hs = Pall[Pall[:, 1] > BOOT["heel_y0"]]
    xm, xw = (hs[:, 0].min() + hs[:, 0].max()) / 2, (hs[:, 0].max() - hs[:, 0].min()) * 0.5 * 0.80
    x0, x1 = xm - xw, xm + xw; y0, y1 = BOOT["heel_y0"], hs[:, 1].max() - 0.002
    ztop = zb(y0) + 0.0005; xc = (x0 + x1) / 2
    topq = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    botq = [(xc + (x - xc) * 0.82, y0 + 0.006 + (y - y0) * 0.80) for x, y in topq]
    def rr(q, z, r=0.006):
        """rounded-rectangle outline (back corners rounded)."""
        (ax_, ay), (bx, by) = q[0], q[2]; pts = [(ax_, ay), (bx, ay)]
        for k in range(4):
            a = k / 3 * math.pi / 2; pts.append((bx - r + r * math.cos(a), by - r + r * math.sin(a)))
        for k in range(4):
            a = math.pi / 2 + k / 3 * math.pi / 2; pts.append((ax_ + r + r * math.cos(a), by - r + r * math.sin(a)))
        return [bm.verts.new((x, y, z)) for x, y in pts]
    Tq = rr(topq, ztop); Bq = rr(botq, 0.0)
    heel_faces = []
    for k in range(len(Tq)):
        kk = (k + 1) % len(Tq); heel_faces.append(bm.faces.new([Tq[k], Bq[k], Bq[kk], Tq[kk]]))
    cap_b = bm.faces.new(list(reversed(Bq))); cap_t = bm.faces.new(Tq)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ids = np.zeros(len(bm.faces)); bm.faces.ensure_lookup_table()
    for f in sole_ids: ids[f.index] = 2
    ids[cap_b.index] = 2
    me = bpy.data.meshes.new(f"_boot_{sgn}"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(f"_boot_{sgn}", me); bpy.context.scene.collection.objects.link(o)
    set_face_ids(me, ids); me.materials.append(gear_material())
    for p in me.polygons: p.use_smooth = True
    # sharp edges on the heel block / sole rim for the bevel + weighted normals
    return o

def boots(ob, LM, name="boots_01"):
    for n in (name, "_boot_1", "_boot_-1"):
        o = bpy.data.objects.get(n)
        if o: bpy.data.objects.remove(o)
    R = boot_side(ob, 1, LM); L = boot_side(ob, -1, LM)
    bpy.ops.object.select_all(action='DESELECT'); R.select_set(True); L.select_set(True)
    bpy.context.view_layer.objects.active = R; bpy.ops.object.join()
    R.name = name; R.data.name = name
    add_mods(R, bevel=0.0015, segs=2, angle=50)
    return R

NS.update(boots=boots, boot_side=boot_side, zb=zb)

def push_out(ob_gear, bvh, off, region, iters=4, smooth=2):
    """move gear verts (in `region(co)->bool`) outside the body surface by `off` (nearest-point test)."""
    me = ob_gear.data
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    sel = [v for v in bm.verts if region(np.array(v.co[:]))]
    moved = 0
    for it in range(iters):
        for v in sel:
            loc, nrm, fi, d = bvh.find_nearest(v.co)
            if loc is None: continue
            dv = v.co - loc
            inside = dv.dot(nrm) < 0
            if inside or d < off:
                v.co = loc + nrm * off; moved += 1
        for _ in range(smooth):
            new = {}
            for v in sel:
                nb = [e.other_vert(v).co for e in v.link_edges]
                if nb: new[v] = v.co * 0.5 + sum(nb, Vector()) / len(nb) * 0.5
            for v, c in new.items(): v.co = c
    bm.to_mesh(me); bm.free(); me.update()
    return moved

NS.update(push_out=push_out)

# ------------------------------------------------------------------ helpers for bands around the torso / neck
def first_hit(bvh, o, d, far=0.3):
    loc, n, i, dist = bvh.ray_cast(Vector(o), Vector(d).normalized(), far)
    return None if loc is None else (np.array(loc[:]), np.array(n[:]), dist)

def axis_centre(co, part, z, xmax=0.07, dz=0.012):
    s = co[(part == 0) & (np.abs(co[:, 2] - z) < dz) & (np.abs(co[:, 0]) < xmax)]
    return np.array([0.0, (s[:, 1].min() + s[:, 1].max()) / 2, z])

def snap_button(bm, c, nrm, r=0.0055, h=0.0022, seg=12):
    """silver snap: low cylinder + dome, facing nrm. returns faces."""
    nrm = np.array(nrm) / np.linalg.norm(nrm); u = np.cross(nrm, [0, 0, 1.0])
    if np.linalg.norm(u) < 1e-3: u = np.cross(nrm, [1.0, 0, 0])
    u /= np.linalg.norm(u); w = np.cross(nrm, u)
    ring = lambda rr, hh: [bm.verts.new(tuple(c + nrm * hh + (math.cos(a) * u + math.sin(a) * w) * rr))
                           for a in np.linspace(0, 2 * np.pi, seg, endpoint=False)]
    R0 = ring(r, -0.0005); R1 = ring(r, h * 0.6); R2 = ring(r * 0.75, h); top = bm.verts.new(tuple(c + nrm * (h + 0.0012)))
    F = []
    for A, B in ((R0, R1), (R1, R2)):
        for k in range(seg):
            kk = (k + 1) % seg; F.append(bm.faces.new([A[k], A[kk], B[kk], B[k]]))
    for k in range(seg): F.append(bm.faces.new([R2[k], R2[(k + 1) % seg], top]))
    return F

# ------------------------------------------------------------------ collar_01
COLLAR = dict(nphi=36, h=0.052, gap_deg=5.0, off_base=0.0040, off_top=0.0095, thick=0.0030)

def collar(src, name="collar_01"):
    co, vn, part = body_arrays(src)
    bvh = bvh_parts(src, (0, 1), cond=lambda c: 1.36 < c[2] < 1.56)
    nphi = COLLAR["nphi"]; g = math.radians(COLLAR["gap_deg"])
    phis = np.linspace(g, 2 * np.pi - g, nphi)                       # 0 = front centre (-y), C-shape open at the front
    nrow = 5
    O = []; I = []
    for ph in phis:
        zb_ = 1.428 - 0.012 * math.cos(ph)                                # lower at the front, higher at the back
        colO = []; colI = []
        for k in range(nrow):
            f = k / (nrow - 1); z = zb_ + COLLAR["h"] * f
            c = axis_centre(co, part, z, dz=0.015)
            d = np.array([math.sin(ph), -math.cos(ph), 0.0])
            hit = first_hit(bvh, c, d, 0.15)
            r = np.linalg.norm(hit[0] - c) if hit else 0.055
            r = min(r, 0.075)
            off = COLLAR["off_base"] + (COLLAR["off_top"] - COLLAR["off_base"]) * f ** 1.3
            colO.append(c + d * (r + off)); colI.append(c + d * (r + off - COLLAR["thick"]))
        O.append(colO); I.append(colI)
    O = np.array(O); I = np.array(I)
    # smooth along phi (low-poly neck is faceted)
    for _ in range(7):
        O[1:-1] = 0.5 * O[1:-1] + 0.25 * (O[:-2] + O[2:]); I[1:-1] = 0.5 * I[1:-1] + 0.25 * (I[:-2] + I[2:])
    bm = bmesh.new()
    VO = [[bm.verts.new(tuple(p)) for p in col] for col in O]; VI = [[bm.verts.new(tuple(p)) for p in col] for col in I]
    for i in range(nphi - 1):
        for k in range(nrow - 1):
            bm.faces.new([VO[i][k], VO[i + 1][k], VO[i + 1][k + 1], VO[i][k + 1]])
            bm.faces.new([VI[i][k + 1], VI[i + 1][k + 1], VI[i + 1][k], VI[i][k]])
        bm.faces.new([VO[i][-1], VO[i + 1][-1], VI[i + 1][-1], VI[i][-1]])           # top rim
        bm.faces.new([VI[i][0], VI[i + 1][0], VO[i + 1][0], VO[i][0]])               # bottom rim
    for i in (0, nphi - 1):                                                          # front edges
        for k in range(nrow - 1):
            try: bm.faces.new([VO[i][k], VO[i][k + 1], VI[i][k + 1], VI[i][k]])
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    nf = len(bm.faces)
    # snap on the wearer's right front panel
    i = 2; c = (O[i][1] + O[i][2]) / 2 * 0.5 + (O[i][2] + O[i][3]) / 2 * 0.5
    nrm = c - axis_centre(co, part, c[2], dz=0.015); nrm[2] = 0
    sf = snap_button(bm, c, nrm, r=0.0050)
    ids = np.full(len(bm.faces), 3.0); ids[nf:] = 1
    o = finish(bm, name); set_face_ids(o.data, ids)
    add_mods(o, bevel=0.0008, segs=2, angle=60)
    return o

# ------------------------------------------------------------------ zip_01 (tape + teeth ridge + slider + pull)
def zip_line(src, z_top, z_end=0.835, name="zip_01", step=0.008):
    bvh = bvh_parts(src, (0,))
    pts = []; nrms = []
    for z in np.arange(z_top, z_end, -step):
        hit = first_hit(bvh, (0, -0.4, z), (0, 1, 0), 0.6)
        if hit: pts.append(hit[0]); nrms.append(hit[1])
    P = np.array(pts); N = np.array(nrms); N[:, 0] = 0; N /= np.linalg.norm(N, axis=1, keepdims=True)
    for _ in range(2): N[1:-1] = (N[:-2] + N[1:-1] * 2 + N[2:]) / 4
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    prof = [(-0.0050, 0.0006), (-0.0020, 0.0013), (-0.0012, 0.0021), (0.0012, 0.0021), (0.0020, 0.0013), (0.0050, 0.0006)]
    bm = bmesh.new(); rows = []
    for p, n in zip(P, N):
        rows.append([bm.verts.new(tuple(p + np.array([x, 0, 0]) + n * h)) for x, h in prof])
    ids = []
    for k in range(len(rows) - 1):
        for j in range(len(prof) - 1):
            bm.faces.new([rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]])
            ids.append(0.0)
    # bottom stop (small metal block)
    nf = len(bm.faces)
    c = P[-1] + N[-1] * 0.0018
    stop = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    for v in stop: v.co = Vector(c + np.array([v.co.x * 0.006, v.co.y * 0.003, v.co.z * 0.005]))
    # slider + pull at the top (just below the collar)
    p0, n0 = P[1], N[1]
    sl = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    for v in sl: v.co = Vector(p0 + n0 * 0.003 + np.array([v.co.x * 0.0095, v.co.y * 0.004, v.co.z * 0.012]))
    # pull tab: rounded plate hanging down from the slider
    tb = p0 + n0 * 0.0055 + np.array([0, 0, -0.006])
    outline = []
    for a in np.linspace(0, np.pi, 6): outline.append((math.cos(a) * 0.0045, -0.020 - math.sin(a) * 0.0045))
    outline = [(0.0040, 0.0)] + outline + [(-0.0040, 0.0)]
    F = [bm.verts.new(tuple(tb + np.array([x, 0, z]) + n0 * 0.0)) for x, z in outline]
    B = [bm.verts.new(tuple(tb + np.array([x, 0, z]) + n0 * 0.0016)) for x, z in outline]
    bm.faces.new(F); bm.faces.new(list(reversed(B)))
    for k in range(len(F)):
        kk = (k + 1) % len(F); bm.faces.new([F[k], F[kk], B[kk], B[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ids = ids + [1.0] * (len(bm.faces) - len(ids))
    o = finish(bm, name); set_face_ids(o.data, ids)
    add_mods(o, bevel=0.0004, segs=1, angle=50)
    return o, P

# ------------------------------------------------------------------ belt_01
BELT = dict(z=1.112, h=0.034, nphi=48, off=0.0032, thick=0.0035)

def belt(src, name="belt_01"):
    co, vn, part = body_arrays(src)
    bvh = bvh_parts(src, (0,), cond=lambda c: 1.0 < c[2] < 1.25)
    zc = BELT["z"]; h = BELT["h"]; nphi = BELT["nphi"]
    phis = np.linspace(0, 2 * np.pi, nphi, endpoint=False)
    zs = [zc - h / 2, zc, zc + h / 2]
    O = np.zeros((nphi, 3, 3))
    for i, ph in enumerate(phis):
        d = np.array([math.sin(ph), -math.cos(ph), 0.0])
        for k, z in enumerate(zs):
            c = axis_centre(co, part, z, xmax=0.2, dz=0.02)
            r = outer_hit(bvh, c, d, far=0.3) or 0.12
            O[i, k] = c + d * r
    # belt hugs the waist: each row follows its own body radius (slightly conical, like a real belt on a waist);
    # the middle row is blended toward the mean of top/bottom so the band stays straight in section
    cen = np.array([axis_centre(co, part, zc, xmax=0.2, dz=0.02)])
    O[:, 1] = 0.5 * O[:, 1] + 0.25 * (O[:, 0] + O[:, 2])
    for _ in range(2): O = 0.5 * O + 0.25 * (np.roll(O, 1, 0) + np.roll(O, -1, 0))
    rad = O - cen[0]; rad[..., 2] = 0; rad /= np.linalg.norm(rad, axis=-1, keepdims=True)
    Ou = O + rad * (BELT["off"] + BELT["thick"]); Iu = O + rad * BELT["off"]
    bm = bmesh.new()
    VO = [[bm.verts.new(tuple(p)) for p in r] for r in Ou]; VI = [[bm.verts.new(tuple(p)) for p in r] for r in Iu]
    for i in range(nphi):
        j = (i + 1) % nphi
        for k in range(2):
            bm.faces.new([VO[i][k], VO[j][k], VO[j][k + 1], VO[i][k + 1]])
            bm.faces.new([VI[i][k + 1], VI[j][k + 1], VI[j][k], VI[i][k]])
        bm.faces.new([VO[i][2], VO[j][2], VI[j][2], VI[i][2]]); bm.faces.new([VI[i][0], VI[j][0], VO[j][0], VO[i][0]])
    nf = len(bm.faces)
    # buckle: rectangular frame + centre bar + prong at the front centre
    front = Ou[0, 1]; nrm = rad[0, 1]; ux = np.array([1.0, 0, 0]); uz = np.array([0, 0, 1.0])
    W_, H_, bar, th = 0.054, 0.044, 0.0065, 0.0042
    def box(c, sx, sz, sy):
        vs = bmesh.ops.create_cube(bm, size=1.0)["verts"]
        for v in vs: v.co = Vector(c + ux * v.co.x * sx + uz * v.co.z * sz + nrm * v.co.y * sy)
    base = front + nrm * (th / 2 + 0.0005)
    box(base + uz * (H_ / 2 - bar / 2), W_, bar, th); box(base - uz * (H_ / 2 - bar / 2), W_, bar, th)
    box(base + ux * (W_ / 2 - bar / 2), bar, H_, th); box(base - ux * (W_ / 2 - bar / 2), bar, H_, th)

    box(base + nrm * 0.0010 - ux * 0.009, W_ * 0.62, 0.0034, 0.0026)                         # prong
    ids = np.zeros(len(bm.faces)); ids[nf:] = 1
    # keeper loop next to the buckle (leather)
    nk = len(bm.faces)
    box(Ou[3, 1] + rad[3, 1] * 0.0015, 0.012, h + 0.004, 0.003)
    ids = np.concatenate([ids[:nk], np.zeros(len(bm.faces) - nk)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = finish(bm, name); set_face_ids(o.data, ids)
    add_mods(o, bevel=0.0009, segs=2, angle=50)
    return o

NS.update(collar=collar, zip_line=zip_line, belt=belt, snap_button=snap_button)
