# Ramp Rider – game

Vite + TypeScript + three.js r187 + Rapier (rapier3d-compat). Everything is bundled; the build makes no external calls.

## Run
```
cd game
npm install
npm run dev            # http://localhost:5173/  (add -- --host to test on a phone on the same Wi-Fi)
npm run build          # static build in game/dist (index.html at the root, relative paths)
npm run preview        # serve the build at http://localhost:4173/
```
Debug: F3 overlay in dev; in a build add `?debug` (also enables `window.__rr` test hooks). `?autopilot` drives the
bike along the track. `?touch` forces the on-screen buttons on desktop. `?level=N` starts level N on a fresh save
(otherwise a fresh save rides level 1 and later launches open the title). `?ads` makes the web platform report
rewarded ads as available (DOUBLE on results, ad-only garage items). To start over, clear the `rr_save` localStorage key.

## Controls
| Action | Keyboard | Touch |
|---|---|---|
| Gas / brake (reverse when stopped) | W / S, ↑ / ↓ | GAS / BRAKE |
| Steer | A / D, ← / → | ◀ ▶ |
| Wheelie | hold gas + brake at speed | hold GAS + BRAKE |
| Air: back flip / front flip / spin | S / W / A D | BRAKE / GAS / ◀ ▶ |
| Air: stunt pose (hold, let go before landing) – superman / no-hander | Space + W / Space | STUNT + GAS / STUNT |
| Respawn · camera near/far · pause | R · C · Esc or P | respawn / camera icons, pause top-left |
| Menus: back · confirm · browse levels | Esc or Backspace · Enter · ← → | back icon · buttons · swipe |
| After a crash: respawn now (after 0.4 s) | R or gas | respawn icon or GAS |
| Debug overlay · debug crash (bail out) | F3 · X (debug builds / `?debug`) | – |

## Test scripts (need the dev or preview server running; use the installed Edge via playwright-core)
- `node scripts/drive.mjs http://localhost:5173/ 60` – autopilot lap with telemetry and an event log
- `node scripts/checks.mjs <outPrefix> [baseUrl]` – standstill mega jump, wheelie, brake/reverse, steering radius
- `node scripts/input_test.mjs http://localhost:4173/` – real keyboard and multi-touch events, pause, resize/rotation
- `node scripts/report.mjs http://localhost:4173/ ../docs/reports/m2` – fps / CPU ms / draw calls / tris /
  time-to-drivable on desktop and two phone profiles (4× CPU throttle), fps during a ragdoll crash, screenshots
- `node scripts/crash.mjs http://localhost:5173/ <outDir>` – crash scenarios (bail-out, nose-dive into the mega
  landing, head-on wall), joint integrity, helmet, slow-mo, auto/tap respawn, ghost period, screenshots
- `node scripts/ragdoll_stress.mjs http://localhost:5173/ [cpuThrottle]` – slams the ragdoll into the ground and
  reports joint separation and physics ms/step for several solver settings
- `node scripts/frametimes.mjs [show|hide] [port|land]` – frame times along a lap at 4× throttle (`hide` = rider
  hidden, for A/B); `URL=http://localhost:5173/` to use the dev server

- `node scripts/physics_pass.mjs <afterUrl> <beforeUrl> <outDir> [A|B|AB]` – A: 1/3/10 m drop tests (telemetry at
  30/60/120 fps, side clips normal + 4× slow-mo, graphs incl. seat contact, strips); B: before/after scenario clips
  (kicker, crest, mega flip, hard landing, cornering, steep climb, side crash)
- `node scripts/posture_shots.mjs <outDir> <label=url> [<label=url>] [--ref <png>]` – rider posture screenshots
  (ride_sit, ride_lean_forward, a real corner; chase / back / side / 3/4 views) and side-by-side sheets
- `node scripts/jiggle_shots.mjs <url> <outDir> [dropM]` – soft-tissue visibility check: frames around the seat hit
  (springs off vs on, side and 3/4 rear) and a 4× slow-motion clip
- `node scripts/race_flow.mjs [baseUrl] [outDir]` – countdown, checkpoints, finish, results, save, retry, next level
- `node scripts/level_perf.mjs [baseUrl] [levels=1,2,3] [seconds=60]` – fps / CPU ms / draw calls per level on desktop
  and the 4× throttled phone profiles (portrait and landscape)
- `node scripts/validate_levels.mjs [baseUrl] [levels]` – rides each level on the clean-line autopilot: finish time,
  crashes, falls, every jump (air, impact, angle), every obstacle section's clean-line check, stunt score
  (→ docs/reports/m4/validation.json; pass an output path, M5 used docs/reports/m5/validation.json); then
  `node scripts/set_medals.mjs <validation.json>` writes the medal times into levels.json (clean-line estimate for runs
  where the autopilot hit a moving obstacle)
- `node scripts/stunt_test.mjs [baseUrl] [scenarios]` – scripted tricks off the L1 mega ramp: back/front flip, 360,
  superman, no-hander, a combo, pose and nose crashes, wheelie; checks trick text, landing grade and crash reason
- `node scripts/obstacle_test.mjs [baseUrl]` – barrier and hammer hits crash, cones/barrels/crates get knocked away,
  the planned clean lines pass the hammer, pusher and spinner (with near-miss events)
- `node scripts/tutorial_shots.mjs [baseUrl]` – rides level 1 in portrait (touch) and landscape (keyboard) and
  screenshots every tutorial hint as it appears
- `node scripts/montage.mjs <out.png> <cols> <a.png> ...` – labelled contact sheet of screenshots (report frame sequences)
- `node scripts/m5_flow.mjs [baseUrl] [outDir]` – M5: recorded first launch (load → L1 → results → level select →
  garage → reload), time to first ride, control hints, save robustness (fresh / corrupt / v1 / tampered / size /
  debounce / pause flush), interstitial gating (→ docs/reports/m5/flow_test.json, recording/)
- `node scripts/menu_perf.mjs [baseUrl] [secondsPerScreen]` – fps / CPU ms / draw calls on every menu screen, desktop and
  4× throttled phone
- `node scripts/level_maps.mjs [baseUrl] [levels]` – top-down overview + unrolled strip map of each level with every
  obstacle, boost pad, ring, jump and checkpoint (→ docs/reports/m4/maps/)

## Debug tuning panel
In dev builds or with `?debug`: **F4** opens live sliders for bikeConfig.BIKE and riderConfig.RIDER (springs, absorb,
seat contact), drop-test buttons (1 / 3 / 10 m) and "Copy values". It is a separate lazy chunk, never loaded in a
normal session. `window.__rr` also offers `setPose(weights)` and `setCamOverride(fn)` for screenshots.

## Dev-only pages
- `/bench/ragdoll.html` (dev server) – the rider ragdoll in Rapier (the game's own code) vs cannon-es (port of the test
  page), same rd_* data; `node scripts/bench.mjs` runs it at 1× and 4× CPU throttle. Not part of the build;
  cannon-es is a devDependency only.

## UI
Screens live in `src/ui/screens/` (one class per screen over a shared paint kit in `src/ui/paint/`), the screen flow,
ads and saving in `src/app/flow.ts`. Paint textures are SVG masks generated by `node scripts/gen_ui_paint.mjs`
(seeded, so re-running keeps them identical). Style rules: docs/GAME_DESIGN.md "UI style".
