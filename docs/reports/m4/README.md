# Milestone 4 – Obstacles + stunts: report

## What was built
- **Obstacles** (code-generated, Rapier, one instanced mesh per kind):
  - **Moving**: swinging hammer, spinning bar, pusher wall, rolling drum in half-pipes. They run on kinematic bodies
    from the level clock with a seeded phase, so a level is the same every run.
  - **Static**: concrete barriers and gantry posts.
  - **Light props**: cones, barrels, crates, tyre stacks. These are dynamic bodies that start asleep and get knocked away.
  - Hitting a heavy obstacle is a crash.
- **Placement and clean-line check.** The generator places time-scheduled obstacle sections (L1 3, L2 4, L3 5),
  rolling drums in half-pipes, tyre walls outside tight curves, boost pads and stunt rings.
  - Every section is checked for a steerable clean line across 16 arrival phases (see the decisions log).
  - All 15 sections in L1–3 pass. Static sections have no timing, so they need 1 phase.
- **Level 1 is the tutorial.** Elements come in a fixed order, with a one-line hint before the first of each:
  1. kicker
  2. gap
  3. cones
  4. barriers
  5. hammer
  6. boost pad
  7. mega ramp
  8. stunt pose
- **No coin pickups** (per your feedback). Coins come from banked stunts and perfect landings.
- **Stunts**:
  - Rotation tricks: back/front flips, 360 spins and barrel rolls (data in code), counted by integrating rotation about
    the bike's own axes.
  - Rider poses: superman and no-hander, from a data-driven list. Hold STUNT/Space plus a direction; let go before landing.
  - Other tricks: airtime, wheelie, near-miss / close call, ring fly-through.
- **Landing judge**: PERFECT, GOOD or CRASH, from the touchdown angle, impact speed and wheel timing. The grade also
  drives the rider's landing absorption.
  - PERFECT gives ×1.5 points, +5 coins and +3 m/s.
- **Combo**: points × number of tricks in one airtime. A landing banks it, a crash loses it.
  - The trick text is slanted bold italic with no boxes, e.g. "RING + NO-HANDER + BACKFLIP ×3 · GOOD".
- **Mega ramp reworked** so flips fit: ~2.3 s of air instead of 1.2 s. Air authority was raised to match.
- **Save per level**: best time, medal, best stunt score, best coins; plus the coin wallet.
- **Rules**: all tuning values and rules are in docs/GAME_DESIGN.md → Decisions log (M3 + M4 entries).

## How to run
`cd game && npm run dev`, or `npm run build` and serve `dist/`.

The test scripts are listed in game/README.md:
- `stunt_test.mjs`
- `obstacle_test.mjs`
- `validate_levels.mjs`
- `tutorial_shots.mjs`
- `level_maps.mjs`
- `level_perf.mjs`

## Results (all run headless in Edge against the production build)
| Test | Result |
|---|---|
| validate_levels: L1 / L2 / L3 ridden on the clean-line autopilot | 58.7 s / 70.9 s / 89.8 s; 0 crashes, 0 falls; all sections pass |
| stunt_test, 10 scenarios | 10/10 PASS (`stunts.json`) |
| obstacle_test, 8 cases | 8/8 PASS (`obstacles.json`) |
| race_flow, input_test, checks, crash, drive (regressions) | all pass |
| tutorial_shots, portrait (touch) + landscape (keyboard) | all 8 hints, in order |

Stunt results off the L1 mega ramp:

| Scenario | Landing | Combo text |
|---|---|---|
| clean | PERFECT 9.0° | RING · PERFECT |
| backflip | PERFECT 10.4° | RING + BACKFLIP ×2 · PERFECT |
| frontflip | PERFECT 3.9° (GOOD 16.9° on an earlier run) | RING + FRONTFLIP ×2 · PERFECT |
| spin360 | PERFECT 3.7° | RING + 360 ×2 · PERFECT |
| superman | PERFECT | RING + SUPERMAN ×2 · PERFECT |
| nohander | PERFECT | RING + NO-HANDER ×2 · PERFECT |
| combo | GOOD 15.9° | RING + NO-HANDER + BACKFLIP ×3 · GOOD (+3194, 31 coins) |
| pose_crash (pose held into landing) | CRASH (stunt) | combo lost |
| nose_crash (over-rotated) | CRASH (landing) | combo lost |
| wheelie | — | WHEELIE 25 M |

Medal times were re-derived from the clean runs:

| Level | Gold | Silver | Bronze |
|---|---|---|---|
| L1 | 61.5 | 68 | 79.5 |
| L2 | 74 | 82 | 96 |
| L3 | 93.5 | 103.5 | 121.5 |

## Pictures
- `sheets/`: an 8-frame sequence each.
  - Obstacles: barrier hit, hammer hit, hammer / pusher / spinner clean pass, cone, barrel, crate.
  - Tricks: backflip, frontflip, spin360, superman, nohander.
  - Landing grades: perfect (clean / backflip), good (frontflip), crash (nose_crash, pose_crash).
  - Also: combo, wheelie, and the tutorial in portrait and landscape.
- `frames/`: all raw frames.
- `maps/level1-3.png`: top-down overview plus the track unrolled into 400 m strips, showing:
  - every obstacle, boost pad, ring, jump and checkpoint;
  - each section's clean-line result.

## Performance
`game/scripts/level_perf.mjs`, 90 s of real-time autopilot per run. The phone rows use 4× CPU throttle, DPR 3, 390×844 (portrait) or 844×390 (landscape).

| Level | Profile | fps median / p5 | CPU ms median / p95 | Draw calls max | Tris max |
|---|---|---|---|---|---|
| L3 (busiest: 37 obstacles) | desktop 1920×1080 | 53 / 34* | 2.3 / 4.1 | 94 | 213 k |
| L3 | phone portrait 4× | 66 / 45 | 13.2 / 23.3 | 87 | 201 k |
| L3 | phone landscape 4× | 64 / 48 | 13.2 / 21.5 | 94 | 213 k |
| L2 | phone portrait 4× | 72 / 52 | 11.8 / 18.7 | 86 | 229 k |
| L2 | phone landscape 4× | 68 / 51 | 12.6 / 24.4 | 86 | 231 k |
| L1 | phone portrait 4× | 76 / 54 | 11.2 / 17.0 | 74 | 170 k |

\* Headless desktop fps is set by the compositor and varies from run to run (42–144). The desktop CPU time per
frame (2.3 ms) is the meaningful number.

A per-frame trace of L3 on the phone profile, step and render timed separately:
- Physics step: 2.4 ms average, 13.5 ms p95 max.
- Render: 10.4 ms average.
- About 1 physics step per frame, no catch-up spiral.

Light props are created asleep and settle within the first second. Moving obstacles are kinematic, and each kind is
one instanced mesh, so 37 obstacles add about 12–20 draw calls.

A first run had shown a 4× phone p5 of 8 fps on L3. It overlapped with other browser jobs (contact sheets, maps)
competing for the CPU; isolated reruns give the numbers above.

Bundle: 6.90 MiB total (M4 added about 30 KiB of code).

## Tuning values
- **Trick thresholds.** A flip counts at 285° (360 − 75; the jump's arc works against backflips), a spin at 310°.
  - Air bonus over 1 s; wheelie from 1 s.
  - Near-miss < 0.9 m from a heavy obstacle at > 12 m/s; close call < 0.4 m.
  - Pose minimum hold: 0.3 s (no-hander), 0.35 s (superman). Pose blend rate 9/s.
  - Flip input comes back once the pose weight is under 0.5; landing with pose weight > 0.3 is a crash.
- **Points.**
  - backflip 500, front flip 600, 360 300, barrel roll 500;
  - superman 250 + 400/s, no-hander 150 + 250/s;
  - ring 300, near-miss 150, close call 250;
  - air 100/s over 1 s, wheelie 10/m.
- **Combo.** Σ points × number of tricks. PERFECT ×1.5.
- **Landing.** PERFECT = both wheels within 0.15 s, ≤ 12°, ≤ 14 m/s into the surface. Crash rules are unchanged from M2.
- **Coins.** 1 per 100 banked points; +5 for PERFECT.
- **Boost pad.** +7 m/s, capped at 44 m/s, FOV kick 9°. None within 200 m before a section; none where it would
  overshoot a landing.
- **Mega ramp.** Lip 26° over 20 m, knuckle 6 m below the lip, placed for a 92 % rider.
- **Air control.** Pitch 10 rad/s² up to 5.0 rad/s; yaw 10 rad/s² up to 5.2 rad/s; full control after 0.47 s.
- **Obstacles.** Speed change > 5 m/s on an obstacle hit = crash.
  - Hammer: 6.3 m arm, ±62°, 3.2–3.8 s period.
  - Spinner: 3.4–4.2 s period.
  - Pusher: 0.5 m stroke, 3–3.6 s period.
  - Roller: 1.2 m radius, 3.6–4.4 s period.
  - Prop masses: cone 3 kg, crate 12 kg, barrel 18 kg, tyres 20 kg.

## Bugs found and fixed while testing
- **Tricks lost on landing.** A landing bounce during the 0.15 s judging window wiped the trick list (spins and rings
  went missing). Fixed in Stunts.
- **Respawn launched the bike.** Restarting or respawning soon after a crash flung the bike into the air: the
  teleport kept the crash site's ground normal, which the terrain-rate feed-forward read as a 35 rad/s ground
  rotation. Fixed in BikeController.teleport.
- **Wrong crash reason.** A crash while still posing was reported as a 'landing' crash. It now counts as 'stunt'.
- **Boost pad before the hammer.** L1's boost pad sat right before the hammer. Boost pads now keep 200 m clear of
  sections; L1's pad moved to the mega approach.
- **Unused barrel wall.** No level placed a barrel wall; L3 now has one (moving share 0.8 → 0.6).
- **Tutorial hints overlapping or skipped.** Hints now queue and run on the race clock, so they hold while paused.
- **Long combo text clipped in portrait.** The trick text now wraps.

## Known issues
- **Camera in the air.** On the mega ramp the chase camera stays high and far back, so the bike reads small during
  flips in portrait. Proposed for the camera/polish pass.
- **Front flips are harder than backflips** (~420° vs ~300° to land square). That's intended (600 vs 500 points),
  but it's tight; the test needs an early release.
- **Wall-clock banners.** The checkpoint banner (from M3) still uses wall-clock time, so it stays up while paused.
  Tutorial hints were moved to the race clock.
- **Map overlaps.** The level maps show tyre walls and boost pads on the unrolled strip, so curves aren't visible
  there (they are in the overview).
