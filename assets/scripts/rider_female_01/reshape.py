"""Step 2: proportion reshape of body_female (topology-preserving smooth deformers, symmetric in x).
Always starts from the stored prepped base positions (attribute 'co0'). Parts (attribute 'part'):
0 torso, 1 head, 2 hair cap, 3 ponytail/tie, 4 arm, 5 hand, 6 lower leg, 7 foot."""
import bpy, math
import numpy as np
from mathutils import Vector, Quaternion

P = dict(
    arm_angle=45.0, arm_fwd=5.0, pivot=(0.150, 0.015, 1.335),
    waist=dict(z=1.095, w=0.065, sx=0.085, belly=0.006, lumbar=0.011, lumbar_z=1.04),
    hips=dict(z=0.885, w=0.085, dx=0.019, thigh_z=0.76, thigh_w=0.07, thigh_dx=0.016),
    glutes=dict(c=(0.078, 0.10, 0.865), r=(0.075, 0.075, 0.075), amt=0.010, lift=0.006),
    bust=dict(c=(0.085, -0.075, 1.245), r=(0.070, 0.070, 0.070), amt=0.016, up=0.004),
    shoulders=dict(z=1.36, w=0.05, sx=-0.03),
    face=dict(z_top=1.535, sz=0.955, cheek_z=1.522, cheek=0.035, lips=0.0016, lips_z=1.505),
)

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def store_base(ob):
    me = ob.data
    a = me.attributes.get("co0") or me.attributes.new("co0", 'FLOAT_VECTOR', 'POINT')
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); a.data.foreach_set("vector", co)

def get(ob):
    me = ob.data; n = len(me.vertices)
    co = np.empty(n * 3, np.float32); me.attributes["co0"].data.foreach_get("vector", co)
    part = np.empty(n, np.int32); me.attributes["part"].data.foreach_get("value", part)
    return co.reshape(n, 3).astype(np.float64), part

def pose_arms(V, part, p):
    """rotate arms/hands about the shoulder pivot to arm_angle (from vertical) with arm_fwd forward tilt,
    blending into the torso around the shoulder."""
    out = V.copy()
    for sgn in (1, -1):
        piv = np.array([p["pivot"][0] * sgn, p["pivot"][1], p["pivot"][2]])
        arm = (part == 4) & (np.sign(V[:, 0]) == sgn)
        A = V[arm]; c = A.mean(0); _, _, vt = np.linalg.svd(A - c); ax = vt[0]
        if ax[2] > 0: ax = -ax
        a = math.radians(p["arm_angle"]); f = math.radians(p["arm_fwd"])
        tgt = np.array([sgn * math.sin(a) * math.cos(f), -math.sin(f), -math.cos(a) * math.cos(f)])
        q = Vector(ax).rotation_difference(Vector(tgt))
        side = np.sign(V[:, 0]) == sgn
        rel = V - piv; t = rel @ ax
        radial = np.linalg.norm(rel - np.outer(t, ax), axis=1)
        w = np.where(np.isin(part, (4, 5)) & side, 1.0, 0.0)
        tor = (part == 0) & side & (V[:, 2] > 1.18)
        wt = ss(-0.035, 0.060, t) * ss(0.13, 0.07, radial)
        w = np.where(tor, wt, w)
        for i in np.where(w > 0)[0]:
            qi = Quaternion().slerp(q, float(w[i]))
            out[i] = piv + np.array(qi @ Vector(rel[i]))
    return out

def gauss(x, c, w): return np.exp(-((x - c) / w) ** 2)

def shape(V, part, p):
    X, Y, Z = V[:, 0].copy(), V[:, 1].copy(), V[:, 2].copy()
    body = np.isin(part, (0, 6))
    ax = np.abs(X)
    # waist: narrow x around the waist, flatten belly slightly, deepen the lumbar curve
    W = p["waist"]; gw = gauss(Z, W["z"], W["w"]) * body
    X = X * (1 - W["sx"] * gw)
    front = ss(0.0, -0.06, Y); back = ss(0.0, 0.05, Y)
    Y = Y + W["belly"] * gw * front * ss(0.08, 0.02, ax)
    Y = Y - W["lumbar"] * gauss(Z, W["lumbar_z"], 0.055) * back * ss(0.09, 0.02, ax) * body
    # hips + upper thighs: push the outer side outward (inner thighs stay together)
    H = p["hips"]; side = ss(0.035, 0.14, ax)
    dx = (H["dx"] * gauss(Z, H["z"], H["w"]) + H["thigh_dx"] * gauss(Z, H["thigh_z"], H["thigh_w"])
          + H.get("knee_dx", 0.0) * gauss(Z, H.get("knee_z", 0.58), 0.07)) * side * body
    X = X + np.sign(X) * dx
    # glutes: rounder + fuller, slight lift (soft ellipsoid push along its own radial direction)
    for key, sgn_y in (("glutes", 1), ("bust", -1)):
        G = p[key]; amt = G["amt"]
        for sx in (1, -1):
            c = np.array([G["c"][0] * sx, G["c"][1], G["c"][2]]); r = np.array(G["r"])
            d = (np.stack([X, Y, Z], 1) - c) / r; dist = np.linalg.norm(d, axis=1)
            f = np.clip(1 - dist ** 2, 0, 1) ** 2 * (part == 0) * (np.sign(X) == sx)
            facing = ss(0.0, 0.03, (Y - (c[1] - sgn_y * 0.08)) * sgn_y)        # only the outward side of the volume
            n = np.stack([X - c[0], Y - (c[1] - sgn_y * 0.05), (Z - c[2]) * 0.6], 1)
            n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
            k = amt * f * facing
            X = X + n[:, 0] * k * 0.5; Y = Y + n[:, 1] * k; Z = Z + n[:, 2] * k * 0.5 + G.get("lift", G.get("up", 0)) * f * facing
    # face: shorter, rounder lower face, softer cheeks, lips forward (head + hair move together)
    F = p.get("face")
    if F:
        hd = np.isin(part, (1, 2)) & (Z < F["z_top"] + 0.03)
        fr = ss(0.02, -0.03, Y)
        k = ss(F["z_top"] + 0.02, F["z_top"] - 0.02, Z) * fr * hd
        Z = np.where(hd, Z - (F["z_top"] - Z).clip(0) * (1 - F["sz"]) * ss(0.0, 0.03, (F["z_top"] - Z)) * fr, Z)
        X = X * (1 + F["cheek"] * gauss(Z, F["cheek_z"], 0.028) * fr * hd * ss(0.015, 0.045, ax))
        X = X * (1 + F.get("jaw", 0.0) * gauss(Z, F.get("jaw_z", 1.485), 0.022) * fr * hd)
        Y = Y - F["lips"] * np.exp(-((X / 0.022) ** 2 + ((Z - F["lips_z"]) / 0.010) ** 2)) * hd * fr
    # shoulders: keep slim
    S = p["shoulders"]; gs = gauss(Z, S["z"], S["w"]) * (part == 0) * ss(0.08, 0.16, ax)
    X = X * (1 + S["sx"] * gs)
    return np.stack([X, Y, Z], 1)

def apply(ob, p=None):
    p = p or P
    V, part = get(ob)
    V = pose_arms(V, part, p)
    V = shape(V, part, p)
    ob.data.vertices.foreach_set("co", V.astype(np.float32).ravel()); ob.data.update()
    return ob

NS = dict(P=P, store_base=store_base, apply=apply, pose_arms=pose_arms, shape=shape)

# ---------------------------------------------------------------- heel stance (step 3)
HEEL = dict(ankle=(0.062, 0.085), lift=0.055, sole=0.010, blend=(0.07, 0.125))

def rot_yz(Yr, Zr, a):
    c, s = math.cos(a), math.sin(a); return Yr * c - Zr * s, Yr * s + Zr * c

def heel_pose(V, part, h=None):
    """plantar-flex both feet about the ankle so the heel is `lift` above the ball, toes flattened back,
    smooth blend through the ankle, then raise the body so the ball sits `sole` above Z=0."""
    h = h or HEEL; out = V.copy()
    ay, az = h["ankle"]
    foot = np.isin(part, (6, 7)) & (V[:, 2] < h["blend"][1])
    F = V[foot & (V[:, 2] < 0.03)]
    ball_y = np.percentile(F[:, 1], 15)                       # forefoot contact
    heel = V[foot & (V[:, 1] > 0.06) & (V[:, 2] < 0.06)]
    hb = heel[np.argmin(heel[:, 2])]
    bb = np.array([0, ball_y, F[:, 2].min()])
    best = None
    for deg in np.arange(0, 45, 0.25):                       # solve the flexion angle
        a = math.radians(deg)
        _, hz = rot_yz(hb[1] - ay, hb[2] - az, a); _, bz = rot_yz(bb[1] - ay, bb[2] - az, a)
        err = abs((hz - bz) - h["lift"])
        if best is None or err < best[0]: best = (err, a)
    a = best[1]
    w = ss(h["blend"][1], h["blend"][0], V[:, 2]) * foot
    Yr, Zr = V[:, 1] - ay, V[:, 2] - az
    for i in np.where(w > 0)[0]:
        y2, z2 = rot_yz(Yr[i], Zr[i], a * w[i]); out[i, 1] = ay + y2; out[i, 2] = az + z2
    # toes back to flat: rotate points ahead of the (rotated) ball back about it
    by2, bz2 = rot_yz(bb[1] - ay, bb[2] - az, a); by2 += ay; bz2 += az
    toe = foot & (out[:, 1] < by2 + 0.005)
    tw = ss(by2 + 0.005, by2 - 0.02, out[:, 1]) * toe
    for i in np.where(tw > 0)[0]:
        y2, z2 = rot_yz(out[i, 1] - by2, out[i, 2] - bz2, -a * tw[i]); out[i, 1] = by2 + y2; out[i, 2] = bz2 + z2
    lowest = out[foot][:, 2].min()
    out[:, 2] += h["sole"] - lowest
    return out, math.degrees(a)

def apply_all(ob, p=None, h=None):
    p = p or P
    V, part = get(ob)
    V = pose_arms(V, part, p); V = shape(V, part, p)
    V, deg = heel_pose(V, part, h)
    ob.data.vertices.foreach_set("co", V.astype(np.float32).ravel()); ob.data.update()
    return deg

NS.update(heel_pose=heel_pose, apply_all=apply_all, HEEL=HEEL)
