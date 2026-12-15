# First prompt for the game development session

Paste the block below into Claude Code in the repo root.

```markdown
Read CLAUDE.md, then docs/GAME_DESIGN.md, docs/TECH_PLAN.md, docs/AUDIO.md, assets/ASSETS.md,
assets/TECH_NOTES.md and assets/ART_BIBLE.md. Also open tools/rider_test/index.html and tools/sound_test/index.html
to see the systems already proven. Summarise in 10–15 bullets what you understood about the game, the assets and the
platform rules, and list any contradictions or open questions. Then start Milestone 1.

# Milestone 1 – Foundation + bike (stop and report at the end)
1. Project: game/ with Vite + TypeScript, three.js (pinned, from npm), MeshoptDecoder bundled locally,
   Rapier (rapier3d-compat) bundled. Build output: static folder, index.html at root, relative paths,
   safe file names, no external calls. Scripts: dev, build. Create the Platform wrapper interface from TECH_PLAN.md
   now with the web (dev) implementation and a stub for Playgama Bridge (real Bridge integration in Milestone 8).
   Call gameReady() as soon as the bike is drivable, and measure time from page load to drivable.
2. Core: game loop with fixed-step physics (60 Hz) + interpolated rendering, time scale (for slow-mo later),
   seeded RNG, event bus, debug overlay (fps, frame ms, draw calls, triangles, bike speed/state) toggled with F3.
3. Input: keyboard (WASD/arrows, Space, R, C, Esc) + touch controls (◀ ▶ on the left, GAS/BRAKE on the right,
   respawn/camera/pause icons). Responsive layout for portrait and landscape, any aspect ratio; re-layout on
   resize/rotation without losing state. Pointer-capture per button, multi-touch. Design PORTRAIT phone first
   (Playgama's YouTube QA checks portrait), then landscape and desktop.
4. Test track (temporary, from a few code-built pieces): long straight, flat curve, banked curve, small kicker,
   mega ramp + landing ramp over a gap, a short half-pipe section, railings on the edges, a big ground/water plane far below.
   Concrete look v1 (grey tiles + cracks via a small procedural texture/shader). Matching static colliders in Rapier.
5. Bike: load assets/export/bike_1.glb. Custom arcade raycast vehicle (two wheel rays, spring/damper suspension,
   traction/grip, steering with speed-dependent limit, auto-lean in turns, wheelie on the ground, air control for
   pitch flips and yaw spins, slightly higher gravity). Visuals: wheel spin, fork steer, swingarm/shock compression.
   Respawn to the start/last point with R or when falling below the track.
   No rider yet (or the rider in ride_sit pose parented to the bike as a static placeholder, no systems).
6. Camera: genre-standard chase camera (smooth follow, look-ahead, FOV widens with speed, frames jumps),
   toggle near/far with C.
7. Performance: measure on desktop and with Chrome DevTools mobile emulation + 4× CPU throttle.

Report: what was built, how to run it, controls, FPS / draw calls / bundle size, screenshots
(portrait phone, landscape phone, desktop; on a jump; in a corner), handling notes, known issues, and what you'd
tune next. Then STOP for my feedback before Milestone 2.
```
