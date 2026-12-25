# Ramp Rider – Technical Plan

## Stack
- **TypeScript + Vite** (build to a static folder with `index.html` at the root, relative paths, hashed file names
  that only use `[a-zA-Z0-9_.-]`).
- **three.js** (pin one version, imported from npm and bundled – no CDN).
  GLTFLoader + **MeshoptDecoder** bundled locally (all GLBs use EXT_meshopt_compression; no Draco).
- **Physics: Rapier** (`@dimforge/rapier3d-compat`, WASM bundled) for static track colliders, obstacles,
  ragdoll and the crashed bike. Fallback: cannon-es (already proven in the rider test page). Benchmark the
  ragdoll on a throttled mobile profile in Milestone 2 and record the choice in GAME_DESIGN.md decisions log.
- **Bike physics: custom arcade raycast vehicle** (two wheel raycasts against the track colliders, spring/damper
  suspension, traction model, auto-lean, air control). Not a full rigid-body bike.
- **Audio:** Web Audio API. Code-generated synth sounds and music ported from `tools/sound_test/index.html`;
  ElevenLabs files as small mono OGG/MP3 (see AUDIO.md).
- **UI:** HTML/CSS overlay (menus, HUD, touch buttons), not canvas-drawn.

## Architecture (modules, decoupled)
```
src/
  main.ts                 boot, platform init, asset preload, game loop
  platform/               adapter interface + bridge.ts (Playgama Bridge, production) + web.ts (dev fallback)
  core/                   loop (fixed-step physics 60 Hz + render interpolation), events, time scale (slow-mo), rng(seed)
  input/                  keyboard, touch buttons, tilt, gamepad → one InputState
  physics/                rapier world, collision groups, helpers
  bike/                   BikeController (raycast vehicle), bike visual (wheels, fork steer, suspension, swingarm)
  rider/                  RiderRig: pose blending, limb IK, spring bones, knee correctives, ragdoll (from GLB bone data)
  track/                  piece kit (geometry + colliders), generator(seed, config), validator, materials/shaders
  obstacles/              rolling cylinder, hammer, spinner, pusher, static props
  gameplay/               race state, checkpoints, respawn, timer, medals, stunts/combos/landing judge, coins
  camera/                 chase cam (near / far / close), crash cam, menu cam
  audio/                  synth engine + music sequencer, sample player, engine RPM mixer, buses
  ui/                     screens, HUD, responsive touch layout, settings
  save/                   save model, versioning, platform storage
  levels/                 levels.json (names + medal times), short/ (hand-made layouts of the short levels)
  debug/                  overlay (fps, calls, colliders, seed, pose weights) – stripped in prod
```

## Publishing route
Playgama first: we upload a ZIP of the built game (no source code) to the Playgama Developer Console. Playgama reviews it
(they test and give feedback, ~24 h), publishes on Playgama, and distributes it to partner platforms, including
YouTube Playables (under Playgama's YouTube account). So the build must satisfy BOTH Playgama's moderation/QA AND
YouTube Playables' requirements. Re-read Playgama's docs and the YouTube Playables requirement pages before submitting.

## Platform layer: Playgama Bridge only
Built in M8 phase 1 against **@playgama/bridge 2.5.3** (npm, pinned). API names are from the SDK typings and
wiki.playgama.com (bridge-sdk/api, platform, advertisement, storage, leaderboards), checked 2026-12-14.
- **SDK bundled locally:** Bridge's own Vite plugin (`@playgama/bridge/vite`, `mode: 'local'`, build only) copies
  `playgama-bridge.js` (413 KB) next to `index.html` and puts `<script src="./playgama-bridge.js">` first in `<head>`
  (not async, as the docs require). No CDN URL. The SDK itself loads each platform's native SDK (e.g. YouTube's) at
  runtime; the game never references `ytgame`.
- **Config:** `game/public/playgama-bridge-config.json` → build root. Interstitial initial delay 60 s, minimum gap
  180 s (both seconds), banners disabled, Bridge's built-in ad error popup off (it would load a Google font),
  interstitial placements `level_completed`, `menu_return`; rewarded placements `double_coins`, `revive`,
  `skip_level`, `unlock_item`, `try_item`, `free_coins`, `daily_double`, `try_celebration`; leaderboard
  `total_stunt_score` (isMain). Re-check it in Playgama's config editor before upload.
- **Startup order:** `initPlatform()` (bridge.initialize) runs before anything else loads; the loader frame is empty
  until it resolves; loading progress → `bridge.setGameLoadingProgress(0..100)`, 100 just before
  `bridge.platform.sendMessage('game_ready')`, which is sent once, after the loader is gone and the first frame is drawn.
  If Bridge fails to initialise the game falls back to the web stand-in.
- **Wrapper** (`game/src/platform/Platform.ts`; `bridge.ts` production, `web.ts` dev server or `?web`):
```ts
interface Platform {
  name: string;                                   // Bridge platform id ('youtube', 'playgama', 'mock', …) or 'web'
  init(): Promise<void>;                          // bridge.initialize()
  loadingProgress(p: number): void;               // bridge.setGameLoadingProgress(p·100)
  gameReady(): void;                              // bridge.platform.sendMessage('game_ready'), once
  onPause(cb); onResume(cb);                      // bridge.platform PAUSE_STATE_CHANGED (boolean)
  isAudioEnabled(): boolean; onAudioEnabledChange(cb);   // platform.isAudioEnabled + AUDIO_STATE_CHANGED
  storageGet(keys): Promise<Record<string, string|null>>;  // bridge.storage.get(keys, tryParseJson=false)
  storageSet(key, value): Promise<void>;          // bridge.storage.set(key, value) (Bridge batches writes)
  storageFlush(): void;                           // bridge.storage.flush() – on host pause and after a finish
  interstitialSupported(): boolean; showInterstitial(placement): Promise<void>;
  rewardedSupported(): boolean; showRewarded(placement): Promise<boolean>;   // true only after state 'rewarded'
  onAdStateChange(cb: (open: boolean) => void);   // INTERSTITIAL_/REWARDED_STATE_CHANGED: loading/opened = open
  leaderboardSupported(): boolean; sendScore(n);  // bridge.leaderboards.setScore('total_stunt_score', n) unless type not_available
  language(): string;                             // bridge.platform.language (ISO 639-1), stored in the save
}
```
- **Pause:** host pause, user pause and ads are three separate flags; the loop runs only when all are clear. The Bridge
  build does not use the Page Visibility API (Bridge's pause event covers tab switches and backgrounding).
- **Ads:** while any ad is loading or open → loop paused, AudioContext suspended, all input swallowed by a capture-phase
  listener (`input/adBlock.ts`), held keys/pads released. Closed, failed or skipped → everything resumes. A host that
  never leaves 'loading' is released after 12 s. 'rewarded' arriving up to 0.4 s after 'closed' still counts.
- **Saves:** one key `save` (JSON, v3, ~2 KB) through Bridge storage only. Older versions migrate, corrupt fields are
  repaired. On local hosting (Bridge id `mock`/`standalone`) a save from the plain web build is imported once.
- **Tests:** `scripts/bridge_test.mjs` (a scriptable Bridge, `scripts/test/bridge_mock.js`, served in place of the SDK),
  `scripts/bridge_probe.mjs` (the real SDK in the build: init, storage round trip, no external requests).
- Use Playgama's **QA Tool** before every upload (SDK initialised, portrait, build < 30 MB, interstitial shown,
  no external calls, etc.).

## Ads (required, not optional)
- **Interstitial:** between levels (after the results screen, before the next level starts) and on returning to the menu,
  respecting Bridge/platform frequency limits (Bridge has an initial interstitial delay setting – use it so no ad
  shows in the first minute). Never during riding.
- **Rewarded (Milestone 8, optional for launch):** double coins on the results screen, revive at the exact crash point.
- While any ad is open: pause the game loop, suspend audio, ignore input.

## Requirements checklist (YouTube Playables – still applies via Playgama)
- Initial bundle ≤ 15 MiB (MUST < 30 MiB; Playgama QA also checks < 30 MB), total ≤ 250 MiB,
  each file ≤ 30 MiB (SHOULD ≤ 512 KiB). Save data < 3 MiB (aim < 500 KiB).
- Relative paths only; file names alphanumeric + `_ - .`; no external calls.
- Touch input for every interaction; portrait-first and responsive; keep state on resize/rotation.
- Works in the YouTube Android/iOS apps' webview.
- Pause everything on platform pause; respect platform audio state; no sound before the first interaction;
  no overall in-game mute button.
- 13+ content, YouTube Community Guidelines; no third-party IP.
- First 30 seconds: load fast (show progress), first ride within a few seconds of tapping Play.

## Performance budget (mid-range phone, 60 fps)
- Draw calls ≤ ~120 in gameplay; triangles ≤ ~300k visible.
- Track built in chunks with merged geometry per chunk; repeated props via InstancedMesh; frustum culling per chunk.
- Rider: LOD0 near, LOD1 beyond ~25 m. Bike LOD1 likewise.
- One directional light with a tight shadow box following the bike (1024; 2048 only on the High setting);
  baked/fake shadows (blob) for distant props. Environment map from a small pre-rendered sky (no per-frame PMREM).
- Quality tiers (auto-detect + setting): pixel ratio cap, shadow size, post-effects, particle counts, LOD distances,
  physics iterations. Dynamic resolution if frame time stays > 18 ms.
- Physics fixed step 60 Hz (rider springs can sub-step); ragdoll solver iterations tuned for mobile.
- No allocations per frame in hot loops (the test page allocated in IK/springs – fix when porting).

## Load pipeline (first download ≤ 1.5 MiB brotli goal, guarded at build time)
- Order (Playgama required steps): Bridge script first and initialised before anything of the game loads or shows;
  before that only the page background (index.html's inline sky gradient) paints. Then everything starts at once:
  physics WASM, the three *_lite models, the 512 sky + the baked environment map, the save, fonts.
- First load only: Rapier as a separate .wasm (streamed compile), models as `assets/export/opt/*_lite.glb` (256 px
  textures; the bike and helmet show their LOD1 mesh up close), 512×256 sky, 256 cloud sea, the environment map baked
  offline (`scripts/bake_env.mjs`, no PMREM at startup), fonts subset to the characters in use.
- After gameReady, nothing blocking the ride: full sky (2048, then 4096 on medium / high), full cloud sea, rider
  clips, full bike + helmet geometry and all full textures swapped in place (`scene/modelStream.ts`), the rest of the
  track deck (first 600 m built before the start, then small steps of about 4 ms on every second frame; built at once if
  the bike gets within 250 m of the end of the built part, e.g. after a respawn).
- One heavy thing at a time after gameReady (2026-12-23): late shaders one by one → big sky, uploaded in strips → full
  models. Together they froze the first second of a ride. `keepPrograms()` keeps every shader program when a level closes
  (three deleted them and the next level compiled the same ones again); the honeycomb pipe's are compiled in a menu.
- Work overlaps instead of queueing (2026-12-20): the level is generated and its meshes built while the models and the
  physics engine download (track colliders wait in `Track.addCollider` until `track.attach(physics)`); the shaders start
  compiling as soon as the level is prepared, and the ragdoll warm-up runs meanwhile. The shadow pass's shaders are
  compiled the same way (`scene/depthMaterials.ts`: startCompile / programsReady; three's compileAsync skips them and
  waits for only one program per material). Cash, obstacles, sparks and the bike trail are added right after gameReady.
  Keep shader variants few: `__rr.programs()` with `?debug` lists them.
- Analytics are off by default (2026-12-23). Only on Playgama's own platform: one `load_timing` event through Bridge
  analytics at gameReady, `load_interrupted` if the player leaves or switches away before it (fields: `loadTimings()` in `debug/loadReport.ts`). Both carry the version
  from game/package.json, as do Playgama's error reports: raise it for every upload.
  Everywhere else `sendAnalyticsEvents: false` (playgama-bridge-config.json) silences Bridge's own events too. Bridge never
  sends from localhost, so check with `scripts/network_log.mjs`, which runs a build under another host name, logs every
  outside request and blocks it.
- First launch: no countdown, the ride starts on the first gas; retries and later levels count down 1.5 s.
- `npm run build` ends with `scripts/check_size.mjs`: lists the first-load files with their brotli size, warns above
  1536 KiB, fails above 1750 KiB. `npm run build:loadtest` + `npm run load:profile` measure the real waterfall and
  timeline (desktop and Fast 4G + 4× CPU, 3 runs, medians); `?loadreport` logs the same in the console and F3 overlay, and shows FPS numbers
  on screen for phone tests (average, lowest, frames over 50 ms of the current ride; its own chunk, never loaded for players).

## Rider integration (port from the test page, see assets/TECH_NOTES.md)
- Single-key pose clips (9 ride poses) blended manually per frame by gameplay state (ground/air/turn/wheelie/stunt).
- Two-bone IK: hands to the bike's grip targets (hand_L/R empties), feet to peg targets (foot_L/R), per-pose offsets.
- Spring bones (chest_soft, glute_soft, hair_tail) from spring_* properties; collide against neck/chest/head colliders.
- Knee correctives from rd_corrective on shin bones.
- Ragdoll built from rd_shape/rd_radius/rd_length/rd_center/rd_half_extents/rd_box_rotation/rd_mass/rd_limits
  (limits have an "order" key; forearm uses YXZ). Enable collisions between non-adjacent body parts and
  between ragdoll and bike. Helmet detaches as its own body on big impacts.

## Level generation
- `levels/levels.json`: 10 entries `{ id, seed, theme, lengthSec, difficulty, pieces:{weights}, obstacles:{density,types},
  checkpoints, medalTimes:{gold,silver,bronze}, overrides:[...] }`.
- Generator: seeded RNG → sequence of pieces respecting difficulty rules → geometry + colliders + props.
- Validator: simulate an AI/ghost bike at target speed along the path; reject/repair unclearable jumps.
- Medal times: set from validator runs (gold ≈ near-perfect run), then hand-tuned.

## Milestones (stop and report after each)
1. **Foundation + bike:** Vite/TS project, platform wrapper (web impl + Bridge stub), loop, input (keyboard + touch, responsive
   portrait/landscape), test track from a few kit pieces, raycast bike with bike_1 GLB, chase camera, debug overlay.
2. **Rider:** port rider systems (poses, IK, springs, correctives), ragdoll crash + slow-mo + respawn, helmet detach.
3. **Tracks:** full piece kit, seeded generator + validator, checkpoints, finish, timer, medals, 3 levels playable.
4. **Obstacles + stunts:** moving obstacles, flips/spins/poses, landing judge, combos, coins, boost pads, rings.
5. **Game flow + UI + save:** title, level select (10 levels), garage (colour/helmet), results, settings, saves.
6. **Audio:** port synth + music, ElevenLabs samples, engine RPM blend, crash/voice logic, mixing.
7. **Look + performance pass:** concrete shaders, sky/water/city, quality tiers, mobile profiling.
8. **Publishing:** Playgama Bridge production integration + playgama-bridge-config.json, interstitials (+ rewarded),
   Playgama QA Tool pass, YouTube Playables requirement review, first-30-seconds polish, upload ZIP to Playgama.

## Repo layout
```
CLAUDE.md
docs/        GAME_DESIGN.md, TECH_PLAN.md, AUDIO.md, FIRST_BUILD_PROMPT.md
assets/      export/ (game GLBs), source/ (.blend, LFS), reference/, scripts/, ASSETS.md, TECH_NOTES.md, ART_BIBLE.md, CREDITS.txt
audio/       elevenlabs/ (source WAVs, LFS), game/ (converted OGG/MP3)
tools/       rider_test/ (in-engine test page), sound_test/ (sound board)
game/        package.json, vite.config.ts, src/, public/
```
