# Ramp Rider – project rules for Claude (read before every task)

Working title: **Ramp Rider**. A mega-ramp motorbike stunt game with ragdoll crashes, published through
**Playgama** (via the Playgama Bridge SDK). Playgama reviews the game, then distributes it to its partner network,
including **YouTube Playables**. Playable on phones and PC.

Read these before starting work:
- `docs/GAME_DESIGN.md` – what the game is (gameplay, levels, controls, progression)
- `docs/TECH_PLAN.md` – architecture, stack, platform rules, performance budget, milestones
- `docs/AUDIO.md` – every sound, which are code-generated and which are ElevenLabs files
- `assets/ASSETS.md` – every 3D asset, its bones/custom data, sizes, sources and licences
- `assets/TECH_NOTES.md` – what the rider test page proved and how its systems work
- `assets/ART_BIBLE.md` – visual rules (the old asset-session CLAUDE.md)

## Hard rules
1. **Everything is bundled locally.** No CDN scripts, fonts or decoders at runtime – Playgama's QA checks for
   "no external calls". The Playgama Bridge SDK is included in the build (it loads each platform's own scripts,
   e.g. YouTube's, by itself). All paths relative.
   File names: letters, digits, `_ - .` only.
2. **Performance first.** Target 60 fps on a mid-range Android phone (e.g. 3–4 year old mid-tier), 30 fps floor on low-end.
   Check FPS and draw calls after every feature. No per-frame allocations in hot paths
   (reuse vectors/quaternions/matrices).
3. **Bundle size.** Initial download ≤ 15 MiB (aim ≤ 8 MiB), every file ≤ 512 KiB where possible and never > 30 MiB.
   Lazy-load anything not needed for the first level.
4. **Responsive.** Works in portrait and landscape, any aspect ratio, phone/tablet/desktop.
   Touch, mouse and keyboard all supported; UI scales and re-lays out on resize/rotation
   without losing game state.
5. **Platform rules** (see TECH_PLAN.md): the game talks ONLY to Playgama Bridge (never directly to the YouTube SDK).
   Pause/resume and audio on/off only from Bridge events, no overall in-game mute button (separate music/SFX
   sliders are fine), no sound before first user interaction, save data ≤ 3 MiB (aim ≤ 500 KiB), audience 13+.
   Because the game ends up on YouTube Playables, it must ALSO meet all YouTube Playables requirements.
6a. **Portrait first.** Playgama's YouTube QA checks portrait orientation. Design and test every screen in portrait
   phone first; landscape and desktop must still work well.
6b. **Ads are required.** Interstitials (and later rewarded ads) through Bridge are needed for Playgama moderation and
   revenue share. Mute game audio and pause the game while an ad shows.
6c. **The first 30 seconds decide everything.** Playgama weighs how many players stay past the first 30 s.
   Fast load, straight into riding, no long menus or tutorials before the first jump.
6. **Original content only.** No real brands, logos, real vehicles' designs, real people, or copyrighted
   music. Our fake brands: RAMPWORKS (bikes), SKYLINE (rider gear). Don't use GTA names or assets.
7. **Assets come from `assets/export/`** (game-ready GLBs, meshopt compressed). Never edit exported GLBs by hand;
   design and rig changes go back through Blender (see ART_BIBLE.md). Allowed: the scripted post-export
   optimisation (`npm run assets:opt` in game/: quantisation, meshopt, smaller first-load textures, LOD1-first
   load files → `assets/export/opt/`), which must pass `scripts/verify_opt_glb.mjs` (bones, custom properties,
   node transforms, shape keys, pose actions unchanged). Read bone custom properties (rd_*, spring_*, rd_corrective)
   instead of hard-coding ragdoll/spring values.
8. **Track pieces, obstacles, props, sky and terrain are generated in code**, not modelled.

## How to work
- TypeScript, small focused modules, no giant files. Keep systems decoupled (see TECH_PLAN.md architecture).
- Work milestone by milestone (TECH_PLAN.md). Stop at the end of each milestone with:
  what was built, how to run it, FPS/draw calls/bundle size on desktop and a throttled mobile profile,
  screenshots, and known issues.
- Debug tools are welcome (overlay with FPS, draw calls, physics colliders, pose weights, seed) but must be
  stripped or hidden in production builds.
- When a design question isn't answered in GAME_DESIGN.md, pick the genre-standard answer, write it down
  in GAME_DESIGN.md under "Decisions log", and continue.
- Never claim something works without running it. Use headless browser tests / screenshots where possible.
