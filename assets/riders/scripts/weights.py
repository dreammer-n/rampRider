"""Weight post-process for rider bodies: Laplacian smoothing, pelvis crotch support,
shoulder blend widening, then limit-4 + normalise (glTF linear skinning)."""
import bpy, bmesh, math
from mathutils import Vector

def get_w(ob):
    names = [g.name for g in ob.vertex_groups]; n = len(ob.data.vertices)
    W = [dict() for _ in range(n)]
    for v in ob.data.vertices:
        for g in v.groups:
            if g.weight > 1e-6: W[v.index][names[g.group]] = g.weight
    return names, W

def set_w(ob, W, limit=4):
    for g in ob.vertex_groups: g.remove(range(len(ob.data.vertices)))
    G = {g.name: g for g in ob.vertex_groups}
    for i, d in enumerate(W):
        it = sorted(d.items(), key=lambda kv: -kv[1])[:limit]
        s = sum(w for _, w in it) or 1.0
        for n, w in it:
            if w / s > 1e-4: G[n].add([i], w / s, 'REPLACE')

def smooth(ob, W, iters, alpha, mask=None):
    me = ob.data; nb = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices; nb[a].append(b); nb[b].append(a)
    for _ in range(iters):
        NW = []
        for i, d in enumerate(W):
            if mask is not None and not mask[i]: NW.append(d); continue
            acc = {}
            for j in nb[i]:
                for k, w in W[j].items(): acc[k] = acc.get(k, 0.0) + w
            m = len(nb[i]) or 1; out = {}
            for k in set(d) | set(acc):
                out[k] = (1 - alpha) * d.get(k, 0.0) + alpha * acc.get(k, 0.0) / m
            NW.append(out)
        W = NW
    return W

def process(ob, rig, S):
    names, W = get_w(ob)
    V = [v.co.copy() for v in ob.data.vertices]
    P = S["rigp"]; hipz = P["hip"][2]; J = Vector(S["shoulder"])
    # 1) global gentle smoothing (wider joint transitions, no hard bands)
    W = smooth(ob, W, 6, 0.5)
    # 2) shoulder zone: stronger smoothing in a sphere around each shoulder joint
    mask = [((Vector((abs(p.x), p.y, p.z)) - J).length < 0.16) for p in V]
    W = smooth(ob, W, 12, 0.5, mask)
    mask2 = [((Vector((abs(p.x), p.y, p.z)) - (J + Vector((-0.02, 0, -0.05)))).length < 0.09) for p in V]
    W = smooth(ob, W, 25, 0.6, mask2)
    # 3) crotch / inner-thigh root: pelvis takes over near the midline so the thighs don't tear it
    for i, p in enumerate(V):
        if p.z < hipz + 0.03 and abs(p.x) < 0.09 and p.z > hipz - 0.16:
            f = (1 - abs(p.x) / 0.09) ** 0.7 * min(1.0, (p.z - (hipz - 0.16)) / 0.08)
            d = W[i]; s = sum(d.values()) or 1.0
            for k in d: d[k] *= (1 - 0.8 * f)
            d["pelvis"] = d.get("pelvis", 0.0) + 0.8 * f * s
    W = smooth(ob, W, 3, 0.5, [abs(p.x) < 0.10 and p.z < hipz + 0.06 for p in V])
    # 4) bust / pec lock: front-of-chest verts belong to the chest, never to the arm
    BU = S.get("bust")
    for i, p in enumerate(V):
        if BU:
            c = BU["c"]; q = ((abs(p.x) - c[0]) / (BU["r"][0] * 1.35)) ** 2 + ((p.y - c[1]) / (BU["r"][1] * 1.2)) ** 2 + \
                ((p.z - c[2]) / ((BU["rz_up"] if p.z > c[2] else BU["rz_dn"]) * 1.25)) ** 2
            f = max(0.0, 1.0 - q)
        else:
            f = 1.0 if (p.y < -0.06 and abs(p.x) < J.x - 0.05 and J.z - 0.20 < p.z < J.z + 0.05) else 0.0
        if f > 0:
            d = W[i]; s = sum(d.values()) or 1.0
            arm = sum(w for k, w in d.items() if k.startswith(("upperarm", "forearm", "hand")))
            if arm > 0:
                take = arm * min(1.0, 1.5 * f)
                for k in list(d):
                    if k.startswith(("upperarm", "forearm", "hand")): d[k] *= (1 - min(1.0, 1.5 * f))
                d["chest"] = d.get("chest", 0.0) + take
    set_w(ob, W)
    return sum(1 for d in W if not d)

NS = dict(process=process)
