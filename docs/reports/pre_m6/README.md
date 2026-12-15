# Pre-M6 report: rider celebrations and idles

> **Superseded in parts** by [../pre_m6b/README.md](../pre_m6b/README.md) (2026-12-13): TWERK removed, on-bike
> celebrations moved from the finish line into the race (after jumps / stunts), dances on the results, plain sky world.

## What was built
- **14 clips** in a separate lazy-loaded file, `assets/export/rider_female_01_anims.glb`: **133,408 B** (target ≤ 400 KB).
  - **5 dances retargeted from Mixamo:** `stand_dance`, `stand_dance_hiphop`, `stand_dance_maraschino`,
    `stand_dance_silly`, `stand_dance_twerk`.
  - **9 clips hand-keyed in Blender** (Mixamo had only dances):
    - standing: `stand_idle`, `stand_confident`, `stand_thumbs_up`;
    - on the bike: `sit_idle`, `cel_fist_pump`, `cel_wave`, `cel_point`, `cel_arms_up`, `cel_stand_fist_pump`.
  - `verify_glb.py` passes (it now also checks anims files).
  - The full table (length, loop, layer, base pose, free-hand window, source) is in `assets/ASSETS.md`.
- **`stand_point` empty on bike_1**, on the bike's left beside the rear half, turned 25° toward a front-left camera.
  - bike_1 was re-exported through `export_bike.py` and grew by 236 B. `verify_glb.py` passes.
  - Every standing clip was checked against the bike meshes from this spot: 0 overlaps.
- **Animation player** (`game/src/rider/Animator.ts`) has two modes:
  - **On the bike:** upper-body clips are applied as a delta from the pose they were authored on, over the live ride
    pose, so hips stay on the seat and boots on the pegs. Grip IK fades out (0.18 s) only for the celebrating hand,
    inside that hand's free window, and back in afterwards.
  - **Standing:** full-body clips, with the rider root at `stand_point`.
  - **Common to both:** crossfades are 0.25 s. Springs (ponytail, soft tissue) and knee correctives keep running on top.
    Nothing allocates per frame.
- **Choreography** (`game/src/app/riderShow.ts`):

  | Where | What plays |
  |---|---|
  | Title, level select | `sit_idle` |
  | Garage | standing, `stand_idle` ⇄ `stand_confident` |
  | Garage, tapping a MOVE | previews it on the turntable, locked ones too |
  | Finish line | equipped on-bike celebration (pegs variant when standing; ARMS UP only in a wheelie or when stopped, else FIST PUMP after 2 s) |
  | Results | standing beside the bike, equipped standing celebration (gold → VICTORY DANCE if owned), camera turned to face her |
  | Combo landing ≥ 900 points | 1 s one-hand fist pump |

- **Catalog:** category `celebration` in `catalog.json`. A new celebration is a catalog row plus a clip, no code.
  - Two equip slots (on-bike and standing), each with a free default: FIST PUMP and THUMBS UP.
  - 9 more are unlockable, shown locked in a new garage **MOVES** tab with stick-figure glyphs.
  - TWERK is kept as an unlockable, as you asked.

## How to test every animation
- **Dev server:** `npm run dev` in `game/`, open `http://localhost:5173/?animtest`.
- **Production build:** add `?debug&animtest`.
- The panel (top left) has:
  - **One button per clip.** On-bike clips play on the parked bike, and also while riding. Standing clips play beside
    the bike.
  - **Speed** (0.5× / 1× / 2.5×) and **loop** toggles.
  - **SCREENS shortcuts:** title, garage, results (gold), finish (equipped), 1 s combo pump, clear.
  - **A live status line:** both crossfade slots with their weights, and the grip IK weight of each hand.
- **Scripts:** `node scripts/anim_frames.mjs` (all strips), `node scripts/anim_report.mjs` (perf and screenshots),
  `node scripts/anim_smoke.mjs`.

## Frame strips (rendered by the game, 6 frames per clip)
- `strip_on_bike.png`: the 6 upper-body clips.
- `strip_standing.png`: the 8 full-body clips.
- `strip_blend.png`: crossfades.
  - `cel_wave` blending over `sit_idle`: left grip IK goes 1 → 0.63 → 0, right stays 1.
  - `stand_idle` → `stand_thumbs_up`.
- `sheet_screens.png`, in real flows:
  - finish line with WAVE while rolling out at 91 → 50 km/h;
  - results with gold → VICTORY DANCE;
  - garage MOVES tab;
  - preview of a locked dance.
- `title_sit_idle.png`.
- Single frames are in `frames/`, with weights in `frames/index.json`.

## Numbers
| | |
|---|---|
| Anims file | 133,408 B, lazy (fetched 1.5 s after start; parsed and bound in ~40 ms on desktop) |
| Initial download | 7.52 MiB (everything except the anims file and the debug chunks) |
| Total with lazy files | 7.65 MiB |
| Rider update, 4× CPU throttle | ride pose only 0.83 ms · with `sit_idle` 0.90 ms · `cel_arms_up` 0.70 ms · standing 0.41–0.44 ms |
| FPS, headless, 4× CPU throttle | 48–66 in every case, with no pattern by clip. The headless GPU swings ±10 fps between runs, as in M5, so the rider-update time above is the reliable figure (`perf_anims.json`) |
| Tests | m5_flow 22/22 pass · race_flow all pass in portrait and landscape (after updating its results wait, see below) · no page errors |

M5's report said 7.38 MiB total. The anims file adds 0.13 MiB lazily. The rest of the difference (~0.14 MiB of
initial download) I couldn't attribute, because M5 didn't record per-file sizes. The new code itself is a few KB.

## Retargeting problems and fixes
| Problem | Fix |
|---|---|
| Mixamo T-pose rest against our A-pose rest | Rotations are transferred in world space with a per-bone correction (source rest⁻¹ · swing onto the target bone · target rest), so the rest-pose difference never enters the motion |
| Scale (armature 0.01, 90° X) and proportions | Pelvis follows the hip joints scaled by leg length (0.953), plus a 2.2 cm ground offset |
| Root motion | Horizontal drift removed (in place, centred on the clip window); vertical bounce kept |
| Foot sliding | Legs re-solved with two-bone IK onto the scaled source ankle paths. Hand-keyed standing clips measure 0 mm slide. The dances keep their own steps |
| Unmapped Spine1 / Shoulder / fingers / toes | Folded automatically: each mapped bone takes the source's world rotation, which already includes them |
| Forearm stuck at ~97° | Euler YXZ gimbal lock at a 90° elbow. Elbows and knees are now clamped with a swing-twist split instead |
| 180° flips at feet and thighs, knees bending sideways | Closest-to-rest Euler decomposition; knee bend plane from the toe direction with the anatomical hinge sign |
| Hand twist (the hand has no twist axis) | Moved into the forearm |
| Joint limits | Everything clamped to `rd_limits`. Largest remaining clamps are on feet (≤ 46°, deep foot rolls in the dances), hands (≤ 33°) and head (32°, twerk), so those moments are slightly flattened |
| `cel_stand_fist_pump`: the fist hit the helmet | The `ride_stand` lean put the overhead target outside the shoulder limits. Torso straightened by 22° and fist aimed out and forward |
| Hands on hips sank into the hips | Moved up to the waist. The wrist can't bend far enough within its limits to wrap the fingers fully |
| Relaxed arms brushed the thighs (235 triangle pairs) | Hands moved out by 5 cm; now 16–24 pairs at single frames |
| `cel_point` crossed the face | Re-aimed ahead and out at shoulder height |
| Export: anims file bloated to 394 KB | Forced sampling wrote T/R/S channels for every bone. Now only animated channels are exported: 133 KB |
| Export: `cel_point` missing from one export | Stray NLA tracks from an interrupted export. The export script now clears them and fails if any clip is missing |

Remaining self-contact, measured in Blender without springs:
- **Dances:** thigh against thigh 9–46 triangle pairs at single frames (inner thighs touching in deep steps); hands
  against thighs in SILLY and TWERK, where the dance puts the hands on the knees.
- **Hands on hips:** gloves against hips up to 60 pairs. That's the resting contact.
- **Ponytail against torso:** not judged in Blender (no springs there); in game the springs and their collision handle it.

## Known issues / for you to decide
- **TWERK** is in the catalog as an unlockable (550 coins). You said you'll decide; removing it means deleting one
  catalog row and the clip.
- **No finger bones:** the gloves are modelled as a fist, so THUMBS UP is a fist held forward (thumb side up) and
  POINT AHEAD is a thrust fist. These two read the weakest.
- **Standing on slopes:** she stands in the bike's frame, so on a sloped deck she tilts with the bike. Boots measured
  0.2–1.3 cm above the deck at the menu park.
- **Garage framing:** standing previews in portrait crop her lower legs slightly.
- **Combo fist pump:** on/off and the threshold are config values (`RIDER.celebrate`), not a player setting.
- **Real phone check needed:** CPU cost is measured above, but the real-device FPS check is still open.
- **Test change:** the results screen now waits for the finish celebration (≤ 4 s after the line, was 1.2 s), so I
  updated `race_flow.mjs` to wait for the results screen.
- **Overwritten M3 screenshots:** that `race_flow.mjs` run wrote its screenshots to its default folder,
  `docs/reports/m3/`, and replaced the M3 report's 10 race screenshots with ones from the current build. The originals
  were untracked and can't be restored.
- Nothing is committed.
