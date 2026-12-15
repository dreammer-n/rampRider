# Ramp Rider – Art Bible and Asset Pipeline

Part 1 is a verbatim copy of the asset session's `CLAUDE.md` (the rules every asset was built against).
Part 2 is the Blender pipeline used for `rider_female_01` (steps 1–7) and the conversion pipeline used for `bike_1`,
written so the next character or bike follows the same process.

---

# Part 1 – CLAUDE.md (text verbatim; headings moved down one level)

## Ramp Rider – 3D art bible (read before every modelling task)

### Goal
Original game-ready 3D assets for a mobile/web motorbike stunt game (YouTube Playables, Playgama).
Look: polished semi-realistic mobile-game style, like top-grossing mobile bike games.
Clean, readable shapes, real materials, crisp detail. Must NEVER look cheap, blocky or "asset-flip".

### Hard rules
- ORIGINAL designs only. No real brand names, logos or replicas of real bike models (no Yamaha/Honda/KTM/Ducati
  look-alikes). Invent our own brand: "RAMPWORKS" (bikes) and "SKYLINE" (rider gear).
- Real-world scale: 1 Blender unit = 1 m. Apply all transforms before export.
- Y-up GLB export (glTF 2.0), +Z forward in Blender = bike faces -Y in glTF? → Always: bike faces Blender -Y, wheels on ground at Z=0.
- Origin of each object at its real pivot (wheel centre, fork steering axis, bone heads).
- Every object named exactly as specified in the task. No "Cube.003".

### What makes it NOT look cheap (check all)
1. Correct proportions from real reference dimensions (wheelbase, wheel size, seat height). Measure, don't guess.
2. Silhouette first: strong, recognisable shape from the side and 3/4 view before any detail.
3. Bevels on every hard edge (Bevel modifier, 2 segments, ~2–5 mm) + Weighted Normal modifier + smooth shading.
   NO faceted flat shading, NO razor-sharp box edges.
4. Panel breaks: fairings split into separate panels with small gaps/insets, not one blob.
5. Secondary detail where the eye goes: brake discs with holes, calipers, chain + sprockets, shock spring,
   exhaust with tip, mirrors, lights, foot pegs, levers, cables, radiator grille, tyre tread.
6. Materials (PBR, Principled BSDF): gloss paint with clearcoat, brushed/polished metal, matte rubber,
   carbon fibre accents, emissive lights, tinted glass. Never one flat colour per object.
7. Baked ambient occlusion and edge wear (subtle) into the base colour/ORM so it looks good in a
   simple WebGL renderer.
8. Livery: 2–3 colour paint scheme with stripes/numbers/our own fake brand decals. Colours on a
   separate "paint" material slot so the game can recolour.
9. Consistent texel density; no blurry or stretched textures.

### Game budgets
- Bike: 8–14k triangles (LOD0), plus LOD1 at ~40%.
- Rider: 8–12k triangles incl. helmet, one skinned mesh.
- Props/obstacles: 300–2,000 triangles.
- Textures: one 2048 atlas per bike, one 2048 for rider (Base Color, ORM packed, Normal). Export as WebP/KTX2-ready PNG.
- Max 3 materials per asset (paint, body, glass/emissive).

### Delivery per asset
- /assets/<name>/<name>.blend, <name>.glb (Draco or meshopt compressed), textures/, preview_*.png
- Previews: Eevee renders, 3-point light + HDRI, 1024x1024: side, front 3/4, rear 3/4, top, close-up detail.
- Short report: triangle count, materials, texture sizes, GLB size, object list with pivots.

### Work loop (mandatory)
1. Block out silhouette → render side + 3/4 → compare against the checklist above.
2. Add panels and secondary detail → render → critique honestly: list 3 things that still look cheap.
3. Fix them. Repeat until no item on the checklist fails. Show me the final renders before exporting.
4. Never claim "done" without renders.
---

# Part 2 – Pipeline used for rider_female_01 (steps 1–7)

Tools: Blender 5.2 driven by Python. The scripts named below are in `assets/scripts/rider_female_01/`. Inside a
Blender session, load them with `exec(open(".../boot.py").read())`. That installs the helper modules into
`bpy.app.driver_namespace` (`D["load"]("rig.py")` and so on). Paths at the top of `boot.py` and `export_game.py` are
absolute (`C:/Users/simon/Desktop/rampRider/...`): change them for a new machine.

Every step ends with renders compared against the reference (overlay or side-by-side), a critique and fixes, then
a STOP for review. Nothing was called done without renders.

### Step 1 – References
- Turnaround sheets (front, side facing left, back) for the female and male riders: `assets/reference/rider/female_*.png`
  and `male_*.png`, plus `female_proportion_detail_ref.png`.
- `view.py` renders orthographic views at the sheet's scale and overlays the silhouette on the sheet (`overlay()`,
  `ref_mask()`), so proportions are measured, not guessed.

### Step 2 – Base body
- Start from a base mesh: `assets/reference/rider/female_base.glb`. Its provenance is unresolved (see `CREDITS.txt`).
  It is A-pose, textured, with face and hair. Real scale (1.70 m class), feet on Z=0, facing −Y.
- `reshape.py`: topology-preserving smooth deformers, symmetric in X. They always restart from stored base positions
  (attribute `co0`), and per-part masks (attribute `part`: torso, head, hair cap…) match the overlay to the sheet.
- `face_tex.py`: paints the stylised face on a copy of the base colour (lips, eyes, skin warmth, blush), using UV
  regions found from 3D face landmarks.
- Gate: front, side and back overlays against the sheet. The body surface must be smooth, because the outfit
  follows it.

### Step 3 – Outfit, hair, helmet (real modelled meshes, never an inflated body copy)
- `suit_tex.py`: the leather suit is painted into the body's 2048 UV atlas. Seams, panel lines, wrinkles and mottling
  are evaluated as 3D functions per texel.
- `gear.py` / `step3_build.py`:
  - Meshes: `gloves_01`, `boots_01`, `collar_01`, `zip_01`, `belt_01`.
  - Each is its own geometry with thickness, bevels and a Weighted Normal modifier.
  - All share one procedural material, `rider_gear`, keyed by a per-face `gear_id` attribute (0 black leather,
    1 silver metal, 2 rubber sole, 3 navy leather), so they need no UVs or texture memory.
- `hair_style.py` / `hair_restyle.py`: the generated hair becomes a low ponytail at the nape, hanging down the back
  and clearing the helmet edge.
- `helmet_fit.py` / `helmet_opt.py`:
  - Starting point: the provided `helmet.glb`.
  - Fit: rotated so the peak points −Y, then scale and offset are searched so the inner shell clears head and hair.
  - Optimise: low-poly shell, then 1024 bakes from the high-res helmet (base colour, ORM, normal).
- Decided by the user: no goggles. Outfits are separate meshes. The face is visible under the open-face helmet.

### Step 4 – Face and detail pass
- Stylised female face matching the sheet: eyes, nose, red lips, jawline. Close-up renders front and 3/4.

### Step 5 – Rig, weights, ragdoll and spring data
- `rig.py`: `rig_rider` in the A-pose rest; 23 bones in all (see `ASSETS.md`):
  - 17 main ragdoll bones;
  - soft bones `chest_soft_L/R` and `glute_soft_L/R`;
  - ponytail bones `hair_tail_1/2`.
  Weights are distance-to-bone on the full body source, with region and side filters.
- `skin.py`: skins every mesh. Rigid parts (buckle, zip pull) follow one bone.
- `rig_data.py`:
  - Blender Limit Rotation constraints (local Euler from rest, degrees).
  - glTF extras on each bone: `rd_*` ragdoll shapes, mass and limits, plus `spring_*` values. Total mass 67.2 kg.
- `corrective.py`: `corr_knee_L/R` shape keys on `body_female` and `boots_01` (boot back-rim fold and thigh compression),
  driven by knee flex from 110° (0) to 150° (1).
- `rig_tests.py`: 22 extreme poses (`POSES_A` / `POSES_B`) at the joint limits, plus soft-bone tests. Render and check:
  no tearing, candy-wrapping or clipping.

### Step 6 – Ride poses on the bike
- `ride_poses.py` + `ride_specs.py` (v3):
  - Nine single-key actions on `rig_rider` (names in `ASSETS.md`).
  - Each is solved against `bike_1`'s `seat_point`, `hand_L/R` (grips) and `foot_L/R` (pegs).
  - The rig object stays at the bike origin; the pelvis bone carries the pose translation.
  - Hard constraints: joint limits, no clipping (parity ray test), hands on grips, boots on pegs (except the
    superman pose and the inside leg in leans), ponytail down the centre of the back.
- `body2.py`: body pass 2.
  - Fuller athletic build, 0.51 m arms, matched to `female_on_bike_ref*.png`.
  - Re-runs rig → skin → limits → correctives (order documented in its docstring).
- Gate: 3×3 back-view sheet next to `female_poses_back_ref.png`, side and front 3/4 sheets, a 50% blend test, and a
  grade per pose.

### Step 7 – Optimise and export
- Work on a copy (`rider_female_01_game.blend`). Never touch the source blend.
- Triangle budget (rider ≤ 12k, helmet ≤ 3k):
  - Cut hidden geometry first (the helmet's inner shell was removed after a visibility test).
  - Then drop bevel segments where they don't show (1-seg vs 2-seg render comparison).
- LOD1 (~40%): decimated copies, with the face protected by an inverted head-weight vertex group. Joined into one
  mesh, same rig, no shape keys, ≤ 4 influences.
- `export_game.py`:
  - Rider: one rider GLB at 1024 plus an `_hq` variant at 2048.
  - Helmet: a separate GLB stored at the rest pose with `attach_bone` extras.
  - Format: meshopt, WebP, Y-up. No cameras or lights.
- `verify_glb.py` on every export. Then load the exports in `tools/rider_test/` and check poses, IK, springs,
  correctives and ragdoll.

---

# Part 2b – Pipeline used for bike_1 (downloaded model → bike_1)
1. Inspect the source: triangles per object, materials, texture cost.
2. De-brand and restyle:
   - remove all logos;
   - new RAMPWORKS livery (electric blue, black, white, #07);
   - split into real parts with pivots at the real joints:
     - `bike_body` (frame);
     - `fork` (on the steering axis, ~27° rake);
     - `wheel_front` / `wheel_rear` (at the axles);
     - `swingarm` (at the pivot);
     - `shock_rear`.
3. Rebuild low-poly versions (`lp` collection) and bake the high-poly look (`hp_*`, `w_*` objects) into one 2048
   atlas (base colour, ORM, normal), with 1024 copies. Three materials: `paint` (recolourable), `body`,
   `glass_emissive`.
4. Add the gameplay empties (`seat_point`, `hand_L/R` on the grips, `foot_L/R` on the pegs) and build the LOD1 hierarchy
   (`lod1` collection).
5. Export with `assets/scripts/bike_1/export_bike.py` (meshopt, WebP) and verify with `verify_glb.py`.

Note: the art bible forbids replicas of real bike models. bike_1's frame and silhouette still come from a model
sold as a KTM dirt bike: only the logos and livery were replaced. Treat it as a placeholder until an original frame is
modelled, or until its licence (pending, see `CREDITS.txt`) is confirmed to allow this use.

# Checklist for the next character
- Copy the rider scripts. Change the absolute paths in `boot.py`, `export_game.py` and `view.py`.
- Keep the same bone names and extras keys. The game code reads `rd_*` and `spring_*` by name.
- Keep the A-pose rest, Blender −Y forward, feet on Z=0, and real scale.
- Budget: ≤ 12k tris (LOD0), ~5k (LOD1), ≤ 3 materials, one 2048 set (+1024).
- Run `verify_glb.py` on every export and look at it in `tools/rider_test/` before handing off.
