# Ramp Rider – Technical notes from the in-engine rider test

The test page is `tools/rider_test/index.html`.
- **Stack:** three.js r170 and cannon-es, one HTML file, about 550 lines.
- **What it loads:** the shipping GLBs from `assets/export/` (`bike_1.glb`, `rider_female_01.glb`,
  `helmet_retro_01.glb`).
- **What it does:** rides a looping track with ramps, a jump, corners and a wheelie section. It blends the nine
  baked poses, solves limb IK to the bike, simulates spring bones, drives the knee correctives, and switches to a
  ragdoll with a tumbling bike on **Crash** (X).

Run it from the repo root with any static server (for example `python -m http.server`), then open
`http://localhost:8000/tools/rider_test/`.
- **Controls:** Space ride/pause · X crash · C camera (chase / close / trackside / orbit) · L LOD0/LOD1 ·
  Pose menu (auto-track or a fixed pose) · system toggles (IK, springs, correctives, colliders, bones).
- **URL parameters:** `?pose=ride_stand` and `?cam=close` work only in the scratch harness copy, not in
  `tools/rider_test`.

## What the page proved
| System | Result |
|---|---|
| GLB loading | All three GLBs load through `GLTFLoader` + `MeshoptDecoder` (bundled with three, no worker or CDN decoder). Draco is no longer used anywhere |
| Skinning | 23-joint skin, ≤ 4 influences, A-pose rest. No visible tearing in the 22 extreme test poses (`assets/rider_female_01/renders/step7/step7_extreme_poses.png`) |
| Helmet as a separate GLB | Re-parented to the `head` bone from rest-pose world matrices. It follows the head through poses and ragdoll |
| Pose blending | 9 single-key actions blend smoothly in the page; the 50% sit→lean blend test in Blender showed no candy-wrapping |
| Limb IK | Hands lock to `hand_L/R` (the fork, so they steer with it); boots lock to `foot_L/R` |
| Spring bones | Ponytail swing 3–15 cm with collisions against neck/chest/head. Soft chest/glute 2–2.5 cm. Stable at 4 sub-steps |
| Knee correctives | `corr_knee_L/R` reach 14–19% in the crash and 0% in the riding poses (knee flex < 110°), as designed |
| Ragdoll | 17 rigid bodies + 18 joints built purely from the `rd_*` extras (shapes, mass, limits incl. Euler `order`). Bike becomes one 105 kg box. Recovers with "Back on bike" |
| LOD | **L** swaps LOD0 (rider 11.7k + helmet 2.2k) and LOD1 (rider 4.7k + helmet 1.0k) |
| Recolour | The bike's `paint` material can be recoloured through its base colour factor alone |

## How each system works (port these into the game)

### 1. Pose blending (`applyWeights`)
- **Read the poses:** each `ride_*` clip has one key per bone. Read the key values once into a table:
  `clips[name][bone] = {q, p}`.
- **Blend every frame:** for each bone, take a weighted, sign-aligned sum of the quaternions and normalise it
  (nlerp). Blend `pelvis` positions linearly.
- **Ease the weights:** move them toward the target with `w += (want - w)·(1 - e^(-7·dt))`.
- **Why not `AnimationMixer`:** it skips writing values that did not change, so IK and spring edits pile up frame
  after frame. Write every bone every frame.
- **Pose choice:** `trackPose()` maps track sections to targets: sit → stand on the approach → lean forward → air
  trick (superman / no-hands / stand, by lap) → lean back on landing → corners use lean_left/right, with wheelie
  sections.

### 2. Limb IK to grips and pegs (`captureIK`, `blendTarget`, `twoBone`)
- **At load:** apply each pose at 100% and store the hand world matrix in **fork space** and the foot matrix in
  **bike-root space**. This makes each pose's own contact the target, so a pose authored on the grips stays exact.
- **Every frame:**
  1. Blend those targets with the current pose weights (positions linear, rotations slerp).
  2. Skip `ride_air_nohands` for the hands and `ride_air_superman` for the feet, so those poses fade IK out.
  3. Solve an analytic two-bone IK: the elbow/knee angle from the law of cosines in the current bend plane, then aim
     the upper bone.
  4. Set the end-effector world rotation.
- **Measured hand drift before IK** (distance from the FK hand to its target):

  | Situation | Drift |
  |---|---|
  | Bike stopped, any pure pose | **0 mm** |
  | Riding, pure pose | **5 mm** (the fork steers up to 0.07 rad and the swingarm moves; the FK hand follows the bike body, the grip follows the fork) |
  | Mid-blend between two poses | **12–17 mm** (blending joint rotations does not blend end positions) |

  **After IK the error is 0**, because IK always runs. This is expected, not a pose defect.

### 3. Spring bones (`springs`)
- **Model:** one particle per spring bone at the bone's tail.
  - Integrated in world space, 4 sub-steps per frame.
  - Pulled toward the animated tail (`spring_stiffness`) and damped relative to the animated tail's velocity
    (`spring_damping`).
  - Gravity is applied relative to the bind frame, so baked poses keep their look.
  - The offset is clamped to `spring_max_offset_cm`.
- **Hair collisions:** hair particles are pushed out of the `spring_collide` bones' capsules and spheres (+2 cm pad),
  but never further out than the animated pose sits. The modelled ponytail rests on the suit.
- **Apply:** rotate the bone from its animated tail direction to the particle direction.
- **Resets:** reset on teleport or LOD swap, and when the particle is more than 1 m away.
- Tail lengths are currently hard-coded in the page (`SPRING_LEN`). Derive them from the bone lengths in the game.

### 4. Knee correctives (`correctives`)
- Knee angle = world angle between the thigh and shin, minus the rest angle.
- Weight = clamp((angle − `start_deg`) / (`full_deg` − `start_deg`), 0, 1), from the shin's `rd_corrective`.
- Write the weight to the named morph on each listed mesh (`body_female`, `boots_01`).

### 5. Ragdoll from bone data (`startCrash`, `stepRagdoll`)
- **Bodies:** one cannon body per `rd_ragdoll` bone.
  - Shapes: capsule = cylinder + 2 spheres, box = `rd_half_extents` rotated by `rd_box_rotation` (w-first), sphere.
  - Each body is placed at the bone world transform plus `rd_center`, with `rd_mass`.
- **Joints:** a `ConeTwistConstraint` from each bone to its parent, at the bone head.
  - Cone axis = the middle of the `rd_limits` range, using its Euler `order`.
  - Cone angle = the larger half-range of x and z; twist = the half-range of y.
  - Hinge-like joints (elbows, knees: only x has range) also get a `HingeConstraint`.
- **Stepping:** at 1/120 s. Bone world rotations are copied back from the bodies; the pelvis also takes position.
  Spring bones hold their last pose.
- **Crash bike:** one box body (105 kg) sized from the `bike_body` bounds, launched with the bike's velocity, a
  pop-up and spin. The rider bodies get the bike velocity + 2.2 m/s up + jitter.

## Measured numbers
- **Triangles:**
  - bike 15,095 (LOD0) / 6,066 (LOD1);
  - rider + helmet 13,973 / 5,738;
  - whole test scene ~59k, 33–49 draw calls.
- **Files:** bike 1.09 MiB, rider 0.65 MiB, helmet 0.22 MiB (all meshopt + WebP). hq variants: bike 2.14 MiB,
  rider 0.85 MiB.
- **FPS:** headless Edge with SwiftShader (software GL) only reaches 1–2 fps, so it says nothing about real devices.
  **No GPU or phone frame-rate measurement has been made yet.** Do one on the target mid-range phone first.
- **Hand drift before IK:** 0 / 5 / 12–17 mm (table above). After IK: 0.

## Known issues and fixes still needed
1. **Per-frame allocations.** The page has 47 `new THREE.Vector3/Quaternion/Matrix4` sites, many in per-frame code:
   - `blendTarget` creates 5 objects per call (4 calls a frame);
   - `twoBone` and `limbIK` clone vectors;
   - `springs` clones per sub-step;
   - `collider()` allocates per collider per sub-step;
   - `stepRagdoll` clones `rd_center` per body.

   Use module-level scratch objects before shipping. This matters for GC hitches on mobile.
2. **Ragdoll self-collision is off.** Rider bodies collide with the world only (`GR` vs `GW`), not with each other or
   the crashed bike. Limbs can pass through the torso in a hard tumble. Enable it selectively (arms vs torso, legs vs
   legs) with collision filter groups, or with cannon's `collideConnected:false` plus per-pair masks.
3. **The cone-twist approximation is symmetric.** Asymmetric limits (thigh z −25..45, upperarm x −60..170) are
   centred by rotating the cone axis to the mid-range, but the cone itself is round. Use a swing-twist or 6-DOF joint
   with per-axis limits for exact `rd_limits` in the game engine.
4. **CDN loading in the test page.** three r170 and cannon-es are loaded from jsdelivr through the import map, so the
   page needs internet. Draco is gone (everything is meshopt, and the meshopt decoder is part of three's addons).
   For an offline or shipping build, bundle three and cannon-es (or the game engine) locally.
5. **Spring tail lengths** are hard-coded in the page (`SPRING_LEN`) instead of read from the GLB. The game should take
   them from the bone length (`hair_tail_2` has no child, so store or derive its tail).
6. **The LOD1 `_gear` attribute is on both primitives.** Apply the gear shader by material name (`rider_gear`), not by
   attribute presence. Otherwise the shared `rider_body` material turns black (fixed in the page).
7. **The crash bike is a single box.** It is good enough for a tumble, but the wheels don't roll. Add wheel spheres
   with hinge joints if crashes need to look better.
8. **No quantisation in meshopt.** Blender's exporter has no quantisation option with meshopt, so bike_1.glb is
   1.09 MiB (the old Draco file was 0.94 MiB). Running `gltfpack -cc -kn -km -ke` on it would quantise the geometry and shrink it further (not measured here)
   if size becomes critical. Keep `-kn`, `-km` and `-ke`: node names, materials and extras must survive. Check the result with `verify_glb.py`.
9. **The helmet ORM is not used as occlusion.** The helmet material has no `occlusionTexture`. Add one in the game if
   helmet AO is wanted (the ORM R channel already contains it).

## In-game rider secondary motion (physics + posture pass, 2026-12-07)
Code: `game/src/rider/springs.ts`, `absorb.ts`, values in `game/src/rider/riderConfig.ts` (they override the GLB's
`spring_*` numbers; the GLB only marks which bones are springs and their colliders). Live sliders: F4 in debug builds.

| Group | Frequency | ζ | Max offset | Input |
|---|---|---|---|---|
| chest_soft_L/R | 6.5 Hz | 0.50 | 3.0 cm | bone tail acceleration, 25 ms low-pass, clamp 90 m/s², ×0.5 |
| glute_soft_L/R | 6 Hz | 0.45 | 3.5 cm | same + the seat's sudden push on the tissue (seat.tissueGain 1.6) |
| hair_tail_1/2 | 2.4 Hz | 0.55 | 16 cm | 60 ms low-pass, clamp 60 m/s², air drag 0.55/s, flutter, neck/chest/head colliders +2 cm |

- Damped oscillator on the tail offset: o'' = −ω²o − 2ζωo' − a_tail + Δg, fixed 240 Hz sub-steps (same result at
  30/60/120 fps: glute peak 1.92/2.59/3.13 cm on a 1 m drop (curvier v4f build) — ~17 % weaker at 60 fps, ~40 % weaker at the 30 fps floor), firm stop at the max offset, hair collisions inside the
  sub-steps. The same springs run on top of the ragdoll.
- **Body inertia + seat contact** (`absorb.ts`, all along the bike's up axis):
  - y = pelvis height above seat contact (seated poses 0, ride_stand ~0.3 m; per-pose heights read from the clips).
  - Pseudo-force −0.85 × the bike's up acceleration (ground only, clamp 160 m/s², 30 ms low-pass, averaged over the
    physics steps of each rendered frame): the body lags touchdowns, bumps, crests.
  - Legs: critically damped (recovery 0.32 s) toward the target pose height, force-limited to 55 m/s²; let her down at
    most at 7 m/s²; seated target → no braking near the seat; anything faster than 0.8 m/s + 0.06 × landing impact is
    braked; moving up away from the pose → held down at up to 55 m/s².
  - Seat foam: 11 Hz, ζ 0.35, push only, 2.5 cm deep with a hard base. Its short stop is the impulse the glute / chest
    springs react to. The seat also pushes directly on the glute tissue: the sudden part of the foam force (minus its
    0.3 s average) × seat.tissueGain is an input to the glute springs, so a seat hit gives a squash and one or two
    wobbles (no scripted trigger; steady sitting adds nothing).
  - Spine flex 2.6 rad per m of pelvis drop below the displayed pose (soft limit 8 cm), torso pitch 0.012 rad per m/s²
    of braking/acceleration (max 0.2), head cancels 85 % of the flex and the fast bike pitch.
- Measured (production build, `game/scripts/physics_pass.mjs` A, flat drops onto the start straight):

| Drop | Impact | Legs drop | Seat hit | Foam | Chest / glute peak | Soft settle |
|---|---|---|---|---|---|---|
| 1 m | 5.7 m/s | 6.7 cm | 1.7 m/s | 1.3 cm | 1.55 / 3.13 cm | 0.38 s |
| 3 m | 9.9 m/s | 7.7 cm | 3.6 m/s | 2.5 cm | 2.30 / 3.46 cm | 0.50 s |
| 10 m | 17.6 m/s | 7.7 cm | 3.3 m/s | 2.5 cm | 3.00 / 3.49 cm | 0.57 s |

  (2026-12-09 values, curvier v4f build, 75.5 kg.) The glute peak lines up with the seat contact. On the lap, seat hits of 0.7–1.2 m/s give
  ~1.5–3 cm glute wobbles. Visibility check: `game/scripts/jiggle_shots.mjs` → docs/reports/jiggle/.
- **Skin weights** were the reason it was invisible before: Step 5 gave each soft bone only ~15–30 vertices at ≤ 0.29.
  `soft_weights.py` (2026-12-09) gives them a smooth region peaking at 0.7 (glutes) / 0.65 (chest). The game body is
  low-poly there (~11 vertices per glute), so the motion is a broad shape, not fine detail. On an autopilot lap the seat hits
  are 0.4–1.2 m/s and the pelvis sits within ±2 mm of the seat 98 % of the time.
- **Posture** comes from the re-posed GLB clips (hip hinge, see `ASSETS.md`); no code override table. The waist weights
  were fixed in Blender (`posture_pass.py`) on the game copy; the source blend still needs the same pass.
