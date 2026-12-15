"""Fit the provided helmet.glb (object 'helmet_src') to the head: rotate (peak -> -Y), then search uniform scale s and
offset (0, ty, tz) so the helmet's inner surface clears head+hair by >= CLEAR everywhere and rests on the crown.
Inner surface = first hits of rays cast from an interior point of the raw helmet."""
import bpy, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

C = np.array([0.0, 0.005, 1.625])
ROT = np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1.0]])          # +90 deg about Z: peak (-X) -> -Y
CLEAR = 0.002

def raw_points(o):
    me = o.data; M = np.array(o.matrix_world)
    co = np.array([v.co[:] for v in me.vertices]); co = co @ M[:3, :3].T + M[:3, 3]
    return co @ ROT.T, [list(p.vertices) for p in me.polygons]

def inner_samples(o, centre=(0.0, 0.065, 0.36), n_az=72, n_el=24):
    P, F = raw_points(o)
    bvh = BVHTree.FromPolygons([Vector(p) for p in P], F)
    c = Vector(centre); out = []
    for el in np.radians(np.linspace(-5, 88, n_el)):
        for az in np.radians(np.linspace(0, 360, n_az, endpoint=False)):
            d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
            loc, n, i, dist = bvh.ray_cast(c, d, 2.0)
            if loc is not None: out.append(loc[:])
    return np.array(out), P

def head_radius_grid(objs, step=3.0):
    """outermost head/hair radius from C on an (el, az) grid."""
    vs = []; fs = []
    for o in objs:
        M = np.array(o.matrix_world); co = np.array([v.co[:] for v in o.data.vertices]) @ M[:3, :3].T + M[:3, 3]
        base = len(vs); vs += [Vector(p) for p in co]; fs += [[base + i for i in p.vertices] for p in o.data.polygons]
    bvh = BVHTree.FromPolygons(vs, fs)
    els = np.arange(-60, 90.1, step); azs = np.arange(0, 360, step)
    G = np.full((len(els), len(azs)), np.nan)
    for i, el in enumerate(np.radians(els)):
        for j, az in enumerate(np.radians(azs)):
            d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
            loc, n, k, dist = bvh.ray_cast(Vector(C) + d * 0.4, -d, 0.4)
            if loc is not None: G[i, j] = 0.4 - dist
    return dict(G=G, els=els, azs=azs, step=step)

def clearance(Q, s, ty, tz, H):
    p = Q * s + np.array([0, ty, tz]); d = p - C; r = np.linalg.norm(d, axis=1)
    el = np.degrees(np.arcsin(np.clip(d[:, 2] / r, -1, 1)))
    az = np.degrees(np.arctan2(d[:, 0], -d[:, 1])) % 360
    i = np.clip(np.round((el - H["els"][0]) / H["step"]).astype(int), 0, len(H["els"]) - 1)
    j = np.round(az / H["step"]).astype(int) % len(H["azs"])
    rh = H["G"][i, j]
    return r - rh

def fit(Q, H, rim_raw=0.38, side_rim_target=1.565, s_range=(0.215, 0.275), ty_range=(-0.06, 0.02)):
    best = None
    for s in np.arange(*s_range, 0.0025):
        for ty in np.arange(*ty_range, 0.004):
            lo, hi = 1.30, 1.80                                  # bisection: lowest tz with min clearance >= CLEAR
            for _ in range(22):
                mid = (lo + hi) / 2
                c = clearance(Q, s, ty, mid, H)
                if np.nanmin(c) >= CLEAR: hi = mid
                else: lo = mid
            tz = hi; c = clearance(Q, s, ty, tz, H)
            rim_z = rim_raw * s + tz
            top = Q[:, 2] > np.percentile(Q[:, 2], 60)
            snug = np.nanmean(c[top])
            score = abs(rim_z - side_rim_target) * 4 + snug
            if best is None or score < best[0]: best = (score, s, ty, tz, rim_z, snug, np.nanmin(c))
    return best

def apply(o, s, ty, tz, name="helmet_01"):
    M = Matrix.Translation((0, ty, tz)) @ Matrix.Scale(s, 4) @ Matrix(np.vstack([np.hstack([ROT, np.zeros((3, 1))]), [0, 0, 0, 1]]).tolist())
    o.matrix_world = M @ o.matrix_world
    return o

NS = dict(inner_samples=inner_samples, head_radius_grid=head_radius_grid, clearance=clearance, fit=fit, apply=apply)
