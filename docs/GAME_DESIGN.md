# Ramp Rider – Game Design

## One line
Ride a dirt bike across huge concrete mega-ramps, half-pipes and obstacle courses floating high above the
ground and water, reach the finish fast with style – and when you crash, the rider goes ragdoll.

Inspiration (gameplay and layout only, nothing copied): GTA 5 mega-ramp / skyscraper stunt mods,
GT Cars Mega Ramps, PolyTrack (instant restarts, chasing times), Trials (stunts, flips).

## Platforms and audience
- Published through **Playgama** (Playgama Bridge SDK). After Playgama's review it is distributed to their partner
  network, including **YouTube Playables**. So it must pass Playgama moderation AND YouTube Playables requirements.
- Phones (**portrait first**, landscape too), tablets, PC browsers. Fully responsive.
- **First 30 seconds matter most** (Playgama's key metric): tap Play → riding within seconds; level 1 teaches by
  doing (on-screen control hints during the first ride), no tutorial screens.
- General audience 13+. Funny, physical, not gory.

## Core loop
1. Pick a level (or continue) → countdown 3-2-1-GO at the start gate.
2. Ride through checkpoints to the finish: jump ramps, fly, land, dodge obstacles, do stunts.
3. Crash → slow-motion ragdoll moment → respawn at the last checkpoint (time keeps running).
   Falling off the track → long fall + scream → respawn.
4. Finish → results: time, medal, stunt score, cash earned.
5. Spend cash in the garage (bikes, helmets, outfits, colours) → next level.

## Winning a level (all of these)
- **Finish** the level to complete it and unlock the next.
- **Medals by time:** bronze / silver / gold thresholds per level (gold is hard). Medal shown on level select.
- **Stunts earn coins** (and stunt score). Coins also from pickups on the track.
- Best time and best stunt score saved per level. Leaderboard score sent to YouTube (`sendScore`):
  the total of the best stunt score of every level (leaderboard `total_stunt_score`, sent after each finish).

## Controls (full 3D)
| Action | Touch | Keyboard | (Gamepad, later) |
|---|---|---|---|
| Throttle | right-side GAS button | W / ↑ | RT |
| Brake / reverse | right-side BRAKE button | S / ↓ | LT |
| Steer left/right (on ground) | left-side ◀ ▶ buttons (option: tilt or virtual stick) | A D / ← → | left stick |
| In air: pitch (front/back flip), pressed anew after take-off | GAS / BRAKE (Trials-style) | W / S | left stick Y |
| In air: spin / lean | ◀ ▶ | A / D | left stick X |
| Stunt pose (superman / no-hands) | STUNT button (hold) | Space (+ direction picks the trick) | A |
| Respawn at checkpoint | button in HUD | R | Y |
| Camera toggle | camera icon | C | right stick click |
| Pause | pause icon | Esc / P | Start |

- Touch buttons are large (≥ 64 px), semi-transparent, placed for thumbs; layout differs for portrait vs landscape.
- Assist options in settings: auto-throttle (phones), steering sensitivity, tilt steering on/off.

## Bike handling (grounded, weighty arcade)
Realistic suspension, traction and weight, still forgiving and fast; big air and flips only off big ramps.
All values live in `game/src/bike/bikeConfig.ts` (live sliders: F4 in debug builds).
- **Weight**: gravity ×1.6; the bike pitches and lands with its mass (pitch inertia used in the suspension bottom-out).
- **Suspension**: raycast per wheel, 30 cm travel, progressive spring (k + k3·x³), two-stage compression damping
  (low/high speed) plus rebound damping, bump stop in the last 5 cm, inelastic bottom-out. Hard landings compress
  ~17 cm (1 m drop) to full travel (10 m drop) and settle in ~0.4 s without bouncing.
- **Traction**: tyre friction circle (grip μ 1.15, peak slip 0.14; surfaces: concrete, wood kickers); turning is limited
  by grip, so the bike drifts wide when overcooked; the rear wheel can spin up and power-slide.
- **Balance**: the game holds the bike upright within 35° of roll; a bike that tips further while a wheel is on the road
  swings back onto both wheels and keeps riding.
- **Air control** scales with air time and launch speed: small hops give almost none, big ramps (≥ 26 m/s) give full
  flip control. No auto-level: the player must bring the bike round. Take-off keeps no leftover spin.
- **Landing judged** by what touches first. A wheel: always rides on, at any angle (past 40° the bike swings onto both
  wheels in about 0.3 s and loses up to 25% speed). The rider's head or chest: **Crash**. **Perfect** (small angle, both
  wheels) → speed bonus + coin bonus; everything else on wheels is **Good**.
- Lean is cosmetic, rate-limited, follows the real yaw rate. Scraping the frame on the ground throws sparks.
- Wheelie on the ground with GAS + BRAKE at speed (stunt points per second). Boost pads give a speed burst.
- **Rider on the bike**: hip-hinged riding posture; the body has inertia (it lags the bike's up/down acceleration,
  the legs absorb up to ~5.5 g and the seat foam stops the rest), sits down onto the seat after every jump, and the
  soft-tissue / ponytail springs react to those real motions.

## Stunts and scoring
- Front flip, back flip (each full rotation), spins (yaw 360s), barrel rolls if the controls allow.
- Superman, no-hands (rider stunt poses while airborne; a pose still held at landing earns nothing).
- Airtime, wheelie distance, near-miss (passing close to an obstacle), ring fly-through.
- Combo multiplier: tricks chained in one jump multiply; a perfect landing banks the combo; a crash loses it.
- On-screen trick text (e.g. "BACKFLIP + SUPERMAN ×2 · PERFECT").

## Crashes
- Ragdoll from the rider's bone data; bike tumbles separately; helmet can fly off on big impacts.
- Slow motion (~0.3× for ~1 s) on the impact, camera follows the body, crash sounds + voice.
- Auto respawn at last checkpoint after ~2 s, or tap to respawn instantly. Short invulnerability/ghost on respawn.
- Funny is good: tumbling down a half-pipe, bouncing off a rolling cylinder.

## Camera (genre-standard)
- Default: dynamic chase camera behind/above the bike, smooth follow, widens FOV with speed, frames jumps.
- Toggle cycles: chase near → chase far → close (right behind the rider's shoulders). The choice is saved, and is in Settings too.
- Crash camera follows the ragdoll; finish camera orbits the rider briefly.

## Levels: 10 for launch, generated from fixed seeds
- Each level = a **fixed seed + a level config** (length, difficulty, allowed piece types, obstacle density,
  theme, medal times). Same seed = same track every time for everyone (times are comparable).
- Generator builds the track from a **kit of modular pieces** in code, joined end to end, checked so every
  jump is clearable at the intended speed (validate by simulating the bike along the path).
- Length: ~60–120 s of riding. 2–4 checkpoints per level.
- Difficulty curve: L1 tutorial-ish (gentle ramps, wide track, rails everywhere) → L10 hardest
  (big gaps, narrow sections, moving obstacles, loops, wall rides).
- Hand-tuning allowed: a level config can override/insert specific pieces at positions.
- Later: daily seed track, more themes, level packs.

### Track piece kit (all code-generated)
- Straights (wide), curves (flat and banked), S-bends, **wide recovery stretches** (dashed centre line)
- **Rolling hills** (2 humps) and **dips**: crest curvature limited for the predicted speed, so the bike stays planted
- **Narrow elevated bridges**: thin slab, the road tapers over 22 m in and out (never an abrupt width change), red/white
  curbs and yellow/black hazard edges; from L4 parts of the edge lip are broken away (crumbling edge, open drop); from L6
  a bridge can bend
- **Split paths**: the deck parts into two lanes around an open void and joins again; one lane has a kicker + stunt
  ring (score), the other a boost pad (speed); a divider nose marks the fork
- **Sky ribbon roads** (from L1, in its hand-placed opening): a thin (4.1 m on L1 → 3.2 m on L10) dark asphalt road with
  thin, low red/white curbs (0.55 m, 14 cm: they barely catch a tyre) and open drops, winding over a crest – it climbs
  through one bend and comes back down through the opposite one; bends sharper and crests higher with difficulty
- **Sky drops** (from L3, at least one per level): a staircase of broken road falling through the sky – 2 steps (L3),
  3 (L4–7), 4 (L8+), each a steep downhill (grade 0.3–0.42) curving up into a +10° lip, ~2 s of air over the void, and
  a lower downhill landing face fitted to the flight (85–112 % riders); a lift climbs first if the track is too low
- **Honeycomb tube** (from L7): a half-pipe cross-section (ride up the walls) closed over the top by a see-through
  hex-mesh shell with yellow rings and beams; the sky shows through the floor around a yellow strip; a boost pad just
  inside the entry
- Ramps: kickers (always with a purpose: a ring above it, or a barrel row it clears), **mega ramp**, step-up, step-down
- Gaps (jump to the next platform), **broken-road gaps** (cracked edges both sides, from L4), **boost jumps** (long
  run-up, full-width pad just before the lip, landing fitted to the boosted speed)
- Half-pipe sections (U-shaped concrete with lip); quarter-pipes, wall rides, loops: later
- Landing ramps matched to launch ramps

### Course design: encounters (road & level design pass)
The rolled middle of a level is a series of designed **encounters** with a difficulty rhythm, joined by a couple of
rolled connector pieces (curves, drops, climbs, gaps):
1. APPROACH – wide road to build speed (straight, bend, banked turn, hills, a dip, or the honeycomb tube)
2. WARNING – one simple steering task (cone slalom, cones on the inside of a bend, a blocked lane); from L3 it may sit
   on a gentle bend
3. ESCALATION (from L2) – the road narrows: narrow passage, chicane, alternating barriers, barrel wall, crates, a
   narrow bridge or a sky ribbon
4. MAIN DANGER (not in L1's first encounter) – a moving trap or a split path; from L5 a trap can follow a slalom, from
   L7 two traps 36 m apart
5. PAYOFF – boost jump, a sky drop, or a kicker with a ring / over a barrel row (after a danger only these: they
   forgive a rider who braked – a sky drop gets its speed from its own drop)
6. RECOVERY – wide, calm road before anything else
Levels unlock road types, formations and traps one by one (`features` / `introduce` in levels.json); each new thing
is met first on its own, combinations come later:
| Level | New |
|---|---|
| 1 | sky ribbon (in the opening), cone slalom, blocked lane, hammer, ring kicker |
| 2 | rolling hills, narrow passage, chicane, spinner, pusher, jump-over, boost jump |
| 3 | sky drops, narrow bridges, cones in bends, alternating barriers, barrel wall |
| 4 | split paths, dips, crumbling bridge edges, broken-road gaps, crates |
| 5 | crusher walls; trap + slalom combos |
| 6 | bending bridges |
| 7 | honeycomb tube |
| 8–10 | everything; two-trap sections; narrower roads |

### Obstacles and elements (all code-generated)
- Moving traps, each with a recognisable silhouette, warning lamps, a hazard outline on the deck where it moves, a
  warning sign ~60 m before, a fixed period (same timing every run) and a proven safe line (clean-line check):
  swinging hammers, spinning bars, pusher walls (one edge), **crusher walls** (a pair closing the road; lamps green when
  safe, flashing red from just before they close), **spiked rollers** across half-pipes. Moving gates and falling
  blocks: not used.
- Static formations (never scattered): cone slalom, cones in a bend, blocked lane (open side alternates), narrow
  passage, chicane (rows ≥ 26 m apart), alternating barriers, barrel wall with a gap, crate stacks, barrel row under a kicker
- Light props (cones, barrels, crates) are knocked flying by the bike in code (not by contact physics): they can never
  launch the bike; each one costs a little speed (cone ≈ 1 %, crate ≈ 4 %, barrel ≈ 5 %)
- Static: cones, barrels, crates, concrete barriers (tyre stacks removed in M6)
- Danger dressing: red/white curbs on bends, bridges and splits; hazard bands on exposed edges, take-off edges and
  landing knuckles; chevron barrier boards only on the outside of hard bends (the only barriers: everywhere else the
  edge is open); yellow diamond warning signs; painted arrows into hard bends and at splits
- Start gate (countdown lights), checkpoint arches (light strips turn mint on pass), finish gate (checkered), boost pads,
  stunt rings, flags/banners, billboards with our fake brands (no coin pickups on the track: see decisions log, M4)

### Look and environment
- Concrete: grey tiles, cracks, dirt, skid marks (procedural shader / small generated textures); no railings: the
  deck edges curve up into a short concrete lip (danger, see decisions log).
- **For now: a plain sky-blue world.** The track floats in an even sky blue (background and fog the same colour), no
  clouds, city, water or support pillars (removed pre-M6 at the user's request; a new backdrop idea comes later). The
  removed cloud sea / city code is kept out of the build in `game/_archive/scene/`.
- Themes (start with 1, add later): **Sky City** (concrete over sea + city far below) – launch theme;
  later Desert Canyon, Candy Clouds, Night Drift (match the music tracks).

## Progression and economy
- Levels unlock in order (finish previous). Medals give stars (bronze 1, silver 2, gold 3).
- Coins from stunts, perfect landings, finishing, first clears and medals (no track pickups, M4). Numbers: decisions log (M5).
- Garage: bikes (start with bike_1; more later), helmets, suit colours (paint material recolour), trails, and
  celebrations (MOVES tab, see below).
- Save: progress, best times/scores, coins, owned/equipped items, settings.

## UI screens
Title / continue → level select (10 tiles with medals, best time) → garage → in-game HUD
(timer, speed, checkpoint, combo/trick text, coins, respawn, camera, pause) → pause menu → results
(time, medal, stunt score, coins, retry / next) → settings (music, SFX, controls/assists, quality).

Built in M5 (`game/src/ui/screens/`, flow in `game/src/app/flow.ts`). Every menu sits over the live 3D scene: the
bike is parked on the start deck and an orbit camera frames it beside the UI, never behind it.
- **Loading**: logo, a slanted tyre-tread progress line with real progress, short upper-case status.
- **Title**: logo top-left, RIDE (continues the first unfinished level, then the first without gold), garage /
  levels / settings icons, coins.
- **Level select**: swipe (or arrows / click) through 10 levels: number, name, chalk silhouette of the real track,
  medal stripes, best time and score; locked levels dimmed with a padlock and "FINISH LEVEL n TO UNLOCK".
- **HUD**: timer + checkpoint progress line (top centre), coins + stunt score (top right), speed, pause (top left),
  respawn + camera buttons, trick text, road-marking touch controls.
- **Results**: time count-up, NEW BEST tape, medal stripes, stunt score, coins (with the breakdown), NEXT / RETRY,
  DOUBLE (ad) only when the platform supports rewarded ads.
- **Garage**: tabs SUITS / HELMETS / BIKES, a row of spray swatches with a live preview on the rider, drag to turn
  the turntable, EQUIP / BUY n / WATCH AD (ad-only items are hidden without rewarded ads), prices on locked items.
- **Pause**: RESUME, RESTART, SETTINGS, EXIT (HUD and touch controls hidden while paused).
- **Settings**: music and SFX sliders (no overall mute), auto-throttle, tilt steering, steering sensitivity,
  quality LOW / MEDIUM / HIGH / AUTO.

## UI style (M5, approved style test)
"Street paint on concrete": the UI looks sprayed, taped and stencilled onto the deck, not like app panels.
- **No panels or boxes.** Text and paint sit straight on the 3D scene; readability comes from text shadows and soft
  edge gradients only (top of the HUD, behind dim menus). Nothing covers the bike.
- **Palette**: white, near-black navy `#0b1a2b`, concrete grey, and **one accent: skyline coral `#ff4b5c`** (warm sunset red against the blue sky and white cloud
  sea; source of truth `--accent` in `game/src/ui/style.css`, mirrored in `game/src/ui/theme.ts` for 3D).
  Medals are coral stripes (1–3), not metal colours.
- **Type**: display face **Saira Stencil One** (logo, headlines, primary actions, big numbers: time, speed, score,
  countdown) – a real stencil cut, so headlines need no paint grain; UI face **Saira Condensed** (labels, body), heavy
  weights, upper case, italic made with a −10° skew, wide tracking on small labels. Both bundled woff2. Big numbers are
  the heroes; speed streaks trail them. Currency = cash: an original banded bill-stack icon.
- **In-world props match the UI**: gate banners are navy with the stencil face and coral chevrons; checkpoint light
  strips and deck lines glow coral and turn mint when passed; stunt rings are unlit coral hoops that pulse
  gently.
- **Kit** (`game/src/ui/paint/`; masks are generated SVGs from `scripts/gen_ui_paint.mjs`, seeded):
  - primary action = a coral **spray stroke** (RIDE, NEXT, RESUME, BUY);
  - secondary actions = white **stencil** words with a painted underline, or **gaffer tape** strips;
  - labels and badges = **hazard tape** (NEW BEST, hints);
  - icons = white glyphs in rough **spray discs**;
  - tabs / choices = words with a **coral underline wipe** on the active one;
  - sliders = a coral spray line with a paint-blob knob;
  - level maps = **chalk** lines; locks = padlock stencils;
  - touch controls = **road markings** (block and arrow marks), GAS in coral.
- **Motion**: short (160–220 ms) rise / wipe / spray-in entries with a small per-element rotation jitter; numbers
  count up. Respects reduced motion. Paint is static SVG masks + CSS (no per-frame JS, no canvas).
- **Layout**: portrait phone first (actions at the bottom, info at the top, the bike in the middle); landscape and
  desktop move actions to the right column (title, results, level select on the left) and frame the bike on the
  other side. Safe-area insets respected. Esc / Backspace = back on menus, Esc = pause while riding.

## Characters
- rider_female_01 (done): navy leather suit, gloves, boots, helmet, ponytail; 9 riding poses; ragdoll + springs;
  13 idle / celebration clips (lazy-loaded, see "Celebrations").
- rider_male_01: later.

## Celebrations (pre-M6)
Animation clips from `rider_female_01_anims.glb` (list in ASSETS.md). They are garage items in `catalog.json`
(category `celebration`), so a new one is a catalog row plus a clip. There are two equip slots:
- **on the bike:** FIST PUMP (free), WAVE, POINT AHEAD, ARMS UP;
- **standing (finished race):** the dances: VICTORY DANCE (free), SILLY DANCE, STEP DANCE, HIP HOP.

Locked ones show their price in the garage, and tapping any of them previews it on the turntable.

Where they play:
- **In the race, after a jump / stunt landing:** the equipped on-bike celebration (upper body, one hand stays on the
  grip, ≈ 2 s at 1.2× speed). It plays when the landing is judged GOOD or PERFECT and:
  - a trick was landed (flip, spin, roll, stunt pose, ring in the air), or
  - the airtime was ≥ 1.6 s (big air), or
  - it was a PERFECT landing after ≥ 0.9 s of air.

  At most one every 7 s. Taking off again cuts it (0.2 s fade, both hands back on the bars), as does a crash.
  Standing on the pegs turns FIST PUMP into its pegs variant; ARMS UP (both hands off) plays only in a wheelie or
  nearly stopped, otherwise FIST PUMP. Each one emits `celebrate` { clip, reason, points } for the M6 voice lines
  (AUDIO.md V5: "yeah!", "whoooa!", "yes!"). Numbers: `RIDER.celebrate`.
- **Finish line:** nothing extra on the bike; results come up 1.2 s after the line as before.
- **Results (finished race):** she stands beside the bike (the bike's `stand_point`), facing the results camera, and
  dances the equipped dance, looping while the results are up.
- **Title, level select:** standing beside the parked bike (`stand_idle`, like the garage); the bike stands on its own.
- **Garage:** standing beside the bike, `stand_idle` and `stand_confident` alternating every 8 s; a thumbs up
  (`stand_thumbs_up`) after buying a suit, helmet or bike.

## Monetisation (through Playgama Bridge)
- **Interstitial ads are required** for Playgama moderation and revenue share: show between levels (after results,
  before the next level) and when returning to the menu, never during riding, not in the first minute of play,
  respecting platform frequency limits.
- **Rewarded ads** (optional at launch, add in Milestone 8): double coins on results, revive at the exact crash point.
- Game pauses and audio mutes while any ad is open.

## Later / out of scope for launch
Multiplayer, ghost races, free-ride sandbox map, level editor, daily seed, more bikes/riders/themes.

## Decisions log
(Add decisions made during development here, with date and reason.)
- 2026-12-06: Full 3D steering; medals by time + stunts for coins; portrait + landscape; 10 seeded levels;
  slow-mo then respawn on crash.
- 2026-12-07: Publishing goes through Playgama first (they distribute to YouTube Playables after review).
  Game uses Playgama Bridge only; interstitial ads required from launch; portrait-first; first-30-seconds focus.
- 2026-12-07 (M1): **Wheelie input = GAS + BRAKE held together** at speed (> 4 m/s, rear wheel down); BRAKE alone brakes,
  then reverses when stopped. Works with two thumbs on touch and needs no extra button. Target wheelie angle 32°.
- 2026-12-07 (M1): **Air pitch**: BRAKE = nose up (back flip), GAS = nose down (front flip), ◀ ▶ = yaw spin; roll
  auto-levels in the air so flips stay clean.
- 2026-12-07 (M1): **Handling numbers**: gravity ×1.35; engine top speed 130 km/h on the flat, drag-limited ~45 m/s
  downhill; lateral acceleration capped at 1.6 g on flat road (+ more on banked curves); lean is cosmetic and relative
  to gravity (physics body stays perpendicular to the surface).
- 2026-12-07 (M1): **Arcade landing absorption**: on touchdown the speed into the surface is capped at 2.5 m/s and the
  tangential speed is kept (prevents suspension bounce-outs; the M4 landing judge will grade the angle instead).
- 2026-12-07 (M1): **Respawn** at the last checkpoint reached on the ground, 7 m past its line, from standstill;
  triggers: R / respawn icon, falling 25 m below the track, or 0.5 s upside down (until the rider ragdoll in M2).
- 2026-12-07 (M1): **Touch layout**: ◀ ▶ bottom-left; GAS above BRAKE bottom-right in portrait, side by side in
  landscape; respawn / camera / pause icons top-right. Buttons scale with the short screen side (64–120 px).
- 2026-12-07 (M1): **Ramp geometry rule**: drop-in crests keep v²·curvature < g at the expected speed (else the bike
  takes off over the crest); `slopeProfile()` in `game/src/track/path.ts` builds drops with bounded curvature.
- 2026-12-07 (M1): Debug tools (F3 overlay, `window.__rr` test hooks, autopilot) are on in dev and with `?debug` in
  builds; remove the `?debug` path before the Playgama upload (M8).
- 2026-12-07 (M2): **Ragdoll engine = Rapier** (already used for the bike; no second physics engine). Benchmark
  (`game/bench/ragdoll.html`, same rd_* ragdoll, riders thrown at 25 m/s into stepped ground, physics ms per 60 Hz
  step, desktop at 1× / 4× CPU throttle). Rapier is the game's own Ragdoll class; cannon-es is the test page's cone-twist + hinge build:

  | Engine | 1 rider (1× / 4×) | 4 riders (1× / 4×) | Worst joint gap |
  |---|---|---|---|
  | Rapier 1×60 Hz | 0.36 / 1.1 ms | 0.81 / 5.4 ms | ~25–33 cm (single impact step) |
  | Rapier 2×120 Hz | 0.31 / 3.5 ms | 1.4 / 10.7 ms | ~6–12 cm |
  | cannon-es @120 Hz | 6.0 / 8.7 ms | 4.7 / 16.4 ms | ~11 cm |
  | cannon-es @60 Hz | 1.7 / 4.7 ms | 2.7 / 21.6 ms | ~24 cm |

  Rapier is 2–3× cheaper at equal quality and gives exact per-axis limits. The in-game ragdoll runs 2 × 120 Hz
  sub-steps only while a crash is active (the joints then stay within a few cm), with 4 solver iterations.
  Headless timings are noisy (±50 %), but the ranking held in every run.
- 2026-12-07 (M2): **Ragdoll joints**: Rapier spherical joints, frame1 = the child bone's rest rotation, so rd_limits
  x/y/z map directly onto AngX/AngY/AngZ, asymmetric ranges included (fixes the test page's symmetric cones). Zero ranges
  get ±0.03 rad. Self-collision is selective: arms vs torso and left leg vs right leg; joint pairs never collide.
  Rider ↔ crashed bike contacts start 0.35 s after the crash.
- 2026-12-07 (M2): **Crash rules** (any one): touchdown more than 50° off the surface; head or chest sphere touching the
  track (checked only when airborne or tilted past 60°); a collision that changes the bike's velocity by more than
  11 m/s in one step; 0.5 s upside down on the ground or stuck on its side. Stunt poses that must be released before
  landing come with M4.
- 2026-12-07 (M2): **Crash flow**: slow motion 0.3× for 1.0 s of real time, then ramp back over 0.35 s. The crash camera
  swings 40° to the side of the travel direction and follows the pelvis. Auto respawn 2.0 s of game time after the crash
  (~2.7 s real). Tap to respawn from 0.4 s (R, respawn icon or GAS). After a crash respawn, 1 s ghost period (no crash
  rules) with the rider and bike blinking. The helmet comes off as its own body when the head's velocity changes by
  more than 6 m/s in one step.
- 2026-12-07 (M2): **Rider poses from bike state** (M4 adds the stunt poses):
  - Air: stand, plus lean back / forward with the flip input.
  - Ground, in priority order: wheelie; 0.35 s lean-back after landing; lean left/right following the visual lean;
    lean back when braking above 5 m/s; stand on the pegs when climbing a ramp at speed; tuck forward above 86 km/h
    or when pulling away; otherwise sit.

  Weights ease at rate 7/s. Hands follow the fork grips and boots the pegs (IK captured per pose from the bike empties).
- 2026-12-07 (M2): **LOD**: rider, helmet and bike switch to LOD1 beyond 25 m from the camera. Rider LOD0 meshes that
  share a material are merged at load (gear: belt, boots, collar, gloves, zip; body: body, hair). That is 2 skinned draws
  instead of 7, and each draw is paid twice (main pass + shadow). On the phone profile it cut the rider's render cost
  from ~14 ms to ~1.5 ms per frame at 4× throttle. The GLB stays untouched.
- 2026-12-07 (M2): **Crash bike**: the controller's own body becomes a free rigid body (no vehicle forces, angular
  damping 0.4). Full-size wheel balls (friction 0.25, since they don't spin) are created on crash and removed on respawn.
  Rapier's CCD sweeps *disabled* colliders too: keeping them attached but disabled slowed the riding bike to ~20 % on
  banked curves. Idle ragdoll bodies are parked at y = −5000 for the same reason.
- 2026-12-07 (M2): A hidden practice crash runs during loading (~120–190 ms), so the first real crash doesn't pay for
  first-use allocations (a 56 ms step was measured without it).
- 2026-12-07 (physics pass): **Grounded, weighty arcade** replaces the M1 floaty tuning (user request). The M1 rules
  'landing speed capped at 2.5 m/s', 'roll auto-levels in the air' and 'gravity ×1.35' are superseded by the Bike handling
  section above (gravity ×1.6, real suspension, no auto-level, air control scaled by air time and launch speed).
- 2026-12-07 (physics pass): **New crash rules**: roll > 55° on the ground or the handlebars touching the ground =
  crash ('flipped'); touchdown impact > 19 m/s into the surface = crash even at a good angle. The hub collision balls of
  the riding bike were removed (they registered nose landings as impacts); only the frame capsule collides while riding.
- 2026-12-07 (physics pass): **Ground pitch damping** relative to the ground's own pitch rate (8/s on two wheels,
  ×0.4 on one, off in a wheelie): stops a second launch after big landings without killing wheelies or ramp transitions.
- 2026-12-07 (physics pass): The 0.35 s 'lean back after landing' pose was replaced by the procedural absorption layer
  (legs fold, spine flexes, head stays level) — see assets/TECH_NOTES.md.
- 2026-12-07 (physics pass): Before/after clips use our own scenario mapping (kicker launch, crest, mega flip, hard
  landing, cornering, steep climb, side crash) in docs/reports/physics_pass/, because no reference timestamps were given.
- 2026-12-07 (posture pass): **Hip-hinge riding posture** (user reference sheet, posture/build only): the pelvis carries
  ~55–60 % of the forward lean, spine ~25 %, chest ~15–20 %; torso ~22° from vertical in ride_sit (was ~40°), back long
  and smooth, head up, elbows out ~10 cm below the shoulders, knees on the shrouds; she sits ~5 cm further forward.
  Re-posed in Blender (ride_specs.py v4): ride_sit, ride_lean_forward, ride_lean_left/right, ride_wheelie,
  ride_air_nohands. Slightly fuller build (waist sides +~1 cm, hips/glutes/thighs +6–7 mm, upper arms +3 mm), ragdoll
  mass 67.2 → 69.1 kg. No waist corrective shape key was needed (no crease once the bend moved into the hips).
- 2026-12-07 (posture pass): **Seat contact**: the pelvis really sits on the seat (2.5 cm foam). After a jump she
  drops onto the seat (sit-down speed 0.8 m/s + 0.06 × landing impact, the legs brake anything faster at up to ~5.5 g);
  the body lags the bike's up/down acceleration (inertia 0.85). The short stop on the foam is what drives the glute and
  chest jiggle — no scripted jiggle. Measured lap seat hits 0.4–1.2 m/s; flat 3–10 m drop tests slam it (3–4 m/s, foam
  bottoms).
- 2026-12-09: **Visible soft-tissue motion** (user: the jiggle was not visible). Cause: thin Step 5 skin weights plus very
  stiff springs (8 Hz, ζ 0.9, 1.2 cm). Now: proper soft-bone weights, glutes 6 Hz / ζ 0.45 / 3.5 cm, chest 6.5 Hz / ζ 0.5 /
  3 cm, and the seat pushes directly on the glute tissue, so the main wobble happens when she hits the seat. Still only
  from real motion (seat hits, landings, bumps); quick to settle (~0.4–0.6 s), kept moderate for the 13+ audience and
  platform review. Tunable live with F4.
- 2026-12-09: **Rider build**: rider_female_01 is curvier and heavier (wide hips, full glutes that read in side view,
  thick thighs, fuller waist; ragdoll mass 75.5 kg), matched to `assets/reference/rider/female_curvy_ref.png`.
  The user is fine with the curvier build as long as she stays clothed (full riding suit, no skin-revealing variants).
- 2026-12-09: **Banked curves ride smoothly** (the front wheel hopped and the bike briefly took off at the bank's exit).
  Cause: the track deck was one quad wide, so where a bank twists in or out each quad was a saddle and its triangles sagged
  up to 7 cm between rows (a washboard). Banked pieces now split the deck into ~1 m columns (surface error ≤ 5 mm, +3–7 k
  tris, draw calls unchanged); the bike also follows the ground's own roll rate (like its pitch rate), so the balance no
  longer lags the twist. M3 track pieces with bank or twist must keep a lateral resolution of ~1 m.
- 2026-12-10 (M3): **Levels are generated, then checked by riding them.** A seed + config builds the track from the piece
  kit. Every jump's landing is fitted to the predicted lip speed: the knuckle is placed for an 85 % rider and the face
  runs past where a 112 % rider lands. The validator (`game/scripts/validate_levels.mjs`) then rides each level on the
  autopilot. **Medal times come from that clean run**: gold ×1.04, silver ×1.15, bronze ×1.35, rounded up to 0.5 s
  (`set_medals.mjs`).
- 2026-12-10 (M3): **Race flow**: a 3 s countdown (GO!), and the timer keeps running through crashes and respawns.
  Track meshes are merged per ~160 m chunk (one deck, rail and wall mesh each). An **interstitial plays only between
  levels**, never while riding and never in the first 60 s of play.
- 2026-12-11 (M4): **No coin pickups on the track** (user: they don't fit the theme). Coins come from stunts:
  1 coin per 100 banked points, +5 for a PERFECT landing. The wallet is in the save.
- 2026-12-11 (M4): **Obstacle sections** are flat, straight 60–70 m pieces placed by time (L1 3, L2 4, L3 5). No jump
  or second section comes straight after one. Moving obstacles (hammer, spinning bar, pusher wall; rolling drums in
  half-pipes) run on the level clock with a seeded phase, so a level is the same every run.
  Static patterns:
  - slalom: 6 cones;
  - chicane: barrier pairs, each marked by a cone;
  - barrel wall: a 3.5 m gap marked by 2 cones;
  - crate stacks.

  Light props (cones, barrels, crates, tyre stacks) get knocked away without a crash. Hitting a heavy obstacle (or
  any obstacle at a velocity change > 5 m/s) is a crash.
- 2026-12-11 (M4): **Clean-line rule**: every section must have a line a rider can actually steer. The check is a
  space-time search over lanes 0.5 m apart, with lateral speed ≤ 3.5 m/s and the bike and torso modelled as capsules.
  It must pass for 16 arrival phases, at full speed or slowing down to 55 %. Otherwise the generator moves or drops
  obstacles. The test autopilot rides these lines, and all levels finish with 0 crashes.
- 2026-12-11 (M4): **Level 1 is the tutorial**: elements come in a fixed order (kicker, gap, cones, barriers, boost,
  hammer, mega ramp). A one-line hint ("what it is / what to do") appears before the first of each element, with key
  names for the active input. Hints queue so each stays ≥ 2.4 s. They run on the race clock, so they hold while paused.
- 2026-12-11 (M4): **Boost pads** (+7 m/s, capped at 44 m/s) go on climbs, long straights and the mega approach. They
  are never within 200 m before an obstacle section or half-pipe, and only where the extra speed can't overshoot the
  next landing (≤ 105 % of the fitted lip speed). **Stunt rings** sit at the apex of the mega jump, and of gaps with
  > 1.2 s of air from level 2.
- 2026-12-11 (M4): **Mega ramp** reworked so flips fit ("flips only off big ramps"): 26° lip, 20 m transition, knuckle
  6 m below the lip, placed for a 92 % rider (the drop-in sets the lip speed, so it's hard to arrive slow). That gives
  ~2.3 s of air at ~28 m/s, a 9.5 m/s touchdown and an 18° face mismatch for a rider who does nothing.
  Air authority rose to match: pitch 10 rad/s² up to 5.0 rad/s, yaw 10 rad/s² up to 5.2 rad/s, full control after
  0.47 s. A front flip off the mega needs ~420° (360° + the jump's arc), a backflip ~300°.
- 2026-12-11 (M4): **Stunt controls**: GAS/BRAKE pitch (flips), ◀ ▶ yaw (spins) in the air. **Hold STUNT (Space)**
  for a rider pose, with a direction for the variant: ▲ superman, none = no-hander. The data-driven list is in
  `game/src/gameplay/Stunts.ts`. While posing, flip/spin input is off, but rotation already built up carries on.
  Input returns once the pose has blended under 50 %. Touching down with the pose above 30 % is a crash.
- 2026-12-11 (M4): **Trick counting**: rotation integrated about the bike's own axes. A flip counts at 360° − 75°
  (the jump's arc works against backflips), a spin at 360° − 50°. Other tricks: air over 1 s, wheelie ≥ 1 s,
  near-miss < 0.9 m from a heavy obstacle at > 12 m/s (close call < 0.4 m), ring fly-through.
  Points:
  - backflip 500, front flip 600, 360 300, barrel roll 500;
  - superman 250 + 400/s, no-hander 150 + 250/s;
  - ring 300, near-miss 150, close call 250;
  - air 100/s, wheelie 10/m.
- 2026-12-11 (M4): **Landing judge and combo**: graded on the touchdown angle to the surface, the speed into it and
  whether both wheels are down within 0.15 s. **PERFECT** = both wheels, ≤ 12°, ≤ 14 m/s: ×1.5 points, +5 coins and a
  +3 m/s boost. **GOOD** = landed. **CRASH** = the M2 crash rules, or still posing. Combo = Σ points × number of tricks
  in that airtime, banked on landing and lost on a crash. The grade also scales the rider's landing absorption. Trick
  text is slanted bold italic with no boxes, e.g. "RING + NO-HANDER + BACKFLIP ×3 · GOOD".
- 2026-12-11 (M4): **Save per level**: best time, medal, best stunt score, best coins; plus the coin wallet.
- 2026-12-11 (M5): **Economy**: stunts 1 coin / 100 points (+5 per PERFECT); finish 10 + 3 × difficulty every time;
  first clear +25 once; medals paid once per rank reached (bronze 15, silver 35, gold 60 in total). A first clear with
  gold pays ~100–130 coins, replays ~25–45. Prices (`game/src/gameplay/catalog.json`): suits 150–480, helmets
  180–560, bike liveries 320–620, a few items ad-only (only shown when rewarded ads are available). That gives a new
  item every 2–3 levels for a first play-through.
- 2026-12-11 (M5): **Catalog**: 9 suits, 6 helmets, 5 bike liveries, all recolours in shaders (suit = luminance-kept
  tint of the blue areas of the suit texture, helmet = shell retint + object-space stripe patterns, bike = paint
  colour). Defaults: navy suit, black helmet, blue bike (free).
- 2026-12-11 (M5): **Levels 4–10** use the existing piece kit (loops and wall-rides stay "later"): narrower roads
  (11–13 m → 7–9 m, more narrow straights), fewer railings (100 % → 50 %), longer gaps (8–11 m → 20–27 m), more
  moving obstacles per section (1 → 2, 35 % → 90 % of sections), 3 rollers per half-pipe from level 7, mega ramps up
  to 20 m. Lengths ~60 s (L1) to ~135 s (L10). All finish in the physics validator; medal times = clean autopilot
  run × 1.04 / 1.15 / 1.35. Where the full-throttle autopilot can't time a moving obstacle (L6, L8, L10) the clean
  time is estimated as finish time minus the time lost to each crash (`scripts/validate_levels.mjs`).
- 2026-12-11 (M5): **First launch** goes straight into level 1 (no menu) with control hints (HOLD GAS / STEER on touch,
  "W GAS · A D STEER · S BRAKE" on keyboard) that fade once each control is used, all gone after 20 s. Later launches
  open the title.
- 2026-12-11 (M5): **Touch layout**: one bottom row (steer arrows left, BRAKE + GAS right), STUNT above the arrows,
  pause top-left, respawn + camera on the right above the speed. Nothing in the middle third, so the bike stays clear.
- 2026-12-11 (M5): **Save v2** (platform storage key `save`): levels, wallet, owned / equipped, settings,
  onboarded, medals paid, stats. Every field is validated on load (corrupt → defaults, v1 → migrated, tampered values
  clamped / dropped). Written 1.5 s after the last change, at once on pause, level end and page hide. ~1.3 KB with
  everything filled.
- 2026-12-11 (M5): **Interstitials** (Platform `showInterstitial`): on NEXT after results and when going back to the
  menu from results or pause; never during a ride, not before 60 s of riding this session, at most one per 90 s (plus
  the platform's own limits).
- 2026-12-11 (M5): **Quality tiers**: LOW (pixel ratio 1, 512 shadow map), MEDIUM (≤ 1.5, 1024), HIGH (≤ 2, 2048).
  AUTO starts MEDIUM on touch devices and HIGH otherwise, and steps down one tier when a ride averages < 48 fps for 5 s.
- 2026-12-11 (M5): **City backdrop**: the Sky City "city far below" is generated in code: a land grid with a
  coastline (sea toward the sun), ~6,400 instanced box buildings with procedural windows (downtown 1.4 km inland,
  height-capped well below the track so it never competes with it), a few ships, and a painted skyline ring on the
  horizon. Fogged and hazy so it reads as depth, not detail. (Superseded below by the cloud sea and bimodal skyline.)
- 2026-12-11 (M5): **Display font**: Saira Stencil One for the logo, headlines and big numbers (stencil look fits the
  concrete / street-paint style; the generic heavy sans read as a placeholder). Runner-up: Russo One. The grain mask on
  "RIDER" was dropped: the paint texture read as mud.
- 2026-12-11 (M5): **No railings**. The deck edges curve up into a lip (1.3 m wide, 0.45 m high, part of the drivable
  collider) instead: it nudges the bike back, but riding over the edge is possible, which adds danger. All 10 levels
  re-validated without falls and re-medalled.
- 2026-12-11 (M5): **Cloud sea** (reference: photos / renders of skylines above a cloud sea): the city lies under an
  almost closed carpet of cumulus, a height field over a 54 m slab well below each track's lowest point. One plane
  follows the camera; its shader walks the view ray through the slab (8 / 6 / 4 steps on HIGH / MEDIUM / LOW) and lights
  the tops from the height field (sun, blue sky, self-shadow): white tops, soft blue-grey folds. A thin wisp layer above
  (not on LOW). Buildings and pillars sample the same field: buried parts are dropped (the carpet shows there), walls
  just above the tops get a little haze, the city below gets the clouds' shadows. Kept calm and soft on purpose.
- 2026-12-11 (M5): **Bimodal skyline**: buildings are either low blocks that stay well under the cloud base (seen only
  through gaps) or glass towers (blue curtain walls with mullions, setbacks, crowns, spires) that clear the clouds,
  clustered downtown and in a few groups. No mid-rises (half-buried boxes read as artefacts). ~3,200 instances in a
  4×4 grid of chunks, tallest first, so lower tiers draw fewer (LOW 55 %, MEDIUM 80 %).
- 2026-12-11 (M5): **Gates**: start gate 28 m ahead of the spawn (small near the horizon during the countdown, clear
  of the HUD); landing decks of mega jumps are checkpoints with a deck line only, no arch (the menus park the bike
  there).
- 2026-12-13 (pre-M6): **Celebrations**:
  - **Two slots, two defaults:** one on-bike and one standing slot (a single slot can't cover both places they play),
    with one free default each (FIST PUMP, THUMBS UP).
  - **Hand-keyed clips:** the clips missing from the Mixamo set are hand-keyed. There are no finger bones (the gloves
    are modelled in a fist), so THUMBS UP and POINT read through the arm and fist only.
  - **No blending between bike and standing:** going between on the bike and standing beside it is a cut, on a
    screen change. A crossfade would slide her through the bike. Within one mode, clips crossfade over 0.25 s.
  - **Results wait:** results wait for the finish celebration (≤ 4 s after the line, was 1.2 s). (Reverted in the follow-up below: no finish celebration, 1.2 s again.)
- 2026-12-13 (pre-M6 follow-up): **Celebrations rework** (user request):
  - **On-bike celebrations play in the race**, after jump / stunt landings (rules in "Celebrations"), not at the finish.
    They carry the rider voice lines in M6 (`celebrate` event).
  - **The finished race is celebrated with a dance** on the results; VICTORY DANCE is the free default. THUMBS UP and
    HANDS ON HIPS are no longer celebrations (the clips stay as garage idle / reaction); TWERK is removed. Saves that
    owned HANDS ON HIPS or TWERK get their coins back (150 / 550).
  - **Standing placement:** standing, the rider is placed in the world at the bike's `stand_point` (upright, yaw only,
    smoothed), not as a child of the bike, and is stood up again if a respawn (menu parking) puts her back on the bike
    (before, results → garage left her inside the bike).
  - **Clip playback:** Catmull-Rom between the 30 fps keys and a light load-time filter on the Mixamo dances, to remove
    the trembling (linear blending changed speed 30× a second; the retarget left frame-level noise).
- 2026-12-13 (pre-M6 follow-up): **Plain sky-blue world** (user request, placeholder until their new backdrop idea):
  cloud sea, city, water, sky shader and track support pillars removed; background and fog are one sky blue
  (#8ccaf2); a baked gradient environment map keeps the bike and suit reflections. The quality tiers no longer have a
  city share.
- 2026-12-13 (env images): **Sky above a cloud sea**, replacing the plain blue: the user's processed sky image as a dome
  (sun light placed and coloured from the sun drawn in it), a two-layer tiled cloud sea 160 m under each level's
  lowest point, fog into the image's horizon colour. **No cloud puffs near the road** (user: the background is fine
  without them). **High-key lighting** like the reference: exposure 1.0, bright sky fill and a white bounce from the cloud
  sea, so the road, bike and rider are bright and shadows are soft. Menu shades lightened; the pause / settings dim is
  light (85 % exposure).
- 2026-12-13: **No logo on the title screen** (user request): the title shot is the rider, bike and sky; the loading
  screen keeps the logo.
- 2026-12-13 (M6 audio): **A clean, quiet mix** (user feedback):
  - **Music off.** The MU1–MU4 player stays in code behind `MUSIC_ON`.
  - **No synthetic voice placeholders.** A voice line without a file is silent; the debug overlay lists it.
  - **The gear-shift tick is barely audible.**
  - **Obstacles:** one material sound per contact. There are no slide, roll or pass whooshes, and no wind or scrape
    noise until their files exist.
  - **Character reactions come from the provided files** (`assets/sounds/character`):
    - screams only when she falls off the track;
    - every crash is an "oof";
    - hup / hah on a ramp take-off and grunt / hah on landing impacts (each about half the time, spaced out);
    - woho / woooo with the on-bike celebrations (60 %, at least 5 s apart);
    - woohoo at the finish.
  - **Provided sounds** live in `assets/sounds/` and are mapped to codes in `game/src/audio/codes.ts`. Numbered files
    are variations of the same sound. Details: AUDIO.md.
  - **Engine** (genre-standard choices):
    - a locked rear wheel pulls the clutch (rpm falls to idle, the gear holds);
    - a respawn or placement at speed jumps straight to the matching gear;
    - the engine is off while the rider stands beside the bike, and at 70 % in the title.
- 2026-12-13: **Tyre-stack obstacles removed** (user request): the kind, its geometry, physics and sound are gone, and
  the level option for tyre walls on tight curves (`props`) is gone too. The generator still draws the random number it
  used for them, so every seeded level layout (and its medal times) is unchanged; the validator gives the same times as
  in M5.
- 2026-12-13: **The currency is cash, not coins** (user request). The icon is an original banded stack of plain green
  bills with a paper band: no real banknote design, no portraits, nothing from other games. Amounts show as "+$61"
  (results) and "+$9 CASH" (stunt popup). Save data and code keep the internal name `coins`.
- 2026-12-14: **Accent colour is skyline coral `#ff4b5c`, not hazard orange** (user request: a colour that suits the
  sky/cloud-sea/skyscraper setting). Coral is a warm counterpart to the blue sky, reads with white text on the spray
  stroke, and stays clearly different from the mint "passed" state. It covers the UI, gates, checkpoint lights, rings,
  cones and obstacle lamps. Cosmetic paint items keep their own colours (e.g. the HAZARD bike). M8's "one accent colour
  (orange)" rule now means this coral.
- 2026-12-14: **Leaderboard score = total of the best stunt score of every level** (the default; medals are already
  shown per level and a growing total rewards replaying for style). Sent after each finish; Bridge skips it where the
  platform has no leaderboard.
- 2026-12-14: **Bridge's interstitial timers are the main frequency limit** (60 s initial delay, 180 s gap in
  playgama-bridge-config.json). Playgama's docs say not to add own timers; the game's own checks (no ads in the first
  level of a first session, none within 90 s of a rewarded ad, never while riding) are placement rules, not timers, and
  are revisited in M8 phase 3.
- 2026-12-14: **Road & level design pass.** The middle of every level is built from designed encounters
  (approach → warning → escalation → danger → payoff → recovery, sequences.ts) instead of single random pieces; obstacle
  formations are reusable patterns placed in the road's local frame (formations.ts); new road pieces: hills, dips,
  narrow bridges with 22 m tapers, split paths with an open void, recovery stretches, boost jumps, broken-road gaps.
  Levels unlock them one by one (levels.json `features` / `introduce`). Kickers are never placed at random any more
  (only with a ring or a barrel row to clear). Medal times re-set from validator runs.
- 2026-12-14: **Selective barriers only.** The only safety barriers are chevron boards on the outside of hard bends
  (turn ≥ 46° at radius < 85 m, or banked ≥ 40°), with a collider. Bridges, splits and straights keep open edges:
  the danger is the drop, made readable by curbs and hazard bands.
- 2026-12-14: **Payoff after danger forgives braking.** A plain gap fitted for 85–112 % of the predicted lip speed
  can't follow a trap (a rider who slowed to 55 % for it would fall short). After a danger the payoff is a boost jump
  (60 m run-up, pad at 82 %: a slow rider arrives at ≥ 85 %) or a kicker.
- 2026-12-14: **Crusher timing**: open 55 % of the period, closing 10 %, closed 8 %, opening 15 %; lamps red from
  20 % of the period before closing until open. Period 3.9–4.6 s. Two walls meet at a 0.36 m slit (blocked).
- 2026-12-14: **Split void in the clean-line check**: the open middle is modelled as thin bars at bike-body height
  every 1.5 m (kind `void`, no object at runtime): the check and the test driver keep the wheels over a lane.
- 2026-12-14: **No jump right after a checkpoint.** A respawn starts from a standstill 7 m past the checkpoint, so the
  generator puts a 40 m run-up before any jump that would follow one (L8 had a step-up there that could not be cleared
  from a standstill: an endless respawn loop). `scripts/respawn_check.mjs` respawns at every checkpoint of every level.
- 2026-12-14: **Props are knocked in code.** Contact physics let a 3 kg cone wedge under the bike body and throw it off
  the road; props now ignore the bike body and get a scripted knock (forward, up, away from the bike's line, tumbling)
  when its body capsule reaches them, plus a small speed loss. Deterministic.
- 2026-12-14: **Crusher squeeze = crash.** Touching a crusher wall while it is closing or shut is an obstacle crash
  (two kinematic plates squeezing the bike flung it off the track).
- 2026-12-14: **Sky ribbon and honeycomb tube** (user references): ribbon = in L1's opening and an escalation
  alternative from L2, tube = approach alternative from L7. The tube's walls are the half-pipe collider (100° round each side); the shell over the
  top is drawn only. Rotating bars are red/white (reference sheet), crusher walls yellow/black.
- 2026-12-14: **Sky drops and a deeper track floor** (user request: very high roads going steeply down in separate
  pieces). The generator's floor moved from −100 m to −200 m (the cloud sea is placed below the lowest track point, so
  only the generator used it); a sky drop needs ~38 m a step.
- 2026-12-14: **No jump straight after a half-pipe** (its rollers make you brake, like an obstacle section): a respawn
  before L5's half-pipe left the rider too slow for the step-up right after it.
- 2026-12-14: **Faster bike: 150 km/h top speed** (user request). `vmax` 36 → 52 m/s and drag 0.0035 → 0.001 give a
  flat-road top speed of ≈ 41.7 m/s (150 km/h) and much stronger mid-range acceleration; the engine sound's 4th–6th
  gears were lengthened to match. The generator fits every jump with the same ride model, so jumps adapt by
  themselves. **Medal times were set with the old speed and need re-setting (validate_levels + set_medals).**
- 2026-12-14: **Wheels-down landings never crash** (user request: it's a dirt bike). The "landed harder than
  landingCrashSpeed" rule is gone; a landing only crashes when the bike is more than `landingMaxAngle` off the surface
  (not on its wheels). For 0.25 s after a good touchdown the collision-impulse rule is off too, so a big drop's chassis
  bottom-out doesn't count as an impact. Head, bars, obstacles and roll rules are unchanged.
- 2026-12-14: **Roads 25 % narrower** (user: the course felt too safe). `ROAD_SCALE = 0.75` in `track/generator.ts`
  scales every generated piece (width, split void, kicker) before obstacles are placed, so formations, decor and
  colliders all use the final widths; 2.6 m floor (`ROAD_MIN_W`) so the narrowest sky ribbons stay rideable.
  **Not yet validated in play: run validate_levels / respawn_check / obstacle_test.**
- 2026-12-14: **Title pose**: she stands beside the parked bike like in the garage (was sitting on it).
- 2026-12-15: **Background music on** (user supplied `assets/sounds/bgMenu.mp3` and `bgGame.mp3`). Menus / garage /
  results play bgMenu, every race plays bgGame (no per-level themes yet: MU2 → MU1, MU4 → MU3). Kept quiet, the race
  music most of all (−31 dB RMS race, −26 dB menus). Seamless loops cut on the bar grid (docs/AUDIO.md, Music). The race
  music runs on through crashes, respawns and restarts; it only changes when leaving the race.
- 2026-12-15: **Title screen re-laid out** (user reference sheet: clearer hierarchy, brighter; but no boxes or glass
  panels, they clash with the spray-paint style). Top bar: settings spray disc + DAILY REWARD on a navy brush stroke
  (left), cash on a navy brush stroke (right); FREE CASH / FEATURED as the same strokes under it. Bottom: GARAGE /
  LEVELS / SHOP spray discs, the level name with a coral painted underline, power-ups, RIDE. Settings moved from the
  bottom row to the top bar. Daily ready = coral disc + coral READY, steady; the gift gives a short wiggle every 5 s
  (the old fade/scale pulse read as blinking). Title power-up icons each get their own colour; coral stays the only UI accent.
- 2026-12-15: **Top speed 170 km/h** (was 150): `vmax` 62 in bikeConfig, gears respaced. **Engine sound** sharper and
  ~5 dB louder (see AUDIO.md).
- 2026-12-15: **Checkpoints with a purpose.** Each level is generated twice: a probe pass finds where the designed
  encounters start, then the checkpoints are spread evenly by riding time and each is moved to just before the nearest
  encounter (the hard part), never closer than 60 % of the even spacing to the previous one. A checkpoint planned
  before an encounter that opens with the honeycomb pipe goes just after the pipe (a crash after it must not mean
  riding the pipe again). A checkpoint left over when the main part runs out is placed before the finale.
- 2026-12-15: **Honeycomb pipe.** A closed round pipe (2.6 m floor, 3.9 m wall radius, the walls close over the
  top) of very small see-through hex cells (~0.2 m), yellow rings every 12 m, about 800 m long: ~17 s at top speed, with
  three gentle alternating bends and no bank. One shell per run of pipe segments; collider rows every 1 m.
- 2026-12-15: **Interstitials at every natural break** (NEXT, RETRY / RESTART, RIDE from the title or level list,
  back to the menu; never while riding, none within 90 s of a rewarded ad). The first-level-of-a-first-session block
  was removed: Playgama's QA tester is always on a first session and never saw an ad. Frequency is Bridge's: first
  after 60 s, then at most one per 90 s (was 180 s); Bridge answers 'failed' to the rest at no cost.
- 2026-12-16: **Mega drop shaped for the speed.** At 170 km/h the bike reached the mega deck at ~145 km/h and launched
  off the drop's crest (1.3 s in the air over the slope, nose-first landing near the bottom: the near-flip and rider
  glitch on level 1). The drop is now built from the predicted deck speed: crest v²·k ≤ 0.6 g (stays planted), bottom
  ≤ 2.5 g, slope eased from 0.5 when needed (drops are now ~110–120 m). The deck checkpoint respawns rolling at 95 % of
  that speed (`spawnSpeed`): from a standstill the jump fell short and crashed on every retry.
- 2026-12-18: **First ride starts on the gas.** The very first ride of a launch has no countdown: the bike waits at
  the start and the clock starts on the first gas. Retries and later levels keep a countdown, shortened to 1.5 s.
- 2026-12-18: **No ad timing of our own.** Bridge's rules (step 7 of Playgama's required steps) forbid adding our own
  cooldowns on top of its interstitial frequency, so the "none within 90 s of a rewarded ad" rule was removed;
  interstitials are asked for at every natural break and Bridge decides.
- 2026-12-18: **Fast start.** Requested: first download ≤ 1.5 MiB brotli, riding within 1.5 s on desktop and 5 s on
  Fast 4G. Physics stays Rapier (separate .wasm), models load as small first-load versions and swap to full quality
  during the first seconds, the sky starts small, the environment light is baked, fonts are subset, the track deck
  past the first 600 m is built while riding (TECH_PLAN "Load pipeline"). The HTML shell can't paint before Bridge:
  Playgama requires Bridge first and nothing of the game before it is initialised, so before that only the sky
  gradient background shows; the tyre-track line appears once Bridge is ready (Bridge also draws its own splash).
- 2026-12-20: **Faster start, load timings.** Cash, obstacles, sparks and the trail appear a moment after the game is
  ready (on level 1 the nearest is 100 m away) and the loader fades out in 0.12 s instead of 0.3 s. The game reports its
  load times to Playgama's analytics (no personal data: step times, KB, CPU cores, memory class, network class, touch).
- 2026-12-20: **Wheelies cost no speed** (user request). The suspension pushed along the tilted bike's up axis, so part of
  it pushed backwards (about 8 m/s² at 32°). That part is cancelled in a wheelie: GAS + BRAKE accelerates like GAS alone.
- 2026-12-20: **Rolling respawns before jumps** (user report: a failed big jump could not be cleared without riding back
  for a longer run-up). Since the 170 km/h bike, the 40 m run-up after a checkpoint gave ~30 m/s at lips planned for 46.
  Every checkpoint with a jump before the next one now respawns rolling at the lowest speed that reaches each lip at
  ≥ 96 % of its planned speed (`track/spawnSpeed.ts`); other checkpoints still start from a standstill.
- 2026-12-20: **Sky ribbon bends eased.** Crest and bend together asked for more grip than the tyres have at top speed (L4,
  L8): the turn is capped so the bends use at most 42 % of the flat-road grip at the predicted speed.
- 2026-12-20: **Test rider** (autopilot, debug only) steers by its direction of travel, takes the simplest clean line and
  brakes without locking up. It finishes all 10 levels (3 of 10 before). Medal times are unchanged.
- 2026-12-23 (Package A, approved): **GAS held since before take-off does not flip.** Release it and press again to flip;
  BRAKE works the same way. Off small ramps a bike nobody is steering in the air is gently pitched toward its flight path
  (only the error beyond 0.42 rad is corrected, so it lands GOOD, not a free PERFECT); any pitch or spin input ends the
  help for that flight. Mega ramps and sky drops stay fully manual, except level 1's mega ramp. Hint at that ramp:
  "RELEASE, THEN PRESS GAS TO FLIP". Numbers: `BIKE.air.assist*`.
- 2026-12-23 (Package A): **Levels 1–4 are gentler** (`gentle` in levels.json): wider roads, 4–7 checkpoints with one before
  or right after each hard opening piece, bridges 1.2 m wider, a straight before the main danger and after a cone bend
  that leads to a bridge, longer run-outs after sky drops, chevron barriers on every bend. Levels 5–10 keep their layout.
  A checkpoint must follow an opening jump closely: without one, a missed bend sends the rider back through it.
- 2026-12-23 (Package A): **Retries.** Holding R or the respawn button for 0.5 s restarts the level, without an ad. A retry
  has no countdown: the clock starts on the first GAS. RETRY and RESTART in the menus keep their ad rule. The revive
  prompt closes on R or on a new GAS press at least 0.4 s after it appears, never on GAS already held.
- 2026-12-23 (Package A): **Results show the nearest goal** ("0.8 S FROM GOLD"), what the cash buys next, and at checkpoints
  the gap to the best run. Only true numbers.
- 2026-12-23 (Package A): **Medal bonus once per medal and level** (user decision): a better medal pays the difference. Medals
  already won count as paid and are kept when times change.
- 2026-12-23 (Package A): **Medal times** set again on all 10 levels by the one rule (clean run ×1.04 / ×1.15 / ×1.35, rounded
  up to 0.5 s).
- 2026-12-23: **Rendering.** Auto quality uses a 1024 shadow map at most (2048 only when the player picks High), the sky dome is
  drawn after the track, the road no longer casts a shadow, and the three cloud layers are one draw call.
- 2026-12-23 (after Package A): **Analytics off by default** (user decision). Only the load-time events are sent, and only on
  Playgama's own platform, through Bridge. `sendAnalyticsEvents: false` in playgama-bridge-config.json also turns off
  Bridge's own events everywhere else; on Playgama's platform Bridge still sends its own session events (no switch for that).
  Checked by `scripts/network_log.mjs`.
- 2026-12-23 (after Package A): **Best times on levels 1–4 reset once** (user decision: their tracks changed). Medals, cash, stunt
  scores and unlocks stay. Each saved record carries its track version (`TRACK_VERSION` in save.ts): raise a level's number
  whenever its track changes and its old times go by themselves.
- 2026-12-23 (after Package A): **Mega ramps stay manual on levels 2–4 for now** (user decision). If 2 or more play-testers tip over
  on the last ramp of level 2 or 3, self-levelling is extended to levels 2 and 3 only.
- 2026-12-23 (after Package A): **Work spread out at the start of a ride.** The shaders that load late compile one at a time, then the
  big sky (uploaded in strips), then the full models; the deck ahead is built in small steps once the shaders are done. Shader
  programs are kept when a level is closed. The honeycomb pipe's shaders are compiled in a menu.
- 2026-12-25 (short levels, Phase 1): **10 long levels become 20 short ones** (user decision; plan and rules in
  docs/reviews/SHORT_LEVELS_PHASE1.md). Pieces are built and tested on a dev-only track first (`?level=pieces`).
- 2026-12-25 (short levels, Phase 1): **Loops hold the bike near their centre line** and carry part of its weight; bends have
  edge blocks twice as high and are sized for 36 m/s. A ball crashes the bike only when the bike rides hard into it; fans never do.
- 2026-12-25 (short levels, Phase 2): **Levels 1–5 are the new short ones**, laid out by hand in `src/levels/short/` (road pieces and
  obstacles by name; no generator). Until Phase 3 the game has only these five; the old ten live in git (`work/package-a`).
- 2026-12-25 (short levels, Phase 2): **Cash halved per level** (user approved): finish $25, medals $10 / $20 / $40, 15 bills per level,
  placed by hand on the good line. Cash per minute stays about the same.
- 2026-12-25 (short levels, Phase 2): **Saves of the long levels lose their level records** (times, medals, stunt scores, unlocked levels):
  every level is new. Cash, items, power-ups, settings, daily reward and totals stay. Save version 5.
- 2026-12-25 (user request): **The gate shuts completely.** Five green lamps count down, the last one turns yellow, then the doors meet
  in the middle.
- 2026-12-25 (user request): **Some obstacles are irregular** (`wild`): four beats of different length and some feints, then the same
  four again. Only the quiet wait changes; warning and movement always take the same time, and every run of a level gets the same
  pattern. The first meeting with an obstacle is always regular.
- 2026-12-25 (user request): **Road materials** differ in look, sound and a little in grip: wooden boards, metal plates (grip 0.9),
  glass over the clouds (0.9), and the turbo road, whose pads climb a musical scale. **Trampolines** are new: they throw the bike
  up, never crash it. No material makes one player faster than another: everyone rides the same road.
- 2026-12-25 (short levels, Phase 2): **Flights over gaps line up with the road** when the rider leaves the steering alone (at most
  0.25 rad, gently). A take-off a few degrees off line used to end 10 m beside the landing. Landings are 4 m wider than the road.
- 2026-12-25 (short levels, Phase 2): **A loop gives no speed** beyond what the bike came in with, and its two lanes pass each other
  with a clear gap. **Scenery:** towers under the road and balloons in the level's colours, one draw call.
- 2026-12-25 (short levels, Phase 3): **All 20 short levels are in.** Levels 6–20 follow the user's level plan, one colour pair each.
  Gold is 4–5 % above a clean run (silver × 1.15, bronze × 1.35).
- 2026-12-25 (short levels, Phase 3): **The road helps a little** (`track/roadGuide.ts`, on the ground only, never in loops): a bike that
  drifts onto the coloured edge blocks is eased back in, and at a split road the bike is eased into the lane it is heading for.
  Riding off at an angle still ends in a fall. It never adds speed. To turn it off, remove the one call in `main.ts`.
- 2026-12-25 (short levels, Phase 3): **Higher edge blocks**: 1.5 times the base height on straights, 2.4 times in bends and at
  split roads. Levels 1–5 too.
- 2026-12-25 (short levels, Phase 3): **New road materials:** dirt (grip 0.82), ice (0.72) and the rainbow road (1.0, level 20 only).
- 2026-12-25 (short levels, Phase 3): **Obstacles rebuilt after the user's design sheet**, all from code (`obstacles/machineKit.ts`).
- 2026-12-25 (short levels, Phase 3): **Hammers swing more slowly** (5.4–5.8 s) and hang longer at each end: the test rider was hit at
  some timings. Rings are solid orange, green once passed (they had washed out to pink and white).
- 2026-12-25 (user request): **Third camera, close**: right behind the rider's shoulders, looking over the helmet. The camera button
  and C go near → far → close. The choice is saved and is also in Settings (CLOSE / NEAR / FAR). Near stays the default.
- 2026-12-25 (user request): **A landing on a wheel never crashes, at any angle**; only landing on the rider does
  (`game/src/bike/righting.ts`). This replaces the 50° landing rule (M2), the 55° roll and handlebar rules (physics pass) and
  "still posing at touchdown = crash" (M4): a pose held into the ground now earns nothing. Obstacle hits, walls and falls
  crash as before. No levelling in the air; the bike only swings level once a wheel is on the road.
