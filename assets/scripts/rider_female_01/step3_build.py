"""rebuild all step-3 gear from the backup body (_body_src) and apply finishing tweaks."""
import bpy, numpy as np
D = bpy.app.driver_namespace
G = D["load"]("gear.py"); D["G"] = G
src = bpy.data.objects["_body_src"]; LM = D["LM"]

def build(which=("gloves", "boots", "collar", "zip", "belt")):
    for n in {"gloves": ["gloves_01"], "boots": ["boots_01"], "collar": ["collar_01"], "zip": ["zip_01"], "belt": ["belt_01"]}.items().__iter__().__class__ and []:
        pass
    out = {}
    if "gloves" in which:
        o = bpy.data.objects.get("gloves_01")
        if o: bpy.data.objects.remove(o)
        out["gloves"] = G["gloves"](src)
    if "boots" in which:
        b = G["boots"](src, LM)
        bvh = G["bvh_parts"](src, (0, 6, 7), cond=lambda c: c[2] < 0.3); zb = G["zb"]
        G["push_out"](b, bvh, 0.0045, lambda p: p[1] > 0.03 and 0.0 < p[2] < 0.16 and p[2] > zb(p[1]) + 0.004, iters=4, smooth=1)
        me = b.data; co = np.array([v.co[:] for v in me.vertices]); up = co[:, 2] > zb(co[:, 1]) + 0.003
        co[:, 1] += 0.0055 * np.exp(-((co[:, 2] - 0.10) / 0.03) ** 2) * G["ss"](0.05, 0.10, co[:, 1]) * up
        me.vertices.foreach_set("co", co.astype(np.float32).ravel()); me.update(); out["boots"] = b
    if "collar" in which:
        o = bpy.data.objects.get("collar_01")
        if o: bpy.data.objects.remove(o)
        c = G["collar"](src)
        G["push_out"](c, G["bvh_parts"](src, (0,), cond=lambda p: 1.35 < p[2] < 1.55), 0.0022, lambda p: True, iters=3, smooth=0)
        out["collar"] = c
    if "zip" in which:
        o = bpy.data.objects.get("zip_01")
        if o: bpy.data.objects.remove(o)
        out["zip"] = G["zip_line"](src, z_top=1.418)[0]
    if "belt" in which:
        o = bpy.data.objects.get("belt_01")
        if o: bpy.data.objects.remove(o)
        out["belt"] = G["belt"](src)
    return out
