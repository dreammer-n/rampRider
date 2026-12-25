# Short levels, Phase 2: levels 1–5

2026-12-25, branch `work/short-levels`, not committed. Until Phase 3 the game on this branch has only these five levels. The ten long ones are in git (`work/package-a`).

**To ride them:** in `game/`, run `npm run dev` and open the address it prints. Add `?level=3` for one level, or `?level=piece-gate` for the new gate.

## Pictures (portrait phone)

![](img/short2/riding_1.jpg)
![](img/short2/riding_2.jpg)
![](img/short2/riding_3.jpg)

## The levels

| Level | What is new in it | Clean run | Gold / silver / bronze | Checkpoints at most |
|---|---|---|---|---|
| 1 First Waves | Waves, rings, wooden boards, turbo road, one mega jump | 44.7 s | 47 / 51.5 / 60.5 | 12.9 s apart |
| 2 Snake Dip | S-curves, U-dips, cones, metal plates | 38.1 s | 40 / 44 / 51.5 | 11.0 s |
| 3 Sky Loops | Four loops, sliding walls (irregular from the third stretch) | 40.2 s | 42 / 46.5 / 54.5 | 13.1 s |
| 4 Bounce House | Pipes, bouncing balls, trampolines, super trampoline over a gap | 45.6 s | 47.5 / 52.5 / 62 | 12.4 s |
| 5 Lift Off | Floating islands, glass road, lift fans | 38.8 s | 40.5 / 45 / 52.5 | 11.1 s |

- The first thrill comes after 3–5 s. The longest stretch without one is 7.2 s (level 2).
- Levels 1 and 4 can take up to half a second longer than your 45 s limit.
- Every moving obstacle leaves a safe line at every timing tested (16 for regular ones, 64 for irregular ones).
- Every jump lands without a crash with GAS held, and with nothing pressed. Level 1's first ramp landed Perfect in 6 of 6 first launches with real key and touch input.

## Your two requests

**Gate shuts completely.** Five lamps count down, the last turns yellow, then the doors meet. It is ready on the piece track and first appears in level 7. The sliding walls in level 3 are a different obstacle: one panel that always leaves half the road open.

![](img/short2/gate.jpg)

**Less predictable obstacles.** Walls, gates, hammers, drums, balls, crossbars, pillars, side fans and tilting platforms have an irregular form: waits of different length, and feints on walls and gates. The warning always lasts the same, and every run of a level has the same pattern, so it can be learned. The first meeting is always regular.

**Road types and materials.** Wooden boards, metal plates, glass over the clouds and turbo road, each with its own look and rolling sound. Turbo pads in a row play a rising scale. Trampolines are a new piece. Towers and balloons in the level's colours fill the sky.

## Simulated riders

They never learn, so use this to compare levels, not to predict real players.

| Level | Average rider | Casual rider |
|---|---|---|
| 1 | 4 of 4 finish, 45–46 s | 4 of 4, 60–83 s |
| 2 | 6 of 6, 39–41 s | 6 of 6, 50–65 s |
| 3 | 4 of 4, 54–68 s | 4 of 4, 60–103 s |
| 4 | 4 of 4, 47–52 s | 4 of 4, 48–71 s |
| 5 | 4 of 4, 40–43 s | 4 of 4, 40–57 s |

- The average rider already gets gold on levels 1 and 2. On short levels, 4–5% is only about 2 seconds, so gold may be too easy there.
- Level 3 is the hardest, mostly because of the sliding walls. Level 5 is easier than 3 and 4.

## Cash: higher than you approved

Clean runs, without medal cash:

| Level | Finish | Bills | Stunts | Total | Per minute |
|---|---|---|---|---|---|
| 1 | $25 | $15 | $50 | $90 | $121 |
| 2 | $25 | $14 | $30 | $69 | $109 |
| 3 | $25 | $15 | $34 | $74 | $110 |
| 4 | $25 | $14 | $53 | $92 | $121 |
| 5 | $25 | $15 | $55 | $95 | $147 |
| **All** | | | | **$420** | **$122** |

The estimate you approved was $80 a minute for levels 1–5. Finish, bills and medals are as approved. Stunt cash is about three times my estimate, because the new levels have many more rings and jumps.

**Proposal, not applied:** stunts pay $1 per 300 points instead of 100, and a Perfect landing $3 instead of $5. That gives about $82 a minute. The first $200 item would take 3 gold runs, as approved; it takes 2 now.

## Performance

Same laptop, same hour, real-time rides. The laptop was slower than on 23 December for both builds, so compare only within this table.

| Median FPS | Old level 1 | Old level 3 | New 1 | New 2 | New 3 | New 4 | New 5 |
|---|---|---|---|---|---|---|---|
| Desktop 1080p | 41 | 40 | 44 | 44 | 41 | 41 | 41 |
| Phone profile, portrait | 41 | 40 | 48 | 48 | 44 | 44 | 41 |
| Phone profile, landscape | 41 | 38 | 49 | 48 | 41 | 44 | 41 |
| Most draw calls | 87 | 111 | 72 | 74 | 88 | 78 | 83 |

- First load: 1,703 KiB (limit 1,750).
- Dips remain: the slowest 5% on the phone profile is 10–38 fps (old levels: 17–26).
- Measured before the last small changes to levels 2–4 (a wider S-curve and three checkpoints).

## Fixed on the way

- The two lanes of a loop overlapped at the bottom, so the bike hit the other lane's edge.
- A loop could add speed from nothing.
- Riders a few degrees off line at take-off landed 10 m beside the road. If the steering is left alone, the flight now turns gently back to the road.
- Every healthy save was marked "repaired" on load. Nothing was lost.

## Tests

All pass on the new levels: rewards 45, ads and saves 89, menu flow 23, input 15, stunts 10, submission 29 (2 known warnings), and every checkpoint respawn. The YouTube and CrazyGames runs made no outside requests. `m5_flow` had been out of date since before this round and is fixed.

## Saves

Old saves lose all level records: times, medals, stunt scores and unlocked levels. Every level is new, so an old medal would mean nothing. Cash, items, power-ups, settings and daily rewards stay.

## Not tested

- A real phone, and any human rider.
- The new sounds by ear. The code runs without errors, but someone should listen to the road materials and the turbo scale.
