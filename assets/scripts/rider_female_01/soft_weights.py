"""Soft-tissue weights (2026-12-09), run on rider_female_01_game.blend (backup: rider_female_01_game_pre_softw.blend).
The Step 5 weights gave glute_soft_L/R and chest_soft_L/R only ~15-30 vertices at <= 0.29, so the spring bones barely
moved the surface (jiggle invisible). This gives each soft bone a smooth ellipsoid region over its mass (rest A-pose,
-Y front, +Y back, +Z up), facing-masked (glutes: back-facing, chest: front-facing), peak PEAK, fading to 0 at the rim
and towards the centre line. The weight is taken from the vertex's other influences proportionally (sum stays 1),
then each vertex keeps its 4 largest influences. Meshes: body_female and the LOD1 body/gear mesh.
Headless: blender -b rider_female_01_game.blend --python soft_weights.py  (also re-exports, see bottom)."""
import bpy, math, shutil
from mathutils import Vector

REGIONS = {
    "glute_soft": dict(c=(0.080, 0.130, 0.875), r=(0.078, 0.075, 0.090), peak=0.70, facing=+1),
    "chest_soft": dict(c=(0.090, -0.118, 1.270), r=(0.072, 0.060, 0.072), peak=0.65, facing=-1),
}
MESHES = ["body_female", "rider_female_01_LOD1"]

def ss(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)

def soft_weight(co, n, R, sgn):
    c, r = R["c"], R["r"]
    if co.x * sgn <= 0: return 0.0
    d = math.sqrt(((abs(co.x) - c[0]) / r[0]) ** 2 + ((co.y - c[1]) / r[1]) ** 2 + ((co.z - c[2]) / r[2]) ** 2)
    if d >= 1.0: return 0.0
    w = R["peak"] * (1 - ss(0.35, 1.0, d))                 # full in the core, smooth to 0 at the rim
    w *= ss(-0.15, 0.45, R["facing"] * n.y)                # only the side the mass faces
    w *= ss(0.012, 0.035, abs(co.x))                       # no pull across the centre line
    return w

def reweight(o):
    vg = {g.index: g for g in o.vertex_groups}
    rep = {}
    for base, R in REGIONS.items():
        for s, sgn in (("L", 1), ("R", -1)):
            name = f"{base}_{s}"
            g = o.vertex_groups.get(name) or o.vertex_groups.new(name=name)
            vg[g.index] = g
            cnt = 0
            for v in o.data.vertices:
                wn = soft_weight(v.co, v.normal, R, sgn)
                cur = {x.group: x.weight for x in v.groups}
                old = cur.get(g.index, 0.0)
                if wn <= old + 1e-4: continue
                others = {k: w for k, w in cur.items() if k != g.index and w > 0}
                so = sum(others.values())
                tot = so + old
                if tot <= 0: continue
                new = {k: w * (tot - wn) / so for k, w in others.items()} if so > 0 else {}
                new[g.index] = wn
                keep = sorted(new.items(), key=lambda kv: -kv[1])[:4]
                sk = sum(w for _, w in keep)
                for k in cur: vg[k].remove([v.index])
                for k, w in keep:
                    if w > 1e-4: vg[k].add([v.index], w * tot / sk, 'REPLACE')
                cnt += 1
            rep[name] = cnt
    return rep

def stats(o):
    out = {}
    for n in ("glute_soft_L", "chest_soft_L"):
        g = o.vertex_groups[n]
        ws = [x.weight for v in o.data.vertices for x in v.groups if x.group == g.index]
        out[n] = (len([w for w in ws if w > 0.05]), len([w for w in ws if w > 0.5]), round(max(ws or [0]), 2))
    return out

if __name__ == "__main__":
    fp = bpy.data.filepath
    shutil.copy2(fp, fp.replace("_game.blend", "_game_pre_softw.blend"))
    for n in MESHES:
        o = bpy.data.objects[n]
        print("SW before", n, stats(o)); print("SW changed", n, reweight(o)); print("SW after", n, stats(o))
    bpy.ops.wm.save_mainfile()
    g = {"__name__": "export_game"}
    exec(compile(open(fp.replace("rider_female_01_game.blend", "scripts/export_game.py"), encoding="utf-8").read(), "export_game.py", "exec"), g)
    out = fp.replace("rider_female_01_game.blend", "export/")
    print("SW export", g["rider"](out + "rider_female_01.glb", k1=True), g["rider"](out + "rider_female_01_hq.glb", k1=False))
