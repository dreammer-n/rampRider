# Ramp Rider – Audio

Two sources (M6):
1. **Code-generated (Web Audio)**: UI sounds without a file, ring and checkpoint, obstacles without a file, landing
   and crash stand-ins, and the **engine** (AudioWorklet synth).
2. **Provided files** (made by the designer, bundled and loaded only when first needed). They live in:
   - `assets/sounds/<folder>/<name>.mp3`: mapped to a code in `game/src/audio/codes.ts` → `FILE_CODES`. A trailing
     number makes a variation of the same sound (`oof2.mp3`, `oof_02.mp3`); one variation is picked at random,
     never the same one twice in a row.
   - `audio/elevenlabs/`: named by code (`V5.mp3`, `V5_yeah_02.mp3`, `MU1-loop.ogg`).

   **Where a file exists, there is no code version** (no fallback, even while decoding). A code without a file is
   listed under "placeholder:" in the debug overlay. Only physical sounds have a code
   stand-in (landing, crash, obstacles). Voice, crowd, claps, wind and music stay **silent** until their file exists,
   which keeps the mix clean.

Files are normalised on load to each code's target level: the RMS of the non-silent part, or the peak for short
impacts (`peak: true`). Export level therefore doesn't matter. Recommended format: MP3 or OGG, mono, 44.1/48 kHz,
leading silence trimmed, each file ≤ 512 KB.

## Rules
- Buses: music (→ duck) / sfx / voice → master → compressor → limiter. The settings screen has Music and SFX
  sliders; voice follows SFX. There is no overall mute button; the platform's mute wins.
- The compressors' automatic makeup gain is cancelled with trim gains (measured: engine +5.8 dB, master +4.0 dB,
  limiter +1.4 dB), so the compressors only catch peaks.
- No sound before the first user interaction: the AudioContext is created on the first tap, click or key. Game
  events before that are silently ignored (tested).
- Bridge audio off, platform pause and ads all mute and suspend the context; it resumes when audible again.
- Voice ducks the music bus by 3 dB.
- Obstacle one-shots share 6 positional voices with stealing (quietest / oldest first) and ±5 % pitch.

## Provided files in use
| Code | File(s) in `assets/sounds/` | When it plays |
|---|---|---|
| V1 | `character/oof` (+ numbered variations) | every crash |
| V4 | `character/aaaaaah`, `character/aaah` | **only** when she falls off the track (falling > 6 m below it) |
| V5 | `character/woho` | on-bike celebration after a stunt / perfect landing (60 %, ≥ 5 s apart) |
| V6 | `character/woooo`, `character/oooo` | on-bike celebration after big air (60 %, ≥ 5 s apart) |
| V14 | `character/woohoo` | crossing the finish line |
| V15 | `character/hup`, `character/hah` | ramp take-off effort (50 %, ≥ 4 s apart) |
| V16 | `character/grunt`, `character/hah` | landing impact ≥ 5 m/s (50 %, ≥ 3 s apart; wins over a celebration on the same landing) |
| U1 | `ui_click` | every tap: menu buttons, HUD pause / respawn / camera, garage tabs and items (back softer and lower, tabs lighter). The first tap, the one that starts the audio, waits for the file to decode, so it is heard too |
| O1 | `obstacles/cone` | cone knocked (volume and brightness by impact speed) |
| O2 | `obstacles/barrel` | barrel knocked |
| O3 | `obstacles/metal_clank` | spinner / pusher hits the bike |
| O4 | `obstacles/metal_impact` | hammer hits the bike |

## Codes still open (add a file to use them)
| Code | Sound | Until then |
|---|---|---|
| V3 | "whoa!" losing balance in the air | silent |
| V8 | "let's go!" at GO | silent |
| V9 | "nice!" combo banked | silent |
| V10 | "new record!" results | silent |
| V11 | "gold!" results | silent |
| V12 | "again!" respawn after a crash | silent |
| V13 | "that was close!" near miss | silent |
| MU1 / MU2 | race music (A odd levels / B even levels) | `assets/sounds/bgGame.mp3` = MU1; MU2 has no file and falls back to MU1 |
| MU3 / MU4 | menus, garage / results | `assets/sounds/bgMenu.mp3` = MU3; MU4 has no file and falls back to MU3 |
| A1 | crowd cheer at the finish | silent |
| A3 | claps on the results | silent |
| E1–E3 | engine loops idle / mid / high (optional) | synth only; files are crossfaded with the synth by RPM |
| E7 / E8 | soft / hard landing | code thud |
| E9 | wind at speed, loop | silent |
| C1 | big bike crash | code hit |
| C3 | crashed bike sliding, loop | silent |

V2 and V7 are retired: every crash plays V1, and perfect landings play V5.

## Code-generated
- **UI** (`uiSounds.ts`), crisp and slightly percussive:
  - tab / toggle: light tick;
  - slider: very quiet tick;
  - purchase: coin clink and a short rise;
  - unlock: rising shimmer;
  - error: soft low double thud;
  - medal reveal: 1 / 2 / 3 rising hits.

  Click, back and tab come only from `ui_click.mp3`.
- **Ring:** a light air and a bright bell. The pitch climbs a pentatonic step with each ring in the same jump.
- **Checkpoint:** a two-note chime (rising fifth), the same every time.
- **Finish:** a short low hit.
- **Countdown:** ticks and a GO tone.
- **Boost:** a soft low lift. Pads in a row (turbo road) climb a scale, one note per pad.
- **Road materials** (`surfaceSounds.ts`): rolling sound of wood, metal, glass, turbo, dirt, ice and rainbow road, filtered noise chopped at the
  rate the wheels cross the boards or plates. Concrete stays silent.
- **Trampoline:** a springy bounce.
- **Obstacles without a file**: one sound per contact, by material:
  - crate: wooden knock;
  - barrier: heavy low thud;
  - roller: deep boom.

  Cone, barrel and the metal hits come only from their files. There are no slide, roll or pass sounds (removed for a
  cleaner mix). Tyre stacks were removed from the game in M6.
- **Engine** (`audio/engine/`): a single-cylinder 450cc four-stroke.
  - Synthesis: firing pulses at RPM/120 Hz (12.5 Hz idle "putt-putt"), five body resonators, an exhaust-pipe comb,
    a quiet intake and mechanical layer, and very little noise.
  - Load: throttle opens up the tone; off throttle it is duller, with occasional soft pops. The rev limiter bounces.
  - RPM model: wheel speed and six gear ratios, automatic shifting with a short cut and a barely audible tick.
    - Clutch slip in first gear; free-revving in the air.
    - A locked rear wheel (skid) pulls the clutch, so there are no down-and-up gear hops.
    - A respawn or placement at speed jumps straight to the right gear.
  - Mono, positioned on the bike.
  - Tuning (2026-12-15, for the 170 km/h bike): sharper and louder. Shorter firing pulses, stronger pre-drive and
    saturation, more rasp (`rasp` in engineConfig: hiss inside each pulse), brighter body resonators and a higher
    low-pass ceiling (6.5 kHz). Measured with `engine_offline.ts`: full throttle ≈ −14.5 dBFS RMS (was −19.4),
    spectral centroid ≈ 1.9 kHz (was 0.94 kHz), idle ≈ −22 dBFS, peaks below −4 dBFS. Gears respaced for 170 km/h.

## Music
On since 2026-12-15 (`MUSIC_ON` in GameAudio.ts). Two provided tracks: `bgMenu.mp3` (title, garage, level select,
results) and `bgGame.mp3` (every race). Player: `audio/music.ts`.
- **Seamless loops.** Each file is cut once, at decode, into a loop buffer that the source loops natively. What follows
  the loop end (reverb tail / fade-out) is laid over the loop start. Measured loop points (`LOOPS` in music.ts):
  - bgMenu: 119.8 bpm, start 0.150 s, 38 beats (19.038 s), 1.75 s reverb tail laid over the start.
  - bgGame: ≈85 bpm (bar 2.830 s), the 4-bar body from the first downbeat (start 1.400 s, 11.320 s), skipping the
    file's fade-in intro and fade-out; 40 ms equal-power crossfade at the seam.
  - A new file without measured points gets an automatic loop (first to last audible sample, ≤ 1 s crossfade). If a
    track is replaced, re-measure its loop points or delete its `LOOPS` entry.
- **Quiet.** Normalised to −31 dB RMS in races (MU1/MU2) and −26 dB in menus (MU3/MU4), under engine, voice and
  effects. Measured on the production build: race music bus ≈ −32 dB under a ≈ −24 dB mix; menu ≈ −29 dB.
- **Continuous in a race.** Asking for the track already playing changes nothing: crashes, respawns and restarts don't
  restart the music. Menu ↔ race switches crossfade (~1.5 s). The race track is decoded while the menus play.
- A code without a file (and no fallback) is silent: there is no synth placeholder music any more.

## Dev tools
- **Dev server (`npm run dev`):** `assets/sounds/` and `audio/elevenlabs/` are watched. Adding or removing a sound
  file reloads the page with it, with no restart needed (vite.config.ts `watchSounds`).
- **`?audiotest`, or F6 in a debug build:** the audio panel.
  - Engine: RPM, gear, throttle and limiter readout; rev buttons; volume, brightness and every DSP parameter as
    sliders; copy JSON.
  - Buttons for every UI sound, race cue, obstacle and voice line.
  - Mix sliders.
- **Debug overlay:** audio state, RPM and gear, busy voices, last voice line, and missing codes ("placeholder:").
- **`node scripts/audio_smoke.mjs [url]`:** no sound before the first tap; levels and clipping; voice stealing;
  silent missing files; duck; platform mute / pause / ad.
- **`node scripts/audio_record.mjs [url] [outDir]`:** real-time recordings (ride, obstacles, UI) with a timeline.
  Then run `blender -b --python scripts/audio_mux.py -- <outDir>` for the MP4s.
- **`node scripts/engine_offline.ts out.wav`:** offline engine render of a scripted ride, with numbers.

## Size
Provided sounds in use: about 0.5 MB in 15 files, all loaded after the first interaction (not in the first
download). The engine worklet is 4.7 kB.
