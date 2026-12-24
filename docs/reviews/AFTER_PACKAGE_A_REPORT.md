# After Package A: crash, freezes, analytics, tests (2026-12-23)

Measured on the test laptop (i5-4300U, Intel HD Graphics) in headless Chrome. No real phone was used.
"Before" is the Package A build (tag `package-a`). The player-test build in `playtest/dist` was not changed.

## 1. Chrome crash: a false alarm
The game does not crash. The time limit used to run the tests killed the browser's processes, and Chrome reports that as a page crash.

| Test | Result |
|---|---|
| Crash record | access violation (0xC0000005) in the page process; GPU process never crashed; memory flat; no dump file, nothing in the Windows log |
| One audio system removed at a time (5 of 7 tried: level meter, its connection, engine worklet, compressor, reverb) | still "crashed" every time, always when the time limit ran out |
| Empty page, no game, 12 s limit | "crashed" in 2 of 3 runs, same code |
| Same empty page, no limit | alive |
| Full audio test ×3 and Bridge test ×2, no limit | no crash |
| 20-minute session, no limit | no crash |

**20-minute session** (over 200 restarts, 58 level changes, 76 crashes, 19 menu visits), minute 2 → minute 19:
game memory 66 → 65 MB, page 262 → 277 MB (highest 286), GPU process 303 → 319 MB (highest 330), shaders 27 → 27, no page errors. No leak seen.

## 2. Freezes
Every frame over 50 ms in one full ride per level, before the fixes (seconds after the ride starts):

| Level | When | Length | Cause |
|---|---|---|---|
| 1 | 0.5 s, 0.8 s | 317, 434 ms | five shaders compiling at once while the big sky picture uploads |
| 1 | 1.3–1.6 s (4 frames) | 50–100 ms | track building; also garbage collection (1.5 s) and a shader compile (1.6 s) |
| 1 | 7.7 s | 100 ms | browser compiles a shader for the cash counter's first "pop" |
| 3 | 0 s | 800 ms | RIDE pressed: the level is built, and shaders are compiled again |
| 3 | 0.8 s | 334 ms | shader compile |
| 3 | 1.9 s | 50 ms | track building |
| 3 | 9.2 s | 67 ms | shader compile: cash counter |
| 3 | 20.4 s | 67 ms | shader compile: shadow of the fixed obstacles |
| 3 | 23.8 s | 67 ms | garbage collection |
| 3 | 46, 53, 91 s | 50–51 ms | no single cause; just over the limit |
| 7 | 1.3 s | 300 ms | shader compile |
| 7 | 2.0 s | 50 ms | track building |
| 7 | 8.7, 8.9 s | 84, 53 ms | shader compile: cash counter |
| 7 | 23.8 s | 67 ms | garbage collection |
| 7 | 69 s | 50 ms | no single cause; just over the limit |

Audio decoding ran in the background and caused none of them.

**Fixed:** shaders are kept between levels; late shaders compile one at a time; the big sky uploads in strips; the cloud picture is
decoded off the main thread; track building works in small steps after the shaders; the obstacle shadow shader is
ready before the ride; the cash counter pops once while the bike stands still; the pipe's shaders compile in a menu.

First 15 seconds of a ride, average of 3 runs on each build:

| Level | Frozen time before | after | Longest frame before | after |
|---|---|---|---|---|
| 1 | 1,345 ms | 768 ms (−43%) | 334 ms | 178 ms |
| 3 | 1,012 ms | 1,084 ms (no gain) | 528 ms | 550 ms |
| 7 | 1,527 ms | 949 ms (−38%) | 1,034 ms | 588 ms |

**Left:** a pause of about 0.5 s when RIDE is pressed on another level (building it), about 0.2 s right after it while the bike
stands still, and one garbage collection of about 70 ms some 20 s into a ride. Single runs vary a lot on this laptop.

One more bug found and fixed: if the first frame came late, the game clock could start behind and stand still for a moment.

## 3. Analytics
Whole sessions under a non-local host name (Bridge stays silent on localhost); every outside request logged and blocked.

| Build and platform | Outside requests | Analytics |
|---|---|---|
| YouTube (stand-in for YouTube's SDK) | none | none |
| CrazyGames | their own SDK script only | none |
| Any other site | none | none |
| Playgama | Playgama's SDK script, server time | allowed: our load times |
| Control: Package A build, any other site | 3 | sent, so the test can see them |

On Playgama's own platform Bridge also sends its own session events. It has no setting to turn those off there.
Side effect: with analytics off elsewhere, Playgama gets no Bridge session numbers from its other partner sites.

## 4. Best times on levels 1–4
Reset once when an old save loads. Medals, cash, stunt scores and unlocks stay; levels 5–10 are untouched. The next finish sets a new time.

## 5. Tests
| Test | Result |
|---|---|
| m8_test (ads, rewards, power-ups) | 45/45; it never finished before |
| bridge_test | 89/89 |
| qa_submission | 29/29, 2 warnings (3 files over 512 KiB; ready in 6.0 s with other tests running, 3.4 s alone) |
| audio_smoke | 17/17 |
| input_test | 15/15 (run alone) |
| stunt_test | 10/10 |
| respawn_check | every checkpoint |
| crazygames_test basic / text / physics | 29 / 23 / 3, all pass (run alone) |
| network_log (new) | all pass |

Not run: the CrazyGames "full launch" test.

## 6. Phone numbers on screen
Add `?loadreport` to the address: average FPS, lowest FPS, frames over 50 ms, longest frame and load time of the current ride.
It is not in the player-test build, which was made before it.

## Size and load time
First load 1,705.0 KiB (limit 1,705). Time to ready: 3.4 s before and after (median of 5).
