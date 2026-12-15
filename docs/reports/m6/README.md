# M6 report: audio

Date: 2026-12-13. Build: `game/` (`npm run build`, served from `game/dist`). Full sound list and rules: `docs/AUDIO.md`.

## What was built
- **Audio system:**
  - Buses: music (with a voice duck) / sfx / voice → master → compressor → limiter, with the compressors' hidden
    makeup gain cancelled.
  - No sound before the first tap.
  - Bridge audio-off, pause and ads mute and suspend the audio. The settings Music and SFX sliders drive the buses.
- **Engine:** a synthesised single-cylinder 450cc four-stroke in an AudioWorklet.
  - Firing pulses at RPM/120, with a lumpy "putt-putt" at idle.
  - Body resonances, an exhaust-pipe resonance, a quiet intake / mechanical layer, and very little noise.
  - Load-dependent tone and soft deceleration pops.
  - An RPM model with six gears:
    - automatic shifts with a short ignition cut and a barely audible tick;
    - clutch slip at low speed, free-revving in the air, a rev-limiter bounce;
    - a locked rear wheel pulls the clutch;
    - a respawn at speed goes straight to the right gear.
  - Positioned on the bike. Optional E1–E3 engine loops would crossfade with it.
- **Your sound files** (`assets/sounds/`), mapped to codes in `game/src/audio/codes.ts`. Numbered copies (`oof2.mp3`)
  are variations:
  - **UI:** `ui_click` on every tap (menus, HUD buttons, garage). The first tap waits for the file, so it is heard too.
  - **Obstacles:** `cone`, `barrel`; `metal_impact` when the hammer hits; `metal_clank` for the spinner / pusher. Each
    is scaled by impact speed (volume plus brightness), ±5 % pitch, positional.
  - **Character:**
    - fall off the track → scream (`aaaaaah`, `aaah`), only then;
    - crash → `oof`;
    - ramp take-off → `hup` / `hah`;
    - landing impact → `grunt` / `hah`;
    - stunt celebration → `woho`; big air → `woooo` / `oooo`;
    - finish → `woohoo`.

    Reactions are spaced out and play about half the time, so they don't get repetitive.
- **Code-generated** (only where there is no file):
  - UI: slider tick, purchase, unlock, error, and medal reveal (1 / 2 / 3 hits);
  - ring: a bell whose pitch climbs with each ring in one jump; checkpoint: a two-note chime, the same every time;
  - finish hit, countdown, and a soft boost lift;
  - obstacles: crate knock, barrier thud, roller boom;
  - landing / crash stand-ins.
- **Your feedback, done:**
  - music off;
  - no synthetic voices (a missing voice file is silent);
  - no obstacle swooshes or slide / roll / pass loops, and no wind or scrape hiss;
  - one sound per material;
  - a barely audible gear tick;
  - the code-made versions of every sound you provided are deleted.
- **Tyre-stack obstacles removed:** the kind, geometry, physics, sound and level option are gone. Level layouts are
  unchanged (same seeded random sequence); the validator times are identical to M5.
- **Cash instead of coins:** an original banded cash-stack icon. Amounts show as "+$61" (results) and "+$9 CASH"
  (stunt popup). Screens: `screens/cash_*.png`.
- **Dev:** the dev server now watches `assets/sounds/` and `audio/elevenlabs/`. A new sound file reloads the page, with
  no restart. This is why `ui_click.mp3` didn't play on your dev server before.

## Recordings (`recordings/`, MP4 = picture + sound, WAV = sound only, `_timeline.txt` = what happens when)
| File | What you hear |
|---|---|
| `m6_ride_engine_rings_checkpoint` | Level 3: idle during the countdown → full throttle through gears 1–6 → kicker jump (free rev, ring at 9.2 s) → landing → second jump → checkpoint at 19.9 s, plus take-off / landing / celebration reactions |
| `m6_obstacles_a` | cone, barrel (your files), concrete barrier crash (thud + oof), hammer hit (`metal_impact`) |
| `m6_obstacles_b` | crate stack (knocks), roller hit (boom), spinner hit (`metal_clank`) |
| `m6_ui_sounds` | every UI sound in turn (click / back / tab = `ui_click`), then a 4-ring pitch climb and the checkpoint chime |

The recordings are captured from the game's master output in real time. Picture and sound are placed by timestamp,
so they stay in sync. In the obstacle clips the bike is placed in front of each obstacle; the timeline marks each case.

## How to run
- `cd game && npm run dev`, then open `http://localhost:5173/`. Add `?audiotest` (or press F6 in a debug build) for the
  audio panel: engine RPM / gear / throttle, volume / brightness / DSP sliders, and a button for every sound.
- Tests:
  - `node scripts/audio_smoke.mjs http://localhost:4176/`
  - `node scripts/audio_record.mjs <url> <outDir>`, then
    `blender -b --factory-startup --python scripts/audio_mux.py -- <outDir>` for MP4s
  - `node scripts/engine_offline.ts out.wav` (offline engine render with numbers)

## Numbers
| | |
|---|---|
| Audio smoke test | 16/16 |
| M5 flow test | 22/22 |
| Race flow | 19 checks passed (portrait + landscape) |
| Level validator | all 10 levels finish, times identical to M5 (crashes on 2 / 8 / 10 are the known test-driver timing) |
| Engine levels (offline, before the master) | idle -27 dBFS, full throttle -20 dBFS (RMS); spectral centroid 160 Hz idle → 1 kHz full; idle pulse 12.8 Hz |
| Voice files in the mix | peaks -5.5 … -10 dBFS; nothing clips (limiter output below -1 dBFS) |
| FPS, level 3, audio on vs off | desktop 144 / 144 fps; phone profile (4× slower CPU) 93 fps median with audio on (the audio-off run overlapped another test, so no clean difference; CPU per frame 1.7 vs 1.9 ms on desktop). The engine DSP runs on the audio thread |
| Sound files | 15 MP3s, 0.47 MB, all fetched after the first tap (not part of the first download) |
| Build | `dist/` 8.8 MiB in total, including everything loaded later (sounds, animation file, high-quality sky) |

## Known issues
- **Missing files stay silent:** these codes have no file yet: V3 (whoa), V8–V13 (let's go, nice, new record, gold,
  again, close call), A1 crowd, A3 claps, E7 / E8 landings (code thud for now), E9 wind, C1 crash (code hit for now),
  C3 scrape. The debug overlay lists them.
- **Music is off** (your call). The player is kept behind `MUSIC_ON` in GameAudio.ts.
- **Your second "oof":** `assets/sounds/character` has one `oof.mp3`. Save the second as `oof2.mp3` (or any numbered
  name) next to it and it becomes a variation automatically.
- **Phone FPS:** the 4× slower phone profile doesn't slow the graphics chip, so phone FPS still needs a real-device
  check.
- **Real-time recordings:** these depend on headless timing, so the order of gear shifts can differ slightly between
  runs.
