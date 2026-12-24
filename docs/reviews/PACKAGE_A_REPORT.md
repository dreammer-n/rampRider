# Package A: before and after

2026-12-23. "Before" is the v1.0.6 build, "after" is the build in `playtest/dist`. Tested on one laptop (i5-4300U, Intel HD Graphics). **No real players and no real phone.** The player models are simulations: use them to compare builds, not to predict real people.

## Measures from the plan
| Item | Measure | Before | After |
|---|---|---|---|
| 1 | Hold GAS, never steer: clears the first ramp | 0, crashed every time | 10 of 10 (5 desktop, 5 portrait touch) |
| 1 | Level 1 mega ramp with no input, or GAS held | Crash | Lands GOOD |
| 1 | Stunt test | 10/10 | 10/10 |
| 2 | Average rider finishes levels 1 / 2 / 3 / 4 | 4/4, 4/4, 0/4, 2/4 | 6/6, 6/6, 6/6, 6/6 |
| 2 | Casual rider finishes levels 1 / 2 / 3 / 4 | 4/4, 0/4, 0/4, 0/4 | 6/6, 6/6, 4/6, 2/6 |
| 3 | Crash to riding with GAS, no ads available | 1.27 s | 1.29 s |
| 3 | Crash to riding with GAS, rewarded ads available | 4.07 s | 1.23 s |
| 3 | Restart to riding | No quick restart | 0.65 s keys, 0.71 s touch, including the 0.5 s hold |
| 4 | Finishes followed by another ride | Not measured | Needs real players |
| 5 | Gold compared with a clean run | 6% too fast to 30% too slow | 4.0–4.8% above on every level |

### The two player models
The rows for item 2 use a model that learns from a failure and looks further ahead. I wrote it during this round because the Phase 1 model never learns and weaves across the road. The stricter Phase 1 model still fails often:

| Phase 1 model | Level 1 | Level 2 | Level 3 | Level 4 |
|---|---|---|---|---|
| Average, before | 11/12 | 0/12 | 0/4 | 0/4 |
| Average, after | 6/6 | 2/6 | 0/5 | 0/5 |
| Casual, before | 0/4 | 0/4 | 0/4 | 0/4 |
| Casual, after | 1/6 | 0/6 | 0/6 | not run |

So the target "average finishes 1–4, casual finishes 1" is met with the learning model only. Real players have to settle it.

## Medal times
| Level | Clean run | Gold before | Gold | Silver | Bronze |
|---|---|---|---|---|---|
| 1 | 59.2 | 63 | 62 | 68.5 | 80 |
| 2 | 70.6 | 76 | 73.5 | 81.5 | 95.5 |
| 3 | 110.4 | 108 | 115 | 127 | 149 |
| 4 | 89.5* | 106 | 93.5 | 103 | 121 |
| 5 | 102.4* | 112 | 106.5 | 118 | 138.5 |
| 6 | 112.3 | 115 | 117 | 129.5 | 152 |
| 7 | 134.3 | 141.5 | 140 | 154.5 | 181.5 |
| 8 | 126.1* | 130.5 | 131.5 | 145 | 170.5 |
| 9 | 107.2 | 139 | 112 | 123.5 | 145 |
| 10 | 140.3* | 173 | 146 | 161.5 | 189.5 |

\* The test rider crashed or fell (levels 5, 8, 10: moving obstacles), so the time lost is subtracted. These four golds are estimates. All 10 levels finish in the validator. Medals already earned are kept; so are old best times on levels 1–4, although those tracks changed.

## Medal bonus: runs to the first three items
Cheapest item: $200. Cash from the learning model's level 1 runs, replaying only level 1:

| | First item | Second | Third |
|---|---|---|---|
| Average, medal paid once (now) | 1–2 runs | 3 | 5 |
| Casual, medal paid once (now) | 2–3 runs | 4 | 6 |

The first item never takes more than 3 runs, so no fix is needed. Moving on to new levels is faster still, because each pays its own medal.

## Performance
**Cause: the graphics chip, not the code.** Level 7, desktop, 1280×720:

| Per frame | Before | After |
|---|---|---|
| Average FPS | 50.7 | 53.8 |
| GPU, typical / slowest 5% | 13.0 / 16.3 ms | 10.9 / 11.9 ms |
| CPU total | 6.0 ms | 6.7 ms |
| of which physics | 0.8 ms | 0.7 ms |
| of which sending draw calls | 3.3 ms | 4.5 ms |
| Draw calls | 106 | 103 |

Fixed: automatic quality uses a 1024 shadow map instead of 2048 (0.17% of pixels change), the sky is drawn last, the road no longer casts a shadow, and three cloud layers became one (at most 0.001% of pixels change).

Not fixed: the HUD over the 3D view costs about 4 fps on this laptop. No single style is responsible. Turning off edge smoothing would reach 60 fps but looks jagged, so I rejected it.

### FPS per level, average / minimum
| Level | Desktop before | Desktop after | Phone profile before | Phone profile after |
|---|---|---|---|---|
| 1 | 52 / 12 | 60 / 30 | 40 / 8 | 44 / 12 |
| 2 | 52 / 10 | 58 / 30 | 44 / 6 | 45 / 10 |
| 3 | 54 / 13 | 57 / 15 | 36 / 6 | 37 / 6 |
| 4 | 55 / 13 | 56 / 15 | 39 / 9 | 40 / 8 |
| 5 | 55 / 12 | 56 / 15 | 35 / 6 | 39 / 7 |
| 6 | 55 / 10 | 58 / 29 | 37 / 6 | 38 / 6 |
| 7 | 54 / 10 | 55 / 20 | 32 / 5 | 36 / 7 |
| 8 | 53 / 12 | 55 / 15 | 34 / 5 | 33 / 7 |
| 9 | 56 / 9 | 57 / 30 | 38 / 8 | 40 / 8 |
| 10 | 54 / 14 | 55 / 15 | 34 / 6 | 35 / 7 |

Phone profile: portrait, CPU slowed 4×. Landscape: level 1 40 / 7 → 38 / 7, level 10 33 / 7 → 30 / 7. That small drop is within run-to-run variation (about 3 fps), but it is not a gain.

## First load
1,705 KiB → **1,704 KiB**. The new code added about 1.5 KiB; the small placeholder cloud image was compressed a little more to make room.

## Other tests on the final build
| Test | Result |
|---|---|
| Retry, revive and medal rules (new) | 14/14 |
| Input | 15/15 run alone (13/15 beside another test, when it pressed keys before loading had finished) |
| Platform bridge and ads | 80/81 (74/81 on the old build in the same setup); the one failure is an outdated check that also fails on the old build |
| Submission checks | 28/29, same as before; the one failure is an outdated check |
| Audio | 14/16 in Brave; both failures are outdated checks |
| Respawn, levels 1–4 | All checkpoints pass |
| Older shop and rewards test (`m8_test`) | Not run; it was already out of date |

## Known issues
1. **Browser page crashes in tests: a false alarm (corrected later on 2026-12-23).** The game was not crashing. The time limit used to run the tests killed the browser's processes, and Chrome reports that as a page crash. An empty page with no game does the same. Without the limit, the full audio test (3 runs) and the bridge test (2 runs) finish with no crash.
2. **Level 3's last mega ramp** traps some casual riders. The bike levels itself on level 1's mega ramp only, as approved.
3. **Backflips on level 1's mega ramp** still crash if BRAKE is released early (1.6 s or less).
4. **Frame drops remain,** and nothing here has been measured on a real phone.

Screenshots: `img/after_level_1.jpg` to `after_level_4.jpg` and `img/after_results.jpg`; the "before" shots are `img/level_1.jpg` and so on.
