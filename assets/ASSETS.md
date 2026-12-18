# Ramp Rider – Asset reference

Game-ready files are in `assets/export/`. All of them are glTF 2.0 binary with `EXT_meshopt_compression` (no Draco)
and WebP textures (`EXT_texture_webp`), Y-up, in metres. None contains cameras or lights.
`verify_glb.py` passes on all six (results: `assets/export/verify_report.txt`).

| File | Size | LOD0 tris | LOD1 tris | Textures (WebP, embedded) | Materials |
|---|---|---|---|---|---|
| `assets/export/bike_1.glb` | 1,145,596 B (1.09 MiB) | 15,095 | 6,066 | 1024²: base colour, ORM, normal | `paint`, `body`, `glass_emissive` |
| `assets/export/bike_1_hq.glb` | 2,240,176 B (2.14 MiB) | 15,095 | 6,066 | 2048²: base colour, ORM, normal | same |
| `assets/export/rider_female_01.glb` | 686,980 B (0.66 MiB) | 11,738 | 4,740 | 1024²: base colour, ORM, normal | `rider_body`, `rider_gear` |
| `assets/export/rider_female_01_hq.glb` | 898,592 B (0.86 MiB) | 11,738 | 4,740 | 2048²: base colour, ORM, normal | same |
| `assets/export/helmet_retro_01.glb` | 226,400 B (0.22 MiB) | 2,239 | 998 | base colour 1024², ORM 512², normal 512² | `rider_helmet` |
| `assets/export/rider_female_01_anims.glb` | 160,592 B (0.15 MiB) | – | – | – (rig nodes + 13 animations only) | – |

On screen, the rider with the helmet is 13,977 tris (LOD0) or 5,738 tris (LOD1).

## Conventions (all assets)
- **Scale:** 1 unit = 1 m, real-world sizes (wheelbase 1.50 m, rider 1.70 m class).
- **Orientation:** authored in Blender with forward = −Y and up = +Z. The glTF exporter converts to Y-up, so in the
  GLB (three.js and other glTF engines) forward = **+Z**, up = +Y, right = −X.
- **Rest positions:** wheels touch the ground at height 0. The rider is in the A-pose rest with feet at height 0.
- **Pivots:** at the real joints (axles, steering axis, swingarm pivot, bone heads).
- **Coordinates below** are given in Blender (X right, Y back, Z up). To convert to glTF: (x, y, z) → (x, z, −y).
- **LOD1 objects** have a `_LOD1` suffix. Show either LOD0 or LOD1, never both. The test page hides `*_LOD1` by default
  and swaps with the **L** key.

---

## bike_1
Sources: `assets/bike_1/bike_1.blend` (collections `lp` = LOD0, `lod1` = LOD1). Export script:
`assets/scripts/bike_1/export_bike.py`.

### Objects and empties (glTF node hierarchy)
| Node | Parent | Pivot (Blender, m) | Tris | Purpose |
|---|---|---|---|---|
| `bike_body` | – (root) | (0, 0, 0) | 6,369 | frame, engine, plastics, seat, exhaust. Root of the bike |
| `fork` | bike_body | (0, −0.336, 0.999) | 2,987 | front end. Pivot on the steering axis, rotated ~27° (rake), so steering = rotate about its local up axis. Carries bars, grips, number plate and light |
| `wheel_front` | fork | (0, −0.750, 0.346) | 2,064 | spin about the local X axis (the axle) |
| `swingarm` | bike_body | (0, 0.162, 0.398) | 972 | pivots about X at the swingarm bolt (rear suspension travel) |
| `wheel_rear` | swingarm | (0, 0.750, 0.339) | 2,363 | spin about X |
| `shock_rear` | bike_body | (0, 0.105, 0.812) | 340 | rear shock; aim/scale it toward the swingarm mount when the swingarm moves |
| `seat_point` | bike_body | (0, 0.209, 0.975) | – | where the rider's pelvis sits. The rider root is parented to the bike root (see the rider section) |
| `hand_L` / `hand_R` | fork | (±0.405, −0.218 / −0.224, 1.212 / 1.205) | – | real grip centres (fixed in the rider session; were ~11 cm too far forward). Hand IK targets; they steer with the fork |
| `foot_L` / `foot_R` | bike_body | (±0.202, 0.150, 0.415) | – | foot-peg contact points. Foot IK targets |
| `stand_point` | bike_body | (0.78, 0.30, 0) | – | where the rider stands beside the bike (left side, beside the rear half), rotated +25° about Z: the rider root goes here for the standing clips and she faces a front-left camera (rider rest faces local −Y). Clears every standing clip's arm swing (checked against the bike meshes) |
| `*_LOD1` | same structure under `bike_body_LOD1` | same pivots | 6,066 total | LOD1 copies of the moving parts (no empties; the LOD1 parts share the LOD0 pivots, so drive them identically) |

### Materials
- **`paint`** (recolourable):
  - Base colour texture × `baseColorFactor` (shipped as RAMPWORKS electric blue: 0, 0.11, 0.90).
  - To recolour the bike, change the factor only (three.js: `material.color`).
  - Clearcoat 0.5, clearcoat roughness 0.05.
- **`body`:** frame, metals, rubber, seat and decals, all from the atlas.
- **`glass_emissive`:** lights and lenses. Emissive texture × 1, `KHR_materials_emissive_strength` = 3.
- **ORM** packing: R = baked ambient occlusion, G = roughness, B = metallic. The same image is used as the glTF
  occlusion texture and the metallic-roughness texture.
- AO and subtle edge wear are baked into the base colour and ORM, so the bike holds up in a basic renderer.

### Source and licence
- **Origin:** `bike_1` was converted from a downloaded third-party model,
  `assets/bike/realistic-ktm-dirt-bike-v2-game-ready-low-poly/` (`source/bike.glb`; 123,740 tris, 19 materials).
  - The downloaded GLB uses Sketchfab node names (`Sketchfab_model`), but its author, URL and licence were not
    recorded in the project.
  - The conversion removed all logos, applied an original RAMPWORKS livery, split the parts, rebuilt low-poly
    meshes and baked a new atlas.
- **Licence:** pending. The user will provide the licence link. Until then, nothing licence-related has been decided
  for bike_1 (see `CREDITS.txt`).
- **Art-bible conflict:** the frame and silhouette still derive from a model sold as a KTM. The art bible forbids
  replicas of real bike models, so treat bike_1 as a placeholder until this is resolved.

---

## rider_female_01 (+ _hq)
Sources: `assets/rider_female_01/rider_female_01_game.blend` (game version), `rider_female_01.blend` (source).
Export script: `assets/scripts/rider_female_01/export_game.py`.

### Objects
| Mesh | Tris | Material | Shape keys | Notes |
|---|---|---|---|---|
| `body_female` | 2,700 | rider_body | `corr_knee_L`, `corr_knee_R` | body + painted leather suit + face (2048 atlas) |
| `boots_01` | 3,076 | rider_gear | `corr_knee_L`, `corr_knee_R` | knee-high boots, block heel |
| `gloves_01` | 1,774 | rider_gear | – | gauntlet gloves |
| `belt_01` | 1,216 | rider_gear | – | belt, rectangular buckle |
| `collar_01` | 1,080 | rider_gear | – | stand-up collar with snap |
| `hair_female_01` | 1,082 | rider_body | – | low ponytail, weighted to `hair_tail_1/2` |
| `zip_01` | 806 | rider_gear | – | zip tape, teeth, pull |
| `rider_female_01_LOD1` | 4,740 | rider_body + rider_gear | – | all of the above in one mesh (zip omitted), same rig and weights, face protected |
| `rig_rider` | – | – | – | armature root node (glTF skin). Keep it at the bike origin |

Skinning: at most 4 influences per vertex, weights normalised (checked after re-import). The skin has 23 joints.

### Materials
- **`rider_body`:** PBR texture set (base colour, ORM, normal) for the body, suit, face and hair. Uses
  `KHR_materials_specular`.
- **`rider_gear`:** a procedural leather/metal/rubber material with **no textures**.
  - Its meshes carry a float vertex attribute **`_gear`** (`_GEAR` in the GLB; three.js exposes it as `_gear`) holding
    a per-face id.
  - The id is constant across each face (exported per corner).

    | `_gear` | Part | Linear base colour | Roughness | Metallic |
    |---|---|---|---|---|
    | 0 | black leather | (0.012, 0.012, 0.013) | 0.42 | 0 |
    | 1 | silver metal (buckle, snaps, zip pull) | (0.62, 0.62, 0.64) | 0.22 | 1 |
    | 2 | rubber sole | (0.018, 0.018, 0.018) | 0.80 | 0 |
    | 3 | navy leather (trim) | (0.016, 0.031, 0.11) | 0.52 | 0 |

  - Shade it by reading `_gear` in the vertex shader (pass it as a varying) and picking those values. Add a fine grain:
    colour × (0.75 + 0.25·n·2), where n = 0.5 + 0.16·(hash(floor(objectPos·900)) − 0.5).
  - `gearMaterial()` in `tools/rider_test/index.html` is a working three.js `onBeforeCompile` version.
  - **Apply the gear shader only to primitives whose material is `rider_gear`.** The LOD1 mesh carries `_gear` on
    both of its primitives, and `rider_body` is shared with LOD0. Patching `rider_body` turns the face and suit black
    (this was the "black face" bug in the demo).

### Skeleton (glTF joint hierarchy, A-pose rest)
```
rig_rider (armature root node)
└─ pelvis                       ragdoll root (free)
   ├─ glute_soft_L / glute_soft_R   spring bones
   ├─ spine
   │  └─ chest
   │     ├─ chest_soft_L / chest_soft_R   spring bones
   │     ├─ neck
   │     │  └─ head
   │     │     └─ hair_tail_1
   │     │        └─ hair_tail_2       ponytail spring chain
   │     ├─ upperarm_L ─ forearm_L ─ hand_L
   │     └─ upperarm_R ─ forearm_R ─ hand_R
   ├─ thigh_L ─ shin_L ─ foot_L
   └─ thigh_R ─ shin_R ─ foot_R
```
Bone-local axes follow Blender's convention, which glTF keeps per joint:
- +Y runs along the bone from head to tail;
- X is the main bend axis for the limbs and spine;
- Z is the side axis.

### Ragdoll extras (glTF `extras` on each joint node; units: metres, kg, degrees)
| Key | Type | Meaning |
|---|---|---|
| `rd_ragdoll` | bool | true for the 17 main bones that become rigid bodies. False for the soft and hair bones |
| `rd_shape` | `"capsule"` \| `"box"` \| `"sphere"` | collider shape |
| `rd_radius` | m | capsule or sphere radius (on boxes, informational only) |
| `rd_length` | m | capsule: distance between the two hemisphere centres, along bone +Y. Total length = `rd_length` + 2·`rd_radius`. On boxes: the box length (informational) |
| `rd_center` | [x, y, z] m | collider centre in **bone-local space** (from the bone head) |
| `rd_half_extents` | [x, y, z] m | box half sizes in the box frame (hands and feet) |
| `rd_box_rotation` | [w, x, y, z] | box orientation relative to the bone frame, **w first** (feet: boxes lie flat on the sole) |
| `rd_mass` | kg | body mass. **Total 75.5 kg** (build v4f, 2026-12-09: +8.3 kg on the Step 5 values in the table below: pelvis 12.89 kg r 0.1259, spine 10.10 r 0.1231, thighs 7.72 r 0.1026, upper arms 2.47 r 0.0545 / 0.0560, forearms 1.53 r 0.0471 / 0.0470, shins 3.75 r 0.0708). Always read the GLB values |
| `rd_limits` | JSON **string** | `{"space":"local_euler_from_rest_deg","x":[min,max],"y":[min,max],"z":[min,max],"order":"XYZ"}`: the joint rotation relative to the rest pose, as an Euler in **`order`** (forearms use **"YXZ"**, so the twist is applied first; all others use "XYZ"). The pelvis has `{"space":"free_root"}` (no parent joint) |
| `rd_corrective` | JSON string (shins only) | `{"shape":"corr_knee_L","meshes":["boots_01","body_female"],"start_deg":110,"full_deg":150,"measure":"thigh_shin_angle_from_rest"}`: morph weight = clamp((knee angle − start) / (full − start), 0, 1), where the knee angle is the thigh-to-shin angle minus its rest value |

| Bone | Shape | radius | length | rd_center | mass | limits x / y / z (deg) | order |
|---|---|---|---|---|---|---|---|
| pelvis | capsule | 0.1019 | 0.1124 | (0, 0.0562, 0) | 9.89 | free_root | – |
| spine | capsule | 0.1061 | 0.1405 | (0, 0.0703, 0) | 8.60 | ±30 / ±25 / ±30 | XYZ |
| chest | capsule | 0.1113 | 0.2363 | (0, 0.1182, 0) | 12.67 | ±30 / ±25 / ±30 | XYZ |
| neck | capsule | 0.0611 | 0.1000 | (0, 0.05, 0) | 1.10 | ±40 / ±60 / ±40 | XYZ |
| head | sphere | 0.1152 | – | (0.0004, 0.0868, 0.0227) | 4.60 | ±30 / ±30 / ±30 | XYZ |
| upperarm_L | capsule | 0.0465 | 0.2901 | (0, 0.1451, 0) | 2.17 | −60..170 / ±90 / −84..116 | XYZ |
| upperarm_R | capsule | 0.0480 | 0.2901 | (0, 0.1451, 0) | 2.17 | −60..170 / ±90 / −116..84 | XYZ |
| forearm_L/R | capsule | 0.0431 / 0.0430 | 0.2198 | (0, 0.1099, 0) | 1.43 | 0..145 / ±80 / 0 | **YXZ** |
| hand_L | box | – | – | (0.0127, 0.0625, −0.0022) | 0.40 | ±45 / 0 / ±45 | XYZ |
| hand_R | box | – | – | (−0.0135, 0.0602, −0.0137) | 0.40 | ±45 / 0 / ±45 | XYZ |
| thigh_L | capsule | 0.0866 | 0.4302 | (0, 0.2151, 0) | 6.52 | −30..120 / ±40 / −25..45 | XYZ |
| thigh_R | capsule | 0.0866 | 0.4302 | (0, 0.2151, 0) | 6.52 | −30..120 / ±40 / −45..25 | XYZ |
| shin_L/R | capsule | 0.0638 | 0.4166 | (0, 0.2083, 0) | 3.45 | −150..0 / 0 / 0 | XYZ |
| foot_L/R | box | – | – | (±0.0013, 0.0516, −0.019) | 1.20 | ±45 / ±45 / 0 | XYZ |

Box half extents:
- hand_L (0.0423, 0.054, 0.0452), hand_R (0.0405, 0.0536, 0.0473);
- feet (0.0396, 0.0784, 0.0593); feet `rd_box_rotation` = [0.94829, 0.31741, 0, 0].

### Spring-bone extras
| Key | Unit | Meaning |
|---|---|---|
| `spring_stiffness` | 1/s² | pull of the tail particle toward its animated position (acceleration per metre of offset) |
| `spring_damping` | 1/s | damping of the particle's velocity relative to the animated tail |
| `spring_max_offset_cm` | cm | hard clamp on the particle's distance from the animated tail |
| `spring_collide` | list of bone names (hair only) | the particle is pushed out of these bones' `rd_*` colliders (+2 cm pad), but never further than the animated pose itself sits |
| `rd_ragdoll` | bool | always false on spring bones. During a crash they hold their last pose |

| Bone | stiffness | damping | max offset | collides with | tail length used in the test page |
|---|---|---|---|---|---|
| chest_soft_L/R | 60 | 8 | 2.5 cm | – | 0.0502 m |
| glute_soft_L/R | 70 | 9 | 2.0 cm | – | 0.045 m |
| hair_tail_1 | 25 | 4 | 15 cm | neck, chest, head | 0.0871 m |
| hair_tail_2 | 25 | 4 | 15 cm | neck, chest, head | 0.102 m |

### Animations (9 glTF animations, single keyframe each)
`ride_sit`, `ride_lean_forward`, `ride_lean_back`, `ride_wheelie`, `ride_lean_left`, `ride_lean_right`, `ride_stand`,
`ride_air_superman`, `ride_air_nohands`.
- Each one holds quaternion rotations for every bone, plus the pelvis translation. They are full-body poses solved on
  bike_1:
  - hands on `hand_L/R`;
  - boots on `foot_L/R`, except superman (legs off) and the inside leg in `ride_lean_left/right`;
  - within `rd_limits`, without clipping.
- **Posture pass (2026-12-07, `ride_specs.py` v4, `posture_pass.py`):** ride_sit, ride_lean_forward,
  ride_lean_left/right, ride_wheelie and ride_air_nohands were re-posed with a hip hinge: the pelvis carries ~55–60 % of
  the forward lean, spine ~25 %, chest ~15–20 % (ride_sit torso ~22° from vertical, pelvis and spine bones parallel, so
  no fold at the belt), elbows out ~10 cm below the shoulders, head up, seated ~5 cm further forward. Hands ≤ 6 mm from
  the grips, boots ≤ 6 mm from the pegs, no joint-limit violations. ride_lean_back, ride_stand and ride_air_superman are
  unchanged (v3). Done in `rider_female_01_game.blend` (backup: `rider_female_01_game_pre_posture.blend`); replayed on
  the source blend on 2026-12-09 (`scripts/replay_source.py`).
- **Build pass (same date):** slightly fuller figure: waist sides +~1 cm (the old waist read as pinched from behind),
  hips / glutes / thighs +6–7 mm, lower back and belly +4 mm, upper arms +3 mm, carried to the gear and LOD1. Waist
  weights: pelvis/spine/chest smoothed over z 0.93–1.36 m (≤ 4 influences); `belt_01` and `zip_01` take the body
  weights under them (2 influences), so the belt follows the skin without shearing. No waist corrective shape key was
  needed.
- **Soft-tissue weights (2026-12-09, `soft_weights.py`):** glute_soft_L/R and chest_soft_L/R reweighted with smooth
  ellipsoid regions (peak 0.7 / 0.65, facing-masked, ≤ 4 influences) on body_female and LOD1; the Step 5 weights
  (≤ 0.29 on ~15–30 vertices) made the spring bones invisible. Backup: `rider_female_01_game_pre_softw.blend`.
- **Curvy build v4f (2026-12-09, `posture_pass.FULL` v4f + `build_pass2.py`):** heavier, curvier figure matched to
  `assets/reference/rider/female_curvy_ref.png` (body shape only; outline version `female_curvy_ref_outline.png`).
  Silhouette overlay in front, side and back views: within ~±9 mm everywhere. Changes vs the 2026-12-07 build: a higher
  glute shelf that projects back clearly in side view, fuller lumbar / waist (less pinch, more depth front-to-back),
  thicker thighs, calves and arms. Max body offset 39.5 mm, carried to belt (30.7), zip (19.4), boots (13.4),
  gloves (8.1) and LOD1. Ragdoll mass and radii updated (total 75.5 kg, see `rd_mass`). A first, much stronger version
  (v4b, matched to `female_curvy_ref_too_much.png`) was dropped as "a bit too much".
  - All 9 ride poses re-solved on the new body. Seat settle now also counts thigh undersides on the seat top, so the
    pelvis sits on the seat instead of sinking (`ride_poses.build3`). The left knee hint is 4 cm wider
    (`ride_specs.KNEE_L`, not in ride_stand) because bk_bike_body is asymmetric on the left side.
  - Ray-parity penetration into the bike: thighs ≤ 10.5 mm on 1–3 vertices in the seated poses (ride_wheelie 7.8,
    ride_air_nohands 5.8; were ~30–38 mm), boots ≤ 5 mm; ride_stand boot shin ~20 mm (unchanged baseline).
  - Contacts: hands ≤ 6 mm from the grips, boots ≤ 3.5 mm from the pegs, except ride_stand at 15 mm (unchanged).
  - Soft-tissue weights re-checked; ≤ 4 influences. Replayed on the source blend with `scripts/replay_source.py`
    (skips the missing LOD1).
  - Backups: `rider_female_01_game_pre_thick.blend` (before this round), `rider_female_01_game_pre_v4.blend` (v3 state),
    `rider_female_01_pre_thick.blend` (source before this round).
- **Placement:** parent the GLB scene root (`rig_rider`) to the bike root at the origin, with no offset. The pelvis
  bone carries the seat position.
- **Use them as blendable pose targets**, not as clips. Normalised weighted sum of quaternions per bone, then limb IK
  to the bike empties (see `TECH_NOTES.md`).

### Shape keys / morph targets
`corr_knee_L`, `corr_knee_R` on `body_female` and `boots_01`. They fold the boot's back rim and compress the thigh
against the boot top as the knee bends. They are driven by the shin's `rd_corrective` (0 at ≤ 110° knee flex, 1 at
150°). LOD1 has no morphs.

### Source and licence
- **Base body:** `assets/reference/rider/female_base.glb`, heavily reshaped, re-textured (suit and face) and
  re-rigged. The outfit, hair styling, rig, poses and data are original work from this project.
  **Provenance is unresolved:**
  - The brief described this file as a Hunyuan3D generation.
  - The file's own glTF metadata names a Sketchfab model:
    - title "Female Body base for rpg 2";
    - author Ilya.Anchouz.Danilov;
    - licence "SKETCHFAB Standard";
    - source https://sketchfab.com/3d-models/female-body-base-for-rpg-2-f1c262c6e5e4473cb0ec2b8e1791ac3b.
  - Both possibilities are recorded in `CREDITS.txt`. Settle which applies before release.
- **If Hunyuan3D applies** (Tencent Hunyuan 3D Community License, per the brief):
  - The licence's territory **excludes the European Union, the United Kingdom and South Korea**.
  - Products or services with more than **1 million monthly active users** need a separate licence from Tencent.
  - YouTube Playables and Playgama distribute worldwide, so check both clauses against the full licence text before
    shipping.

---

## rider_female_01_anims (idle and celebration clips)
`assets/export/rider_female_01_anims.glb`: **160,592 B**, `EXT_meshopt_compression`, no meshes, no skin, no
materials. It holds the `rig_rider` node hierarchy (same names as `rider_female_01.glb`, so clips bind by bone name)
and 13 glTF animations sampled at 30 fps. **Lazy-loaded** by the game 1.5 s after it starts (not part of the first
download). Spring bones (`hair_tail_*`, `*_soft_*`) have no channels: the game's springs drive them.

- **Source:** `assets/rider_female_01/rider_female_01_anims.blend` (a copy of `rider_female_01_game.blend` with the
  clips). Scripts in `assets/rider_female_01/scripts/`:
  - `anims.py`: Mixamo retarget library;
  - `handkey.py`: hand-keyed clips;
  - `export_anims.py`: the export, which fails if any clip is missing. It raises meshopt's quaternion filter from the
    exporter's hard-coded 8 bits to 16: at 8 bits the leg rotations rounded differently from key to key, so feet
    planted in Blender slid 1–2 cm in the game (the garage / results "stutter"). Now ≤ 1.2 mm. Note:
    `rider_female_01.glb`'s ride_* poses are still written at 8 bits (single-key poses: a small fixed offset, no motion).
- **Metadata** (custom properties on each action, also in the rig node's extras as JSON `rr_anims`, which is what the
  game reads):
  - `layer`: `upper` or `full`;
  - `loop`;
  - `kind`: `bike` or `standing`;
  - `base`: the ride pose an upper clip was authored on;
  - `mask`: the bones an upper clip may touch;
  - `free`: per hand, the seconds during which that hand leaves its grip;
  - `source`.
- **Upper clips** key only the mask (spine, chest, neck, head, upperarm/forearm/hand L+R). The game applies them as
  a delta from `base` (q_base⁻¹·q_clip) over the live ride pose, so pelvis, legs and feet stay on the seat and pegs.
  Grip IK switches off only inside a hand's `free` window.
- **Full clips** key every non-spring bone and the pelvis translation. The rider root sits at the bike's `stand_point`.
  Feet are planted (0 mm slide in the hand-keyed clips; the dances keep their steps).

| Action | Length | Loop | Layer | Base | Free hand | Source |
|---|---|---|---|---|---|---|
| `sit_idle` | 4.00 s | yes | upper | ride_sit | R 2.40–3.25 s (re-grip) | hand-keyed: breathing, glance left, right-hand re-grip |
| `cel_fist_pump` | 2.50 s | no | upper | ride_sit | L 0.12–2.35 s | hand-keyed: left fist up, 3 pumps, right hand on the grip |
| `cel_wave` | 2.50 s | no | upper | ride_sit | L 0.12–2.38 s | hand-keyed: left hand up, waving, torso turned |
| `cel_point` | 2.20 s | no | upper | ride_sit | L 0.12–2.05 s | hand-keyed: left arm thrust ahead / out, two jabs |
| `cel_arms_up` | 2.50 s | no | upper | ride_sit | L + R 0.12–2.38 s | hand-keyed: both arms up in a V, chest arched |
| `cel_stand_fist_pump` | 2.50 s | no | upper | ride_stand | L 0.12–2.35 s | hand-keyed: standing on the pegs, one arm up |
| `stand_idle` | 4.00 s | yes | full | – | – | hand-keyed: weight shift, breathing, glance |
| `stand_confident` | 4.00 s | yes | full | – | – | hand-keyed: hands on hips, look across |
| `stand_thumbs_up` | 3.00 s | no | full | – | – | hand-keyed: right fist forward (thumb side up), nod |
| `stand_dance` | 3.47 s | yes | full | – | – | Mixamo "Hip Hop Dancing (4)" frames 201–305, retargeted |
| `stand_dance_hiphop` | 3.47 s | yes | full | – | – | Mixamo "Hip Hop Dancing (3)" 225–329 |
| `stand_dance_maraschino` | 3.23 s | yes | full | – | – | Mixamo "Dancing Maraschino Step" 1–98 |
| `stand_dance_silly` | 3.47 s | yes | full | – | – | Mixamo "Silly Dancing" 3–107 |

All loops close exactly (last frame = first frame). The dances' last 8 frames ease back to their first pose.
The Mixamo FBX sources are in `assets/mixamo/`. The other Mixamo files there are unused: Hip Hop (1) duplicates (5),
(2) and (6) are near-static, and the plain "Hip Hop Dancing" barely moves.

---

## helmet_retro_01
Source: `assets/reference/rider/helmet.glb` (provided by the user), fitted and optimised in
`rider_female_01_game.blend`. The visor and goggles were removed, and the hidden inner shell was deleted
(1,742 faces).

| Node | Tris | Notes |
|---|---|---|
| `helmet_retro_01` | 2,239 | LOD0 |
| `helmet_retro_01_LOD1` | 998 | LOD1 |

- **Attachment:** both nodes have the extras `attach_bone = "head"` and `attach_space = "rest_world"`. They are
  stored where they sit on the rider in the A-pose rest (glTF translation (0, 1.625, −0.005)).
- **To attach:** load the rider and the helmet *before* applying any pose.
  1. Compute `local = inverse(headBone.worldMatrix_at_rest) × helmetNode.worldMatrix`.
  2. Parent the helmet node to the `head` bone with that local transform.
  3. `attachHelmet()` in `tools/rider_test/index.html` does exactly this.
- **Material:** `rider_helmet`, base colour 1024², ORM and normal 512², clearcoat (roughness 0.15).
  - The 512 ORM and normal kept the file under 0.25 MB.
  - The ORM is wired as metallic-roughness only (no `occlusionTexture`).
- **Source and licence:** the brief describes the helmet as a Hunyuan3D generation. `helmet.glb` itself carries no
  provenance metadata (only "Khronos glTF Blender I/O v4.0.43"). If Hunyuan3D applies, the same EU/UK/South Korea
  and 1M MAU clauses apply (see `CREDITS.txt`).

---

## env (sky and cloud sea images)
GPT-generated originals in `assets/env/` are kept untouched; `assets/env/process_env.py` (run in Blender's Python:
`blender -b --factory-startup --python assets/env/process_env.py -- <preview dir>`) writes the processed files next to them.
WebP files are straight alpha with the colour bled under transparent pixels; the game uploads them premultiplied.

| File | Size | Used for |
|---|---|---|
| `sky_cloudtop2_4096.webp` | 299,506 B | sky dome + environment light (medium / high); from `sky_cloudTop2.webp` (4080×2040), wrap seam blended, 4096×2048, WebP q92 |
| `sky_cloudtop2_2048.webp` | 126,624 B | same, 2048×1024, low quality (or GPUs without 4096 textures) |
| `cloud_sea_1024.webp` | 276,352 B | tiled cloud sea under the track (seamless, white gaps → alpha); 3×3 proof in docs/reports/env |
| `cloud_puffs_sheet.webp` + `.json` | 94,954 B | 3×2 sprite sheet, trimmed, fringes fixed — **not used** (puffs removed on request) |
| `env_meta.json` | – | sun direction (59.5° up) and colour measured from the sky image, horizon / zenith / below colours, sprite rects |

The sun light direction and colour come from `env_meta.json`, so shadows agree with the sun drawn in the sky.

### Load files made from these (scripts, not by hand)
| File | Size | Made by | Used for |
|---|---|---|---|
| `sky_cloudtop2_512.webp` | 11.5 KB | `game/scripts/make_env_small.mjs` | first-load sky dome (the 2048 / 4096 replace it after gameReady) |
| `cloud_sea_256.webp` | 30 KB | `game/scripts/make_env_small.mjs` | first-load cloud sea (the 1024 replaces it after gameReady) |
| `sky_cloudtop2_env.webp` | 48 KB | `game/scripts/bake_env.mjs` | the PBR environment map (three.js PMREM of the sky, 256 px cube, 6 mip levels, faces mirrored for three's cube sampling), baked so the game never runs PMREM at startup (≈ 1 s of shader compiling). Re-bake when the sky image or three.js changes |

## Optimised model files (`assets/export/opt/`, made by `game/scripts/optimize_glb.mjs`)
Post-export step (CLAUDE.md rule 7), run with `npm run assets:opt` in game/ and checked by `scripts/verify_opt_glb.mjs`
against the exports: node names, parents and local transforms, custom properties, skins and bind matrices, shape keys
(count + names), pose actions, materials and texture names must all match. Geometry is quantised (positions 14 bit,
normals 8, UVs 12, weights 8) and meshopt compressed; quantisation puts its offset/scale on an extra unnamed child node
that holds the mesh, never on a named node (the wheels and the rear shock are animated around their own origin), so
the game finds parts by their glTF node name (`userData.name`), not by `Object3D.name`.

| File | Size | Loaded |
|---|---|---|
| `bike_1_lite.glb` | 203 KB | first load: 256 px textures, LOD1 meshes also on the LOD0 nodes |
| `bike_1_full.glb` | 884 KB | after gameReady: full LOD0 geometry + 1024 textures, swapped in place (`src/scene/modelStream.ts`) |
| `rider_female_01_lite.glb` | 269 KB | first load: 256 px textures (LOD0 + LOD1 geometry, skin, morphs, pose actions) |
| `rider_female_01_tex.glb` | 113 KB | after gameReady: the full textures only, swapped by name |
| `helmet_retro_01_lite.glb` | 59 KB | first load: 256 px textures, LOD1 mesh on the LOD0 node |
| `helmet_retro_01_full.glb` | 195 KB | after gameReady: full geometry + textures |

`*_tex.glb` of the bike / helmet and `rider_female_01_full.glb` are made too (complete sets for tests) but not loaded.

## Fonts (`assets/fonts/`, made by `game/scripts/subset_fonts.mjs`)
Saira Condensed 500 / 700 / 900 and Saira Stencil One (SIL OFL 1.1, from @fontsource), subset to printable ASCII plus
`· – × …` (43 KB for the four). Re-run the script when UI text uses other characters (e.g. a translation).

## Source files (`Ramp_Rider_source.zip`)
| File | What it is |
|---|---|
| `assets/rider_female_01/rider_female_01_game.blend` | game version (step 7: LOD1, optimised helmet). Export from here |
| `assets/rider_female_01/rider_female_01.blend` | rider source before step 7 (build v4f replayed, no LOD1) |
| `assets/rider_female_01/*_pre_thick.blend`, `*_pre_v4.blend` | rider before the 2026-12-09 curvy build (history) |
| `assets/reference/rider/female_curvy_ref.png` (+ `_outline`, `_too_much`) | body-shape reference for build v4f |
| `assets/rider_female_01/rider_female_01_pre_body2.blend` | rider before body pass 2 (history) |
| `assets/riders/riders_work.blend` | earlier scripted-body workfile (female and male), kept untouched |
| `assets/bike_1/bike_1.blend`, `bike_1_work.blend` | bike_1 final and workfile (high-poly bake sources inside) |
| `assets/rider_female_01/textures/`, `assets/bike_1/textures/`, `assets/riders/textures/` | texture sources the blends use |
| `assets/reference/rider/female_base.glb`, `helmet.glb` | rider base body and helmet sources (provenance: see `CREDITS.txt`) |
| `assets/bike/realistic-ktm-dirt-bike-v2-game-ready-low-poly/` | bike_1's downloaded source model (licence pending) |
| `assets/*/renders/`, `assets/bike_1/preview_*.png` | every review render from all steps |

The blends store **absolute** texture paths (`C:/Users/simon/Desktop/rampRider/assets/...`). After unzipping
somewhere else, use File ▸ External Data ▸ Find Missing Files and point it at `assets/`. Or use
File ▸ External Data ▸ Make Paths Relative on the original machine first.
