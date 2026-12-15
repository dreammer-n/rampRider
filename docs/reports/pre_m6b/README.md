# Pre-M6 follow-up: celebrations in the race, dances on the results, plain sky

## What changed
- **TWERK removed:**
  - deleted from the catalog, the Blender file and the export;
  - `rider_female_01_anims.glb` is now 13 clips, 121,512 B (was 133,408 B), and `verify_glb.py` passes.
- **On-bike celebrations play in the race.** The equipped one (FIST PUMP by default) plays after a jump or stunt
  landing judged GOOD or PERFECT, when one of these is true:
  - a trick was landed;
  - the airtime was at least 1.6 s;
  - it was a PERFECT landing after at least 0.9 s of air.

  How it behaves:
  - One hand stays on the grip, and it lasts about 2 s.
  - At most one plays every 7 s.
  - Taking off again cuts it.
  - Standing on the pegs uses the pegs variant.
  - ARMS UP plays only in a wheelie or when nearly stopped.
  - Nothing plays at the finish line any more, and the results come up 1.2 s after the line again.
- **Audio hook:** each celebration sends an event (`celebrate`) with the clip, a reason (`stunt` / `bigair` /
  `perfect`) and the points. M6 plays the voice line from it ("yeah!" / "whoooa!" / "yes!", AUDIO.md V5).
- **Finished race = dance:**
  - On the results screen she stands beside the bike and loops the equipped dance.
  - VICTORY DANCE is now free and the default. SILLY, STEP and HIP HOP are unlockables.
  - THUMBS UP and HANDS ON HIPS are no longer celebrations. Hands-on-hips stays as a garage idle, and the thumbs up
    now plays in the garage after you buy a suit, helmet or bike.
  - Old saves get the coins back for retired items (HANDS ON HIPS 150, TWERK 550) and have VICTORY DANCE equipped.
- **Plain sky-blue world:**
  - Removed the clouds, buildings, water, sky shader and the pillars under the road.
  - The background and fog are one sky blue (#8ccaf2).
  - The old cloud and city code is kept outside the build in `game/_archive/scene/` for reference.

## The standing shake: what I found and fixed
I measured before changing anything (`scripts/anim_shake.mjs`, `anim_finish_shake.mjs`, `anim_live_jitter.mjs`):
- **Not the bike.** The parked bike moves less than 0.06 mm per frame, both in the menus and right after a finish.
  The world anchor below makes no measurable difference to the shake.
- **The clips** (`scripts/anim_jitter.mjs`). They're stored at 30 fps, and the game blended linearly between
  frames. On a 60–144 Hz screen that changes her speed 30 times a second, which reads as trembling, and it's worst
  in fast motion. The retargeted mocap dances also had frame-level noise, with the motion reversing on 25–40 % of
  frames.
  - **Fix:** smooth (Catmull-Rom) interpolation between frames, plus a light smoothing filter on the mocap dances
    when they load. Loops stay seamless, and the hand-keyed clips are unchanged.
  - **Result:** on the results dance at 144 Hz, the frame-to-frame jerk dropped from 0.29 to 0.11 °/frame² on
    average and from 2.3 to 0.5 at peak. The standing idle went from 0.029 to 0.025.
- **A real bug found on the way:** going from the results to the garage left her standing inside the bike. Parking
  the bike back on the deck counts as a respawn, which put her back on the bike while the game still thought she
  was standing.
  - **Fix:** she is now placed in the world beside the bike rather than attached to it, and is stood up again
    after any respawn.

Please check the shake on your screen. If you still see it, tell me where (garage, results, which clip).

## How to run
- `cd game && npm run dev`, then open `http://localhost:5173/?animtest`.
- The panel has a "stunt landing (equipped)" button that fires a fake landing; it only plays while riding.
- In normal play, land a jump with air or a trick.

## Checks run (production build)
- **Flow tests:** m5_flow 22/22, race_flow ALL PASS (portrait and landscape), anim_smoke 13 clips with no errors.
- **Celebrations in the race** (`scripts/anim_ingame.mjs`, autopilot):
  - 10 celebrations on levels 1, 3 and 5, about 2 s each;
  - one hand on the grip each time;
  - no errors;
  - a separate check confirmed that a take-off cuts the clip.
- **Save migration:** an old save owning TWERK and HANDS ON HIPS gets +700 coins and VICTORY DANCE equipped.
- **Performance** (`level_perf.mjs`, headless Edge):

  | Level | Profile | FPS (median) | Draw calls | Triangles |
  |---|---|---|---|---|
  | 1 | desktop | 144 (M5: 44) | 59 (M5: 77) | 176k (M5: 260k) |
  | 1 | phone portrait, 4× slower CPU | 121 (M5: 60) | 59 | 176k |
  | 3 | phone portrait, 4× slower CPU | 84 | 73 | 216k |

  The GPU isn't throttled in these tests, so a real-phone check is still needed. The main gain is that the city
  and clouds are gone.
- **Bundle:** initial 7.50 MiB (was 7.52). The animation file is loaded later.

## Screens
- `ride_celebration.png`: the in-race fist pump.
- `ride_plain_sky.png`: the plain sky.
- `results_dance.png`: the results dance.
- `garage.png`: after the results.
- `title.png`: the title screen.

## Known issues
- With the pillars gone, the track's underside is visible against the sky on big drops (it floats). This is
  expected until the new backdrop.
- The autopilot mostly rides standing, so the tests mainly saw the pegs fist pump.
- THUMBS UP and POINT AHEAD still have no finger bones.
