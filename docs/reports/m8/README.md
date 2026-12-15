# Milestone 8 – Phase 1 report: accent colour + Playgama Bridge integration

Date: 2026-12-14. Status: **phase 1 done, stopped for review** (phases 2–4 not started).

## 0. Accent colour: hazard orange → skyline coral `#ff4b5c`

A warm sunset red that sits against the blue sky and the white cloud sea. It reads with white text on the spray
stroke and stays clearly different from the mint "passed" state.

- **Defined once:**
  - `--accent`, `--accent-hi`, `--accent-lo` and `--accent-rgb` in `game/src/ui/style.css`;
  - `game/src/ui/theme.ts` mirrors them for 3D.
- **Changed:**
  - RIDE/NEXT spray strokes, tab underlines, sliders, hazard tape, medal stripes;
  - the crash vignette and the GAS pad;
  - gate banners and chevrons, checkpoint light strips, stunt rings;
  - cones and obstacle lamps;
  - garage swatches and the debug panels.
- **Not changed:** cosmetic paint items keep their own colours (e.g. the HAZARD bike, the HAZARD STRIPE helmet).
- **Docs:** GAME_DESIGN "UI style" is updated and the change is in the decisions log.

Screenshots in `accent/`: `title.png`, `garage.png`, `results.png`, `ride_ring_landscape.png`, `start_gate.png`.

## 1. Bridge SDK and config

- **SDK:** `@playgama/bridge` **2.5.3** from npm, pinned.
  - Bridge's own Vite plugin (`mode: 'local'`, build only) puts `playgama-bridge.js` (413 KB) at the build root.
  - It adds `<script src="./playgama-bridge.js">` as the first tag in `<head>`.
  - No CDN URL.
- **Config:** `playgama-bridge-config.json` at the build root (source `game/public/`, copy in `phase1/`).
  - Interstitials:
    - initial delay 60 s, minimum gap 180 s;
    - placements `level_completed` and `menu_return`.
  - Rewarded placements: `double_coins`, `revive`, `skip_level`, `unlock_item`, `try_item`, `free_coins`,
    `daily_double`, `try_celebration`.
  - Banners off.
  - Built-in ad error popup off. It would load a Google font, which counts as an external call.
  - Leaderboard `total_stunt_score` (isMain).
- **Config editor:** the editor page wouldn't render for me. The keys come from the SDK's own TypeScript definitions,
  where delays are in seconds. Please open the file once in Playgama's config editor before upload.
- **External requests:** the real SDK in the build (`scripts/bridge_probe.mjs`) made **no external requests** in local
  hosting. On a real platform it loads that platform's own SDK, which is expected.

## 2. Bridge calls used

| Game need | Bridge call / event |
|---|---|
| start-up (before anything loads) | `bridge.initialize()` |
| loading bar | `bridge.setGameLoadingProgress(0..100)` (100 just before ready) |
| first playable frame | `bridge.platform.sendMessage('game_ready')`, sent once, after the loader is gone |
| host pause / resume | `bridge.platform.on(EVENT_NAME.PAUSE_STATE_CHANGED, isPaused)` |
| platform mute | `bridge.platform.isAudioEnabled` at start, plus `AUDIO_STATE_CHANGED` |
| saves | `bridge.storage.get(['save'], false)`, `bridge.storage.set('save', json)`, `bridge.storage.flush()` |
| interstitial | `bridge.advertisement.isInterstitialSupported`, `showInterstitial(placement)`, `INTERSTITIAL_STATE_CHANGED` |
| rewarded | `bridge.advertisement.isRewardedSupported`, `showRewarded(placement)`, `REWARDED_STATE_CHANGED`; reward only on `rewarded` |
| leaderboard | `bridge.leaderboards.type` (skipped when `not_available`), `setScore('total_stunt_score', n)` after each finish |
| language | `bridge.platform.language`, stored in the save (`lang`) |

**Code**
- **Wrapper:** `game/src/platform/`. `bridge.ts` is the production version; `web.ts` stays for the dev server, or add `?web`.
- **No Page Visibility API in the Bridge build.** The save flush now hangs off the platform pause event.
- **If Bridge fails to initialise,** the game still starts, on the web stand-in.
- **Ads:** anything other than "rewarded" means no reward:
  - failed;
  - closed early;
  - not supported;
  - a host stuck in "loading", which is released after 12 s.

  "Rewarded" arriving up to 0.4 s after "closed" still counts (hosts differ in the order).
- **Three pause flags:** host pause, user pause and an open ad are tracked separately. An ad closing while the host is
  still paused keeps the game paused.
- **Input during ads:** a capture-phase listener swallows every pointer, touch, key and wheel event, and held
  keys/pads are released when the ad opens. Rewarded buttons already hide when `rewardedSupported()` is false.
- **Save format:** v3, which adds `lang`.

## 3. Tests

**`scripts/bridge_test.mjs`: 79/79 passed.** Log in `phase1/bridge_test.txt`. It serves a scriptable Bridge in place of
the SDK file and drives every event.

- **Start-up:**
  - `initialize` is the first call;
  - progress rises to 100;
  - `game_ready` goes out once, after the loader;
  - a single `storage.get`;
  - a fresh save is v3 with the language `de` from the platform;
  - the first launch goes straight to riding.
- **Save migration through Bridge storage:**
  - a v1 (M4) save: medals counted as already paid, retired TWERK refunded;
  - a v2 (M5–M7) save;
  - corrupt JSON;
  - tampered fields;
  - a host that returns an object instead of a string.

  All of these became v3 and were written back as v3.
- **Host pause:**
  - loop paused and race clock frozen;
  - audio muted and the AudioContext suspended;
  - save written and Bridge storage flushed;
  - resume restores all of it.
- **Platform audio:** off mutes the game while it keeps playing, and on brings sound back. Audio off at start stays
  muted after the first tap. **This one was a bug, now fixed:** the context made on the first tap started running.
- **Ads**, each checked for pause, frozen clock, suspended audio, blocked input (W key, pause button, Escape), result,
  clean resume and working input afterwards:
  - interstitial shown, failed, and skipped by the frequency limit;
  - rewarded watched to the end (reward);
  - rewarded closed early (no reward);
  - rewarded failed (no reward);
  - "rewarded" arriving after "closed" (reward);
  - host pause overlapping an ad;
  - host never answering (released by the watchdog);
  - rewarded not supported (never shown).
- **Leaderboard:**
  - an autopilot finish sends `setScore:total_stunt_score:433`;
  - nothing is sent when the type is `not_available`.

**`scripts/bridge_probe.mjs` (real SDK, production build):**
- initialised (local platform id `mock`, so no ads there);
- a save survived a reload through Bridge storage;
- no external requests, no errors.

**Pause/mute with a fake ad** (web stand-in, `phase1/fake_ad_open.png`):
- during the ad: loop paused, AudioContext `suspended`, race clock stopped at 2.75 s;
- after it: loop running, audio `running`, the ride continues.

**Regression (production build):**

| Test | Result |
|---|---|
| M5 flow | 22/22 |
| Race flow, portrait + landscape | no failures |
| Audio smoke | 16/16 |

The flow tests now run on the web stand-in (`?web`). Two expectations changed with this phase: the save is v3, and the
"next" interstitial placement is called `level_completed`.

## 4. Size
- **Total:** `dist/` is 9.4 MiB.
- **First download:** grows by the 413 KB SDK, to about 7.9 MiB (aim was 8).
- **Config file:** 0.9 KB.

## 5. For you to decide or know

1. **Playgama asks for file-based sound.** Its UX requirement 3.3.2 says "ogg or mp3, no code-synthesized sound". The
   engine, ring/checkpoint chimes, UI ticks and some impacts are still synthesised in code (M6 plan).
   - Options: render them to MP3 files, or ask Playgama whether synthesised audio is acceptable.
   - I haven't changed anything. Tell me which way to go.
2. **Mute button rules conflict.** Playgama's 3.3.3 asks for a mute button; our project rules (from YouTube) forbid an
   overall in-game mute.
   - The separate music and SFX sliders probably cover both.
   - Worth confirming with Playgama during review.
3. **Ad timers.** Playgama's docs say not to add your own interstitial timers; Bridge enforces the delays from the
   config. Phase 3 asks for its own caps (about 3 minutes, 90 s after a rewarded ad).
   - Plan: let the 3-minute cap be Bridge's 180 s gap, and keep the rest as placement rules.
   - The current 60 s and 90 s checks in `flow.ts` stay until phase 3.
4. **Overwritten M5 screenshots.** Earlier today one test run wrote into `docs/reports/m5/recording/`, its default
   output folder. Those M5 frames now show the coral accent. Later runs went to the scratchpad.
5. **Not tested on real platforms yet.** Bridge on YouTube, Playgama and the QA Tool is phase 4.
