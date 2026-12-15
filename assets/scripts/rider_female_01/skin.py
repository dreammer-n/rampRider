"""Skin every rider mesh to rig_rider (weights from rig.py source weights + per-asset rules)."""
import bpy
import numpy as np
from mathutils import Vector

def run(RG, rig):
    ALL = RG["ALL"]; MAIN = RG["MAIN"]; ss = RG["ss"]
    src = bpy.data.objects["_body_src"]
    sco, sE, spart, Wm = RG["source_weights"](src)
    Ws = np.zeros((len(sco), len(ALL))); Ws[:, :len(MAIN)] = Wm
    stris = RG["tris_of"](src)
    stris = stris[~np.isin(spart[stris], [2, 3]).any(1)]          # old hair of the source is not a transfer target
    JJ = RG["joints"](); rep = {}

    def tr(o):
        co, E = RG["mesh_arrays"](o); return co, E, RG["transfer"](sco, stris, Ws, co)

    def soft(co, W, body=True):
        for s in ("L", "R"):
            sg = 1 if s == "L" else -1
            W = RG["add_soft"](co, W, ALL, (0.085 * sg, -0.106, 1.282), 0.080, 0.80, f"chest_soft_{s}",
                               extra_mask=(co[:, 1] < -0.02) * (sg * co[:, 0] > 0.01))
            W = RG["add_soft"](co, W, ALL, (0.080 * sg, 0.113, 0.920), 0.090, 0.70, f"glute_soft_{s}",
                               extra_mask=(co[:, 1] > 0.02) * (sg * co[:, 0] > 0.01))
        return W

    def fin(o, W, E=None, smooth=0, keep=None):
        if keep: W = RG["renorm"](W, ALL, keep)
        if smooth and E is not None and len(E):
            m = (W > 0).astype(float) if keep is None else np.array([b in keep for b in ALL], float)[None, :].repeat(len(W), 0)
            W = RG["smooth_w"](W, E, iters=smooth, alpha=0.5, mask=m if keep else None)
        W = RG["limit4"](W)
        RG["write_groups"](o, ALL, W, rig)
        nz = (W > 0.002).sum(1); rep[o.name] = (len(W), int(nz.max()), float(np.abs(W.sum(1) - 1).max()))
        return W

    # body / suit
    o = bpy.data.objects["body_female"]; co, E, W = tr(o); W = soft(co, W)
    W = RG["smooth_w"](W, E, iters=2, alpha=0.5)
    # sleeve under the glove cuff and leg inside the boot shaft move exactly like the gear over them
    bpart = np.empty(len(co), np.int32); o.data.attributes["part"].data.foreach_get("value", bpart)
    for s in ("L", "R"):
        sg = 1 if s == "L" else -1; side = sg * co[:, 0] > 0.02
        h, t = JJ[f"forearm_{s}"]; wr = np.array(t); ax = np.array(t) - np.array(h); ax /= np.linalg.norm(ax)
        u = (co - wr) @ ax
        m = side & (bpart == 4) & (u > -0.21)
        R = np.zeros((m.sum(), len(ALL))); f = ss(-0.030, 0.012, u[m])
        R[:, ALL.index(f"hand_{s}")] = f; R[:, ALL.index(f"forearm_{s}")] = 1 - f
        mix = ss(-0.21, -0.17, u[m])[:, None]; W[m] = W[m] * (1 - mix) + R * mix
        m = side & (co[:, 2] < 0.56) & (co[:, 2] > 0.30)
        R = np.zeros((m.sum(), len(ALL))); R[:, ALL.index(f"shin_{s}")] = 1
        mix = ss(0.555, 0.495, co[m, 2])[:, None]; W[m] = W[m] * (1 - mix) + R * mix
    fin(o, W)
    # collar: neck/chest only, smooth
    o = bpy.data.objects["collar_01"]; co, E, W = tr(o); fin(o, W, E, smooth=6, keep=["neck", "chest"])
    # zip: torso chain, each loose piece (pull/slider) rigid
    o = bpy.data.objects["zip_01"]; co, E, W = tr(o)
    W = RG["renorm"](W, ALL, ["chest", "spine", "pelvis", "neck"])
    comp = components(len(co), E)
    for c in np.unique(comp):
        idx = np.where(comp == c)[0]
        if np.ptp(co[idx, 2]) < 0.06: W[idx] = W[idx].mean(0)
    fin(o, W)
    # belt: pelvis/spine only, uniform across the belt height (no shear), smoothed around
    o = bpy.data.objects["belt_01"]; co, E, W = tr(o)
    W = RG["renorm"](W, ALL, ["pelvis", "spine"])
    ang = np.round(np.degrees(np.arctan2(co[:, 0], -co[:, 1])) / 6).astype(int)
    for a in np.unique(ang):
        idx = np.where(ang == a)[0]; W[idx] = W[idx].mean(0)
    fin(o, W, E, smooth=6, keep=["pelvis", "spine"])
    # gloves: forearm/hand; fingers + palm rigid to hand, blend across the wrist only
    o = bpy.data.objects["gloves_01"]; co, E, W = tr(o); W2 = np.zeros_like(W)
    for s in ("L", "R"):
        sg = 1 if s == "L" else -1; m = sg * co[:, 0] > 0
        h, t = JJ[f"forearm_{s}"]; wr = np.array(t); ax = np.array(t) - np.array(h); ax /= np.linalg.norm(ax)
        u = (co[m] - wr) @ ax                      # >0 past the wrist
        f = ss(-0.030, 0.012, u)
        W2[m, ALL.index(f"hand_{s}")] = f; W2[m, ALL.index(f"forearm_{s}")] = 1 - f
    fin(o, W2)
    # boots: shin/foot only; shaft rigid to shin, blend over the ankle, foot part rigid
    o = bpy.data.objects["boots_01"]; co, E, W = tr(o); W2 = np.zeros_like(W)
    for s in ("L", "R"):
        sg = 1 if s == "L" else -1; m = sg * co[:, 0] > 0
        ank = np.array(JJ[f"foot_{s}"][0])
        fz = ss(ank[2] + 0.045, ank[2] - 0.020, co[m, 2])
        fy = ss(ank[1] - 0.030, ank[1] - 0.075, co[m, 1]) * ss(ank[2] + 0.06, ank[2] + 0.0, co[m, 2])
        f = np.maximum(fz, fy)
        W2[m, ALL.index(f"foot_{s}")] = f; W2[m, ALL.index(f"shin_{s}")] = 1 - f
    fin(o, W2)
    # hair: cap -> head; ponytail -> head / hair_tail_1 / hair_tail_2 along its length
    o = bpy.data.objects["hair_female_01"]; co, E = RG["mesh_arrays"](o)
    part = np.empty(len(co), np.int32); o.data.attributes["part"].data.foreach_get("value", part)
    W = np.zeros((len(co), len(ALL))); W[:, ALL.index("head")] = 1
    p = part == 3
    h1, t1 = [np.array(x) for x in JJ["hair_tail_1"]]; h2, t2 = [np.array(x) for x in JJ["hair_tail_2"]]
    L1 = np.linalg.norm(t1 - h1); L2 = np.linalg.norm(t2 - h2)
    d1, s1 = RG["seg_dist"](co[p], h1, t1); d2, s2 = RG["seg_dist"](co[p], h2, t2)
    s = np.where(d1 <= d2, s1 * L1, L1 + s2 * L2) / (L1 + L2)       # 0 at the tie .. 1 at the tip
    wh = ss(0.12, 0.0, s); w2 = ss(0.30, 0.80, s); w1 = np.clip(1 - wh - w2, 0, 1)
    Wp = np.zeros((p.sum(), len(ALL)))
    Wp[:, ALL.index("head")] = wh; Wp[:, ALL.index("hair_tail_1")] = w1; Wp[:, ALL.index("hair_tail_2")] = w2
    W[p] = Wp
    msk = np.zeros_like(W); msk[:, [ALL.index("head"), ALL.index("hair_tail_1"), ALL.index("hair_tail_2")]] = 1
    msk[~p] = 0; msk[~p, ALL.index("head")] = 1
    W = RG["smooth_w"](W, E, iters=4, alpha=0.5, mask=msk)
    fin(o, W)
    return rep

def components(n, E):
    par = np.arange(n)
    def f(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b in E:
        ra, rb = f(a), f(b)
        if ra != rb: par[ra] = rb
    return np.array([f(i) for i in range(n)])

def parent_rigid(rig, names=("helmet_retro_01", "goggles_01"), bone="head"):
    out = []
    for n in names:
        o = bpy.data.objects.get(n)
        if not o: continue
        mw = o.matrix_world.copy()
        o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bone
        bpy.context.view_layer.update()
        o.matrix_world = mw; out.append(n)
    return out

NS = dict(run=run, parent_rigid=parent_rigid, components=components)
