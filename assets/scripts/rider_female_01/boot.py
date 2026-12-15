"""exec(open(".../scripts/boot.py").read()) inside Blender: (re)installs helper modules in bpy.app.driver_namespace."""
import bpy, copy
SCRIPTS = "C:/Users/simon/Desktop/rampRider/assets/rider_female_01/scripts/"
D = bpy.app.driver_namespace

def load(fn):
    g = {"__name__": fn[:-3], "__file__": SCRIPTS + fn}
    exec(compile(open(SCRIPTS + fn, encoding="utf-8").read(), fn, "exec"), g)
    return g

D["load"] = load
D["V"] = load("view.py")
D["RS"] = load("reshape.py")
p5 = copy.deepcopy(D["RS"]["P"])
p5["bust"].update(c=(0.085, -0.075, 1.225), r=(0.078, 0.074, 0.078), amt=0.030)
p5["glutes"].update(c=(0.078, 0.10, 0.855), r=(0.082, 0.08, 0.082), amt=0.017)
p5["hips"].update(z=0.885, dx=0.019, thigh_z=0.70, thigh_w=0.10, thigh_dx=0.017, knee_dx=0.010, knee_z=0.58)
p5["face"].update(z_top=1.535, sz=0.985, cheek=0.035, lips=0.0016, lips_z=1.505, jaw=0.06, jaw_z=1.485)
p5["waist"].update(sx=0.085, belly=0.006, lumbar=0.011)
D["p5"] = p5
