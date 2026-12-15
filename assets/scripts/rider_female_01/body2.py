"""Body pass 2 (pre step 7): fuller athletic build + longer arms, matching female_on_bike_ref / proportion detail.
Everything is computed on _body_src (full body incl. hands + lower legs) in the A-pose rest:
  1. fullness: displacement along the vertex normal, amplitude from per-bone muscle profiles (weights from the
     distance-to-bone source weights), Laplacian-smoothed;
  2. arm retarget: linear-blend 'rest retarget' - upper arm and forearm stretched along their own axis
     (shoulder->wrist 0.378 -> ~0.51 m), the hand moved rigidly, the whole arm shifted out for broader shoulders.
The resulting src displacement is carried to every other rider mesh by nearest-surface barycentric transfer
(gear keeps its offset from the skin). Original positions are stored once in attribute 'co_b1' so it re-runs clean."""
import bpy, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

MESHES = ["body_female", "belt_01", "boots_01", "collar_01", "gloves_01", "zip_01", "hair_female_01"]
ARM = dict(upper=0.290, fore=0.220, shoulder_dx=0.018)
# muscle profile per bone: list of (amp m, t centre, t width, facing) ; facing: None | 'out' | 'front' | 'back' | 'in'
PROFILE = dict(
    upperarm=[(0.0135, 0.5, 9.0, None), (0.0165, 0.10, 0.18, "out"), (0.0075, 0.10, 0.16, "front"), (0.0075, 0.10, 0.16, "back"),
              (0.0080, 0.55, 0.22, "front"), (0.0085, 0.45, 0.26, "back")],
    forearm=[(0.0065, 0.5, 9.0, None), (0.0100, 0.28, 0.22, None)],
    thigh=[(0.0115, 0.5, 9.0, None), (0.0090, 0.42, 0.28, "front"), (0.0075, 0.30, 0.30, "out")],
    shin=[(0.0060, 0.5, 9.0, None), (0.0150, 0.28, 0.17, "back"), (0.0060, 0.28, 0.17, "out")],
    neck=[(0.0065, 0.5, 9.0, None)],
    chest=[(0.0085, 0.5, 9.0, None), (0.0080, 0.75, 0.25, "back")],
    spine=[(0.0055, 0.5, 9.0, None)],
    pelvis=[(0.0050, 0.5, 9.0, None)],
)
IN_DAMP = dict(thigh=0.30, upperarm=0.45, forearm=0.7, shin=0.6)      # inner side scale (legs touch, arm vs torso)
EXTRA = dict(
    traps=dict(z=1.430, wz=0.045, x0=0.035, x1=0.085, x2=0.175, amt=0.015),
    bust=dict(c=(0.085, -0.082, 1.262), r=(0.075, 0.072, 0.075), amt=0.008),
    glutes=dict(c=(0.078, 0.112, 0.890), r=(0.085, 0.080, 0.095), amt=0.013),
    waist=dict(z=1.095, wz=0.050, keep=0.85),
    # side-facing fill (athletic torso: thicker obliques/lats, less wasp-waist), list of (z, wz, amt)
    sides=[(1.090, 0.075, 0.014), (1.250, 0.070, 0.014), (0.920, 0.060, 0.012)],        # damp the general fullness at the waist (keep it defined)
)

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def gauss(x, c, w): return np.exp(-((x - c) / w) ** 2)

def base(n): return n[:-2] if n[-2:] in ("_L", "_R") else n

def stored(o):
    me = o.data; n = len(me.vertices)
    a = me.attributes.get("co_b1")
    if a is None:
        a = me.attributes.new("co_b1", 'FLOAT_VECTOR', 'POINT')
        co = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co); a.data.foreach_set("vector", co)
    co = np.empty(n * 3, np.float32); a.data.foreach_get("vector", co)
    return co.reshape(n, 3).astype(np.float64)

def vnormals(co, tris):
    n = np.zeros_like(co)
    fn = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    for k in range(3): np.add.at(n, tris[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)

def facing_w(rhat, bone, s, facing):
    out = np.array([s, 0.0, 0.0]); front = np.array([0, -1.0, 0]); back = -front
    if facing is None: return np.ones(len(rhat))
    d = dict(out=out, front=front, back=back, **{"in": -out})[facing]
    return np.clip(rhat @ d, 0, 1) ** 1.2

def fullness(co, W, bones, JJ, part, tris, E):
    """normal-direction amplitude field on the source body."""
    N = vnormals(co, tris); A = np.zeros(len(co))
    for j, b in enumerate(bones):
        bb = base(b)
        if bb not in PROFILE: continue
        s = -1.0 if b.endswith("_R") else 1.0
        h, t = (np.array(x) for x in JJ[b]); ab = t - h; L = np.linalg.norm(ab); ax = ab / L
        rel = co - h; u = (rel @ ax) / L
        rad = rel - np.outer(u * L, ax); rhat = rad / (np.linalg.norm(rad, axis=1, keepdims=True) + 1e-9)
        amp = np.zeros(len(co))
        for a, c, w, f in PROFILE[bb]:
            amp += a * gauss(u, c, w) * facing_w(rhat, b, s, f)
        if bb in IN_DAMP:
            inner = np.clip(rhat @ np.array([-s, 0, 0]), 0, 1)
            amp *= 1 - (1 - IN_DAMP[bb]) * inner
        A += W[:, j] * amp
    X, Y, Z = co[:, 0], co[:, 1], co[:, 2]; ax_ = np.abs(X)
    wz = EXTRA["waist"]; A *= 1 - (1 - wz["keep"]) * gauss(Z, wz["z"], wz["wz"]) * (part == 0)
    tr = EXTRA["traps"]
    A += tr["amt"] * gauss(Z, tr["z"], tr["wz"]) * ss(tr["x0"], tr["x1"], ax_) * ss(tr["x2"], tr["x1"], ax_) * ss(-0.02, 0.03, Y) * (part == 0)
    for key, sy in (("bust", -1), ("glutes", 1)):
        G = EXTRA[key]
        for sx in (1, -1):
            c = np.array([G["c"][0] * sx, G["c"][1], G["c"][2]]); r = np.array(G["r"])
            dist = np.linalg.norm((co - c) / r, axis=1)
            f = np.clip(1 - dist ** 2, 0, 1) ** 2 * (np.sign(X) == sx) * (part == 0) * ss(0.0, 0.5, N[:, 1] * sy)
            A += G["amt"] * f
    for z0, w0, amt in EXTRA["sides"]:
        A += amt * gauss(Z, z0, w0) * np.clip(np.abs(N[:, 0]), 0, 1) ** 1.5 * (part == 0) * ss(0.03, 0.07, ax_)
    hand_head = np.zeros(len(co))
    for j, b in enumerate(bones):
        if base(b) in ("head", "hand", "foot"): hand_head += W[:, j]
    A *= np.clip(1 - hand_head, 0, 1) * np.isin(part, (0, 4, 6, 7, 1))
    A *= np.where(part == 1, ss(1.50, 1.47, Z), 1.0)         # neck yes, face/skull no
    D = N * A[:, None]
    for _ in range(4):                                          # Laplacian smooth of the displacement
        S = np.zeros_like(D); c = np.zeros(len(D))
        np.add.at(S, E[:, 0], D[E[:, 1]]); np.add.at(S, E[:, 1], D[E[:, 0]]); np.add.at(c, E[:, 0], 1); np.add.at(c, E[:, 1], 1)
        D = 0.5 * D + 0.5 * np.where(c[:, None] > 0, S / np.maximum(c, 1)[:, None], D)
    return D, A

def arm_targets(JJ):
    """new joint positions for the arm chain (left side; right mirrored)."""
    out = {}
    for s, sg in (("L", 1), ("R", -1)):
        S, E = (np.array(x) for x in JJ[f"upperarm_{s}"]); _, Wr = (np.array(x) for x in JJ[f"forearm_{s}"])
        _, Ht = (np.array(x) for x in JJ[f"hand_{s}"])
        du = (E - S) / np.linalg.norm(E - S); df = (Wr - E) / np.linalg.norm(Wr - E)
        sh = np.array([sg * ARM["shoulder_dx"], 0, 0])
        E2 = S + du * ARM["upper"]; W2 = E2 + df * ARM["fore"]
        out[s] = dict(S=S, E=E, W=Wr, H=Ht, S2=S + sh, E2=E2 + sh, W2=W2 + sh, H2=Ht + (W2 - Wr) + sh,
                      su=ARM["upper"] / np.linalg.norm(E - S), sf=ARM["fore"] / np.linalg.norm(Wr - E), du=du, df=df, sh=sh)
    return out

def retarget(co, W, bones, T):
    """LBS of per-bone rest transforms (stretch along the bone axis)."""
    out = np.zeros_like(co); wsum = np.zeros(len(co))
    for j, b in enumerate(bones):
        w = W[:, j]
        if not (w > 0).any(): continue
        bb, s = base(b), b[-1]
        if bb == "upperarm":
            t = T[s]; rel = co - t["S"]; a = rel @ t["du"]
            p = t["S"] + t["sh"] + rel + np.outer(a * (t["su"] - 1), t["du"])
        elif bb == "forearm":
            t = T[s]; rel = co - t["E"]; a = rel @ t["df"]
            p = t["E2"] + rel + np.outer(a * (t["sf"] - 1), t["df"])
        elif bb == "hand":
            t = T[s]; p = co + (t["W2"] - t["W"])
        else:
            p = co
        out += w[:, None] * p; wsum += w
    return out / np.maximum(wsum, 1e-9)[:, None]

def tris_np(o):
    me = o.data; me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get("vertices", t); return t.reshape(-1, 3)

def edges_np(o):
    ev = np.empty(len(o.data.edges) * 2, np.int64); o.data.edges.foreach_get("vertices", ev); return ev.reshape(-1, 2)

def carry(src_co, src_tris, Dsrc, P):
    bvh = BVHTree.FromPolygons([Vector(c) for c in src_co], src_tris.tolist())
    out = np.zeros_like(P)
    for i, p in enumerate(P):
        loc, n, fi, d = bvh.find_nearest(Vector(p))
        a, b, c = src_tris[fi]
        bc = barycentric_transform(loc, Vector(src_co[a]), Vector(src_co[b]), Vector(src_co[c]),
                                   Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
        w = np.clip(np.array(bc[:]), 0, None); w /= max(w.sum(), 1e-9)
        out[i] = w[0] * Dsrc[a] + w[1] * Dsrc[b] + w[2] * Dsrc[c]
    return out

def run(RG, apply=True):
    src = bpy.data.objects["_body_src"]
    co = stored(src)
    me = src.data; tmp = np.empty(len(co) * 3, np.float32)
    me.vertices.foreach_set("co", co.astype(np.float32).ravel()); me.update()
    Jcur = RG["J"]; RG["J"] = RG["J0"]                  # original joints for the original shape
    try:
        _, E, part, W = RG["source_weights"](src)       # weights at the original rest
        JJ = RG["joints"](); bones = RG["MAIN"]
    finally:
        RG["J"] = Jcur
    tris = tris_np(src)
    Dfull, A = fullness(co, W, bones, JJ, part, tris, E)
    T = arm_targets({k: (Vector(v[0]), Vector(v[1])) for k, v in JJ.items()})
    new = retarget(co + Dfull, W, bones, T)
    Dsrc = new - co
    rep = dict(maxA=float(A.max()), maxD=float(np.linalg.norm(Dsrc, axis=1).max()))
    if not apply: return rep, T
    me.vertices.foreach_set("co", new.astype(np.float32).ravel()); me.update()
    stris = tris[~np.isin(part[tris], [2, 3]).any(1)]        # source hair is not a carry target
    for n in MESHES:
        o = bpy.data.objects[n]; P = stored(o)
        if o.data.shape_keys:
            o.shape_key_clear()
        D = carry(co, stris, Dsrc, P)
        o.data.vertices.foreach_set("co", (P + D).astype(np.float32).ravel()); o.data.update()
        rep[n] = float(np.linalg.norm(D, axis=1).max())
    return rep, T

def restore():
    for n in MESHES + ["_body_src"]:
        o = bpy.data.objects[n]; a = o.data.attributes.get("co_b1")
        if a is None: continue
        if o.data.shape_keys: o.shape_key_clear()
        co = np.empty(len(o.data.vertices) * 3, np.float32); a.data.foreach_get("vector", co)
        o.data.vertices.foreach_set("co", co); o.data.update()

NS = dict(run=run, restore=restore, arm_targets=arm_targets, PROFILE=PROFILE, EXTRA=EXTRA, ARM=ARM, MESHES=MESHES)
