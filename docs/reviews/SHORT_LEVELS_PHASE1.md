# Short levels, Phase 1: the pieces

2026-12-25, branch `work/short-levels`, not committed. The pieces exist only on a dev test track; the 10 current levels and the player build don't use them.

18 roads and 12 obstacles are built, each in an easy and a hard form. All of them can be ridden to the end.

## How to ride them

In `game/`: `npm run dev`, then open the address it prints with one of these added:

- `?level=pieces`: everything in a row, 18 km, about 8 minutes
- `?level=piece-loop`: one piece, easy then hard. Add `-easy` or `-hard` for one form only

Names: `waves scurve udip loop pipe platforms helix split wallride coaster descent zigzag tunnel twisted intertwined rocker angular climb` and `cones slider ball liftfan pillar gate hammers drum crossbar sidefan tilter tile`.

## Pictures (hard forms)

![](img/pieces/overview_1.jpg)
![](img/pieces/overview_2.jpg)
![](img/pieces/overview_3.jpg)

Portrait phone view while riding:

![](img/pieces/riding_1.jpg)
![](img/pieces/riding_2.jpg)
![](img/pieces/riding_3.jpg)

## Difficulty and cost

Pass = the rider got past the piece without a crash or a fall. 12 rides per rider and form, with random obstacle timing. "Average" and "casual" are simulated players with slow reactions, shaky aim and missed warnings. They never learn, so use the numbers to compare pieces, not to predict real players. The rating counts the average rider twice and the casual rider once.

Cost is what the hard form adds to a plain road in the same view.

### Roads

| Piece | Levels | Easy form: average / casual | Hard form: average / casual | Rating, easy → hard | Triangles | Draw calls |
|---|---|---|---|---|---|---|
| Waves | 1, 19 | 100% / 67% | 42% / 25% | Easy → Hard | +12k | 0 |
| S-curve | 2 | 100% / 75% | 83% / 58% | Easy → Medium | +17k | +1 |
| U-dip | 2 | 100% / 67% | 83% / 0% | Easy → Hard | +5k | +1 |
| Loop | 3 | 100% / 83% | 100% / 100% | Easy → Very easy | +11k | +1 |
| Closed pipe | 4 | 100% / 100% | 100% / 100% | Very easy → Very easy | +15k | +1 |
| Floating platforms | 5, 16 | 100% / 100% | 100% / 75% | Very easy → Easy | +1k | 0 |
| Helix down | 6 | 67% / 17% | 83% / 0% | Hard → Hard | +64k | +1 |
| Split road | 7 | 100% / 0% | 67% / 0% | Medium → Hard | +4k | 0 |
| Wall ride | 8 | 100% / 33% | 100% / 17% | Medium → Medium | +10k | −1 |
| Roller-coaster | 9 | 83% / 8% | 42% / 0% | Hard → Very hard | +25k | +2 |
| Extreme descent | 10 | 67% / 33% | 25% / 8% | Hard → Very hard | +11k | +1 |
| Banked zigzag | 11 | 75% / 17% | 33% / 8% | Hard → Very hard | +43k | +2 |
| Curved tunnel | 12 | 100% / 100% | 100% / 42% | Very easy → Easy | +21k | +1 |
| Twisted bridge | 13 | 100% / 67% | 100% / 42% | Easy → Easy | +20k | 0 |
| Intertwined road | 14 | 75% / 0% | 67% / 8% | Hard → Hard | +70k | +1 |
| Rotating bridge | 15 | 100% / 67% | 92% / 25% | Easy → Medium | +41k | −2 |
| Angular road | 17 | 50% / 42% | 25% / 8% | Hard → Very hard | +57k | +3 |
| Spiral climb | 18 | 100% / 42% | 100% / 25% | Easy → Medium | +49k | +1 |

### Obstacles

| Piece | Levels | Easy form: average / casual | Hard form: average / casual | Rating, easy → hard | Triangles | Draw calls |
|---|---|---|---|---|---|---|
| Cones | 2 | 100% / 100% | 100% / 100% | Very easy → Very easy | +20k | −3 |
| Sliding walls | 3, 14 | 92% / 67% | 50% / 17% | Easy → Hard | +29k | +3 |
| Bouncing balls | 4, 10, 18 | 100% / 100% | 100% / 100% | Very easy → Very easy | +37k | −2 |
| Lift fan | 5 | 100% / 33% | 100% / 8% | Medium → Medium | +30k | +1 |
| Pop-up pillars | 6, 12 | 100% / 67% | 58% / 42% | Easy → Hard | +29k | +3 |
| Gates | 7, 17 | 100% / 83% | 100% / 8% | Easy → Medium | +29k | −1 |
| Double hammers | 8, 15 | 100% / 42% | 83% / 25% | Easy → Medium | +39k | +1 |
| Drums | 9, 18 | 100% / 42% | 92% / 8% | Easy → Medium | +34k | +1 |
| Crossbars | 11, 17 | 92% / 58% | 83% / 17% | Easy → Medium | +32k | −1 |
| Side-wind fans | 13 | 100% / 100% | 100% / 100% | Very easy → Very easy | +32k | +1 |
| Tilting platforms | 16 | 100% / 100% | 100% / 92% | Very easy → Very easy | +31k | −2 |
| Disappearing platforms | 19 | 92% / 67% | 75% / 67% | Easy → Medium | +19k | −2 |


**Frame time:** every piece takes 10.5–13.4 ms per frame on the test laptop (1280 × 720, graphics chip included). Plain road takes 12.7 ms, so the differences are measuring noise. Today's levels 1, 3, 7 and 10 take 12.5–16.8 ms, with 69–98 draw calls against 46–52 here. Finished levels will add scenery and combine pieces, so this must be measured again per level.

**Download:** the machines are one separate file of 28 KB (11 KB zipped) that level 1 never loads.

## What the numbers say

- **Long bends are the hard part, not the machines.** Casual riders drift off the edge. Edge blocks are now twice as high in bends. That took the average rider on the hard helix from 0% to 83%, and on the hard intertwined road from 0% to 67%.
- **Angular road, zigzag, extreme descent and roller-coaster are still very hard in their hard form.** The angular road is hard even in its easy form (50% average). In levels 9–11 and 17 I would start with something gentler than these hard forms.
- **Cones, balls, side fans and tilting platforms barely threaten anyone alone.** They need to be combined with bends or narrower road.
- **The drum can catch even the ideal rider** (75–83%). It needs a longer look-ahead or slower rolling before it goes into level 9.
- **Loop, wall ride and twisted bridge** hold at every speed tested, 12 m/s to flat out.

## Rules checked

| Your rule | Result |
|---|---|
| Balls bump, crash only on a hard hit | At 10 m/s: 20 touches, 0 crashes. At 45 m/s: 8 touches, 6 crashes |
| Fans push, never crash | Up to 3.9 m sideways with hands off, 0 crashes in 40 rides |
| Always a clean line | Found for every crash machine and the disappearing tiles, at all 16 arrival times. Only the hard crossbars need slowing down (to 70%) |
| Warning before platforms tip or drop | Lamps flash on tilting platforms; tiles shake and turn red |
| Shared shapes | One U-dip and one helix serve every place that needs them |
| Hazard stripes only where dangerous | Before gaps, on the split's inner edges and on machine parts |

## Good to know

- **There was no loop or wall ride to reuse.** The game never had them, so both are new.
- **The loop steers for the rider.** It holds the bike near the centre line and helps it uphill. Without this, a small steering error threw it off.
- **Bends are sized for 36 m/s**, so faster riders must brake. At full speed the shapes became too big to look like your designs.
- **Cones still have the old model.** New visuals for the old obstacles come in Phase 3.

## Cash: proposal, nothing changed

Clean runs of the current levels, without medal cash:

| Level | Clean time | Finish | Bills | Stunts | Total | Per minute |
|---|---|---|---|---|---|---|
| 1 | 59 s | $50 | $25 | $31 | $106 | $107 |
| 2 | 70 s | $50 | $25 | $33 | $108 | $92 |
| 3 | 110 s | $50 | $30 | $34 | $114 | $62 |
| 4 | 90 s | $50 | $30 | $30 | $110 | $74 |
| 5 | 102 s | $50 | $25 | $35 | $110 | $64 |
| 6 | 112 s | $50 | $28 | $52 | $130 | $69 |
| 7 | 134 s | $50 | $30 | $44 | $124 | $55 |
| 8 | 126 s | $50 | $29 | $26 | $105 | $50 |
| 9 | 107 s | $50 | $30 | $32 | $112 | $63 |
| 10 | 140 s | $50 | $30 | $53 | $133 | $57 |
| **All** | **17.5 min** | | | | **$1,152** | **$66** |

(The test rider crashed on levels 5, 8 and 10; for those, time is without the crash and cash is as earned.)

20 levels at the middle of your time ranges take 17.6 minutes, almost the same. So **halve everything paid per level**:

| | Now | Proposed |
|---|---|---|
| Finish | $50 | $25 |
| Bills on the track | 30 × $1 | 15 × $1 |
| Medals (bronze / silver / gold, once each) | $20 / $40 / $80 | $10 / $20 / $40 |
| Stunts, perfect landings | $1 per 100 points, $5 | no change |

| New levels | Clean time | Finish | Bills | Stunts (estimate) | Total | Per minute |
|---|---|---|---|---|---|---|
| 1–5 | 40 s | $25 | $14 | $14 | $53 | $80 |
| 6–14 | 52 s | $25 | $14 | $18 | $57 | $66 |
| 15–20 | 65 s | $25 | $14 | $23 | $62 | $57 |
| **All 20** | **17.6 min** | | | | **$1,150** | **$65** |

- All gold medals together stay at $800.
- The cheapest item ($200) takes 3 runs with gold, or 4 with bronze. That is 2–3 minutes of riding.
- Stunt cash is an estimate at today's rate per minute. Loops and pipes may have fewer jumps, so I'd measure it on levels 1–5 before fixing the values.

## Regression checks on the player build

- First load 1,709 KiB (was 1,705; limit 1,750). It contains no piece code.
- All 10 current levels finish. Clean times are within 0.7 s of the committed version.
- Stunts 10/10, input 15/15, ads 89/89, rewards 45/45, network log clean, submission 29/29 with its two known warnings (three files over 512 KiB, start-up over 5 s).
- The player-test build is unchanged.

## Not done

- No real phone, and no slowed-down phone profile for the pieces.
- No human has ridden them.
- On the 18 km ride the test rider fell once on the hard loop. I couldn't repeat it in 14 more rides.
- I took the difficulty numbers before the last ball change, which only makes balls gentler.
