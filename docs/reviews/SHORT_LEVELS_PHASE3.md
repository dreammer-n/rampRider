# Short levels, Phase 3: levels 6–20, and a close camera

2026-12-25, branch `work/short-levels`, not committed. The game now has all 20 short levels.

**To ride them:** in `game/`, run `npm run dev` and open the address it prints. Add `?level=14` for one level.

## Pictures (portrait phone)

![](img/short3/levels_6.jpg)
![](img/short3/levels_8.jpg)
![](img/short3/levels_10.jpg)
![](img/short3/levels_12.jpg)
![](img/short3/levels_14.jpg)
![](img/short3/levels_16.jpg)
![](img/short3/levels_18.jpg)
![](img/short3/levels_20.jpg)

## The levels

| Level | Road | Obstacle | Clean run | Gold / silver / bronze |
|---|---|---|---|---|
| 6 Pop Goes the Helix | Helix down | Pop-up pillars | 45.4 s | 47.5 / 52.5 / 61.5 |
| 7 Fork Rush | Split road | Gates that shut completely | 55.6 s | 58 / 64 / 75.5 |
| 8 Wall Riders | Wall ride | Double hammers | 46.4 s | 48.5 / 53.5 / 63 |
| 9 Timber Coaster | Roller-coaster | Drums | 55.2 s | 57.5 / 63.5 / 74.5 |
| 10 Cliff Dive | Extreme descent, mega jump | Bouncing balls | 52.4 s | 54.5 / 60.5 / 71 |
| 11 Zigzag Zap | Banked zigzag | Crossbars | 52.5 s | 55 / 60.5 / 71 |
| 12 Tunnel Vision | Curved tunnel | Pop-up pillars | 57.5 s | 60 / 66.5 / 78 |
| 13 Twister | Twisted bridge | Side-wind fans | 47.1 s | 49.5 / 54.5 / 64 |
| 14 Sky Knot | Intertwined road | Sliding walls | 45.5 s | 47.5 / 52.5 / 61.5 |
| 15 Roll Over | Rotating bridge | Hammers | 61.0 s | 63.5 / 70.5 / 82.5 |
| 16 Tilt Town | Floating platforms | Tilting platforms | 57.2 s | 60 / 66 / 77.5 |
| 17 Sharp Edges | Angular road | Gates, crossbars | 74.0 s | 77 / 85.5 / 100 |
| 18 Drum Tower | Spiral climb | Drums, balls | 57.1 s | 59.5 / 66 / 77.5 |
| 19 Now You See It | Waves | Disappearing platforms | 55.3 s | 58 / 64 / 75 |
| 20 Grand Finale | Best of everything | Best of everything | 72.3 s | 75.5 / 83.5 / 98 |

All 20 levels together are 17.4 minutes of clean riding.

- **Clean runs:** the test rider finishes all 20 levels without a crash or a fall. All are inside your time ranges except level 4 (45.6 s, limit 45).
- **First thrill:** within 5 seconds everywhere except level 5 (5.1 s). The longest stretch without one is 7.7 s (level 20).
- **Checkpoints:** at most 15 s apart.
- **Safe line:** every moving obstacle leaves one at every timing checked (16 for regular ones, 64 for irregular ones). At gates it can mean braking.
- **Shifted timings:** I also rode levels 3, 4, 6–12 and 14–20 with the obstacles started at 9 different moments. The test rider was hit or fell in 6 of 144 rides (levels 3, 7, 8, 17 and 18), after I slowed the hammers.

## Obstacles, rebuilt after your sheet

![](img/short3/obstacles.jpg)

New road materials: dirt, ice and a rainbow road that only level 20 has.

## Help from the road (new, please try it)

Simulated riders kept falling off long bends and into the hole of split roads. Two small helps now work on the ground:
- A bike that drifts onto the coloured edge blocks is eased back in.
- At a split road the bike is eased into the lane it is heading for.

Riding off at an angle still ends in a fall, and it never adds speed. It is one line in `game/src/main.ts` to remove. It also works on levels 1–5.

## Close camera

![](img/short3/camera_close.jpg)

First picture: the normal camera. The others: the new one. The camera button (or C) goes near, far, close. The choice is now remembered, and it is in Settings too. The normal camera stays the default. In a backflip or a loop the camera never comes nearer than 3.3 m.

## Simulated riders

Four rides each, stopped after 150 s. They only learn a little, so use this to compare levels, not to predict real players.

| Level | Average: finished | Fails per run | Casual: finished | Fails per run |
|---|---|---|---|---|
| 6 | 4 of 4 | 2.3 | 4 of 4 | 5.3 |
| 7 | 4 of 4 | 1.0 | 2 of 4 | 8.0 |
| 8 | 4 of 4 | 3.0 | 2 of 4 | 7.0 |
| 9 | 4 of 4 | 2.0 | 3 of 4 | 7.5 |
| 10 | 4 of 4 | 1.8 | 2 of 4 | 10.0 |
| 11 | 4 of 4 | 1.3 | 4 of 4 | 6.0 |
| 12 | 4 of 4 | 2.3 | 2 of 4 | 6.3 |
| 13 | 4 of 4 | 0.0 | 4 of 4 | 2.5 |
| 14 | 4 of 4 | 1.0 | 4 of 4 | 7.8 |
| 15 | 4 of 4 | 1.3 | 1 of 4 | 9.3 |
| 16 | 4 of 4 | 0.0 | 4 of 4 | 2.3 |
| 17 | 4 of 4 | 3.0 | 0 of 4 | 9.5 |
| 18 | 4 of 4 | 1.5 | 4 of 4 | 4.3 |
| 19 | 4 of 4 | 2.3 | 4 of 4 | 3.3 |
| 20 | 4 of 4 | 0.8 | 1 of 4 | 7.5 |

- **Too easy for their place:** 13 and 16. The average rider gets gold every time.
- **Mega jumps stop casual riders.** On levels 7, 10, 15, 17 and 20 the bike tips over if you only hold GAS; you must lean it. That follows your rule of no self-levelling, but 10 of the 19 unfinished casual rides ended at one of these jumps.
- Levels 1–5, checked again with 3 rides each: the average rider finishes all. A casual rider finished level 3 in 1 of 3 rides, and the other four levels every time.

## Cash

Clean runs, without medal cash. **Nothing changed yet:** the lower stunt cash is still only a proposal.

| | Cash for all 20 levels | Per minute |
|---|---|---|
| Now | $1,813 | $104 |
| With the proposal ($1 per 300 stunt points, $3 per Perfect) | about $1,156 | about $67 |
| What you approved in Phase 1 | | $66 |

## Performance

| | Old long levels | New levels |
|---|---|---|
| Frame time | 12.0–14.0 ms | 10.8–13.2 ms |
| Draw calls, average | 72–98 | 57–96 |
| Median FPS, desktop | 40 | 34–41 |
| Median FPS, phone profile, portrait | 36–40 | 36–45 |
| Median FPS, phone profile, landscape | 36–41 | 30–44 |

- The lowest new numbers (34 and 30) are level 20, measured last. When I alternated old and new levels, level 20 drew as many frames as the old ones, so I put it down to the laptop slowing down.
- Dips remain: the slowest 5% on the phone profile is 9–23 fps (old levels: 6–34).
- First load: 1,709 KiB (limit 1,750).
- FPS was measured on old levels 1 and 7 and new levels 1, 3, 13, 15 and 20; frame time on every new level.

## Fixed on the way

- **A crack between disappearing platforms:** on the exact middle line the wheels fell through, even with both platforms in place.
- **Rings** had washed out to pink and white. They are orange now, and green once passed.
- **The ads test** could fail on a busy computer because it pressed keys before the ad had opened. It waits now.

## Tests

All pass: rewards 45, ads and saves 89, menu flow 23, input 18 (3 new for the camera), stunts, submission 29 (known warnings only), and every checkpoint respawn on all 20 levels. The YouTube and CrazyGames runs sent no analytics. Stunts, respawns and the network run were done just before the camera was added.

## Not tested

- A real phone, and any human rider.
- The new sounds (dirt, ice, rainbow road) by ear.

## Update, 2026-12-25: wheel landings always ride on
A wheel on the road first keeps riding at any angle; landing on the rider's head or chest still crashes. This settles the
mega jump problem above: with only GAS held, the big jumps on levels 7, 10, 15, 17 and 20 now ride away.

![Nose-first, sideways and tail-first landings](img/short3/wheel_landings.jpg)

| | Before | After |
|---|---|---|
| Casual simulated riders finishing (13 levels, 4 rides each) | 34 of 52 | 47 of 52 |
| Crashes in those rides | 198 | 62 |
| of which landing angle | 99 | 0 |
| Obstacle crashes | 61 | 56 |

- 384 test landings (all pitches, four rolls, two headings, two speeds): 296 rode on, 60 landed on the rider and crashed,
  28 had wheel and rider within 15 cm of each other (not judged), 0 wrong. Run `node scripts/landing_test.mjs`.
- Clean runs on all 20 levels never trigger it, so medal times stay valid.
