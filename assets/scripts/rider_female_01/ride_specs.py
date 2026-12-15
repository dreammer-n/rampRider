"""Step 6 pose specs v3 (consumed by ride_poses.build3): matched to female_poses_back_ref.png (3x3 back-view sheet,
same order as names()) and female_on_bike_ref2.png.
Rules: elbows bent ~90-110 deg pointing out AND down (below the shoulders), relaxed shoulders, knees in against the
shrouds with shins near vertical, boots close with toes forward, ponytail down the centre of the back.
pelvis = (y, z above seat_point, pitch fwd, roll left, yaw left); reach = wrist distance / arm length (hip hinge
solved to meet it). Elbow/knee hints: (out, back, up). v2 in ride_specs_v2.py, v1 in ride_specs_v1.py."""
import math
from mathutils import Vector

NAMES = ["ride_sit", "ride_lean_forward", "ride_lean_back", "ride_wheelie", "ride_lean_left", "ride_lean_right",
         "ride_stand", "ride_air_superman", "ride_air_nohands"]

def specs(RP):
    def aim(bone, d, frac=1.0):
        pb = RP["rig"]().pose.bones[bone]; RP["upd"]()
        cur = (pb.tail - pb.head).normalized(); q = cur.rotation_difference(Vector(d).normalized())
        RP["rot_about"](bone, q.axis, math.degrees(q.angle) * frac)

    def nohands_arms():
        """arms spread and level, palms down."""
        for s in "LR":
            sg = RP["sgn"](s)
            aim(f"upperarm_{s}", (sg * 1.0, 0.06, -0.02))
            aim(f"forearm_{s}", (sg * 1.0, 0.02, 0.03))
            aim(f"hand_{s}", (sg * 1.0, -0.02, 0.0))

    def superman_legs():
        """legs together, stretched out behind."""
        for s in "LR":
            sg = RP["sgn"](s)
            aim(f"thigh_{s}", (sg * 0.035, 1.0, -0.03))
            aim(f"shin_{s}", (sg * 0.010, 1.0, 0.06))
            aim(f"foot_{s}", (sg * 0.0, 1.0, 0.30))

    KNEE = (0.33, -1, 0.1)       # knees on the shrouds (0.10 pushed the boot tops 37 mm into the frame)
    def corner_legs(inside):
        """inside leg forward and out toward the front axle, boot off the peg (toes up); outside boot on the peg."""
        def f():
            for s in "LR":
                sg = RP["sgn"](s)
                if s == inside:
                    RP["foot_on_peg"](s, Vector((sg * 0.35, -0.3, 1.0)), pitch=-22.0, yaw_out=8.0,
                                      contact=Vector((sg * 0.300, -0.420, 0.560)))
                else:
                    k = Vector((sg * KNEE[0], KNEE[1], KNEE[2]))
                    RP["leg_to_peg"](s, k, k, 0.0, 0.0)
        return f

    base = dict(knee=KNEE, elbow=(1, 0.05, -0.35), head=(2, 0, 0), hair="back")
    sit = dict(base, pelvis=(0.34, 0.07, 26, 0, 0), spine=(12, 0, 0), chest=(10, 0, 0), reach=0.74)
    S = {}
    S["ride_sit"] = sit
    S["ride_lean_forward"] = dict(base, pelvis=(0.31, 0.07, 32, 0, 0), spine=(18, 0, 0), chest=(14, 0, 0), reach=0.64,
                                  elbow=(1, 0.0, -0.25), head=(10, 0, 0))
    S["ride_lean_back"] = dict(base, pelvis=(0.40, 0.07, 4, 0, 0), spine=(2, 0, 0), chest=(0, 0, 0), reach=0.88,
                               elbow=(1, 0.15, -0.5), head=(3, 0, 0))
    S["ride_wheelie"] = dict(base, pelvis=(0.44, 0.07, -10, 0, 0), spine=(-5, 0, 0), chest=(-5, 0, 0), reach=0.93,
                             elbow=(1, 0.15, -0.6), head=(-6, 0, 0))
    S["ride_lean_left"] = dict(sit, legs=corner_legs("L"), spine=(12, 2, 0), chest=(10, 2, 0), head=(2, 6, 0))
    S["ride_lean_right"] = dict(sit, legs=corner_legs("R"), spine=(12, -2, 0), chest=(10, -2, 0), head=(2, -6, 0))
    S["ride_stand"] = dict(base, pelvis=(0.20, 0.30, 10, 0, 0), spine=(14, 0, 0), chest=(12, 0, 0), knee_flex=18, reach=0.86,
                           elbow=(1, 0.1, -0.4), head=(14, 0, 0), foot_pitch=4, peg_dx=0.04, settle=False)
    S["ride_air_superman"] = dict(base, pelvis=(0.46, 0.33, 72, 0, 0), spine=(2, 0, 0), chest=(2, 0, 0), reach=0.96,
                                  legs=superman_legs, elbow=(1, 0.3, 0.0), head=(8, 0, 0), neck_share=0.58, settle=False,
                                  hair=(0, 1.0, 0.15))
    S["ride_air_nohands"] = dict(base, pelvis=(0.30, 0.07, 6, 0, 0), spine=(0, 0, 0), chest=(-2, 0, 0),
                                 arms=nohands_arms, head=(-3, 0, 0))
    return S

NS = dict(specs=specs, NAMES=NAMES)
