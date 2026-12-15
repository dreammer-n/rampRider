# M5 report: game flow, UI and saving

Date: 2026-12-11. Build: `game/` (`npm run build`, served from `game/dist`).

## What was built
- **Game flow**: on first launch the game goes straight into Level 1 with fading control hints. Later launches open the
  title screen. The menus are title, level select (10 levels), garage (suits, helmets and bikes bought with coins),
  settings, pause and results. Esc / Backspace go back.
- **Saving**: save v2 through the platform storage. Every field is checked on load: corrupt data falls back to
  defaults, v1 saves are migrated, and tampered values are clamped or dropped. Saves are debounced, and written at once
  on pause, level end and page hide.
- **Ads**: interstitials through the Bridge on NEXT and on exit to the menu. None during a ride, none in the first 60 s
  of riding, and at most one per 90 s.
- **Quality tiers**: LOW, MEDIUM, HIGH or AUTO. AUTO steps down one tier on a slow ride. The tiers also scale how much
  of the city is drawn and how many steps the cloud shader takes.
- **UI style**: street paint on concrete (spray strokes, stencils, tape) on every screen. The display face is Saira
  Stencil One and the UI face is Saira Condensed, both bundled. The coin is a minimal design.
- **Environment** (references: skylines above a cloud sea):
  - a soft cumulus carpet below the track, with white tops and blue-grey folds;
  - glass towers with spires rising out of it;
  - the city and coast show only through gaps.
- **Track**: there are no railings. The deck edges curve up into a concrete lip.
- **Gates and rings**: these match the UI.
  - Banners are navy with the stencil face and orange chevrons.
  - Checkpoint light strips and deck lines are orange and turn mint when passed.
  - Stunt rings are pulsing orange hoops.
  - The start gate sits 28 m ahead, so it stays clear of the HUD during the countdown.

## How to run
```
cd game
npm install
npm run dev                # http://localhost:5173/  (?debug overlay, ?level=N, ?ads=test)
npm run build              # production build in dist/
node scripts/m5_flow.mjs   # first launch recording, save and ad tests (needs dist served on :4175)
node scripts/race_flow.mjs # countdown → checkpoints → finish → retry → next level
node scripts/menu_perf.mjs # FPS per menu screen
node scripts/level_perf.mjs http://localhost:4175/ 1,6,10 40
node scripts/validate_levels.mjs   # autopilot rides every level → validation.txt / .json
```

## Results

| Check | Result |
|---|---|
| Flow, save and ad tests (`flow_test.json`) | **22 / 22 pass** |
| Race flow (portrait and landscape) | **all pass** |
| Level validation (`validation.txt`) | all 10 levels finished by the autopilot with no falls; medals re-set without railings |
| Time to first ride (portrait phone, headless) | drivable **6.5 s** after navigation, GO **11.2 s** (straight into L1, no menu) |
| Save size | **1.3 KB** with everything filled (limit 3 MiB, aim 500 KiB) |
| Bundle | **7.38 MiB** total (limit 15, aim 8) |
| Files over 512 KiB | Rapier wasm-in-js (4.1 MiB), bike GLB (1.1 MiB), three.js (0.66 MiB), rider GLB (0.66 MiB) |

### FPS (headless Edge; "4x" = CPU throttled ×4, GPU not throttled)

| | Desktop | Phone portrait 4x | Phone landscape 4x |
|---|---|---|---|
| Gameplay L1 | 44 (headless pacing, see note) | **60** (CPU 14.6 ms) | 49 (CPU 16.2 ms) |
| Gameplay L6 | 58 | 54 (CPU 14.4 ms) | 51 (CPU 16.3 ms) |
| Gameplay L10 | 92 | 48 (CPU 15.8 ms) | 49 (CPU 16.2 ms) |
| Menus | 36–101 (headless pacing) | **60–78** (CPU 10–13 ms) | – |

Full tables: [perf_levels.txt](perf_levels.txt), [perf_menus.txt](perf_menus.txt). Draw calls: 75–98 in gameplay
and 50–61 in menus.

Note on the desktop numbers: they swing between runs (the headless compositor's pacing). CPU per frame is only 2–3 ms.
A same-session A/B test with the clouds or the city hidden showed no measurable difference (both views held the
144 fps cap).

The ×4 CPU-throttled phone profile is unchanged by the cloud sea (~15 ms). The shader's GPU cost cannot be measured
headless, so it must be checked on a real mid-range Android phone.

## Screenshots and recording
- Every screen in three formats:
  - [portrait phone](screens/sheet_portrait_phone.png) (390×844)
  - [landscape phone](screens/sheet_landscape_phone.png) (844×390)
  - [desktop](screens/sheet_desktop.png) (1280×720)
  - Single shots are in `screens/<format>/`.
- First launch: [first_launch_montage.png](first_launch_montage.png) (26 frames, from loading through the first ride,
  results, level select, garage and a reload). The frames are in `recording/`.

## Known issues
1. **Cloud GPU cost on real phones**: not yet measured. If it is too slow, AUTO steps down; LOW uses 4 ray steps and
   no wisp layer.
2. **Desktop headless FPS** is unreliable (see note). It needs a check in a real desktop browser.
3. **CPU at ×4 throttle** is ~15–16 ms per frame on long levels (P95 25–32 ms). That is within the 30 fps floor, but
   the 60 fps target on a mid-range phone needs a real device to confirm.
4. **Medals on moving obstacles** are estimated: the autopilot can't time hammers and pushers, so the clean time
   subtracts the time it lost to them.
5. **HUD messages can overlap**: a section hint plus a stunt popup (e.g. "LAND ON BOTH WHEELS…" with "PERFECT"), and
   two hints for back-to-back sections.
6. **`?debug` only**: the debug overlay text shows over the loading screen. It is hidden in production builds.
7. **Back faces of banners** show the text mirrored (seen only when looking back at a gate).
