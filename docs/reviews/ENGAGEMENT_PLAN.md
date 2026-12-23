# Engagement plan for 30+ minute sessions (Phase 2)

2026-12-23. **Status after the owner's review (2026-12-23): Package A is approved and built. Package B is approved in principle at the cash values below, not started. Package C will be decided after tests with real players.** Results of Package A: `PACKAGE_A_REPORT.md`. Based on `PLAYTEST_2026-12-23.md`.

## The plan in short
Average play time is held back by two different problems, so the order matters:
1. **New players leave early.** They crash on the first ramp and stall on levels 1–4. Extra content can't help someone who left in minute one.
2. **Players who stay run out of reasons to ride.** All 10 levels take about 18 minutes ridden cleanly, and then only medal times remain.

**Recommendation: approve Package A first, then B, then C.** A keeps new players, B gives every level a reason to be ridden again, and C adds new track.

| Package | Items | What it gives |
|---|---|---|
| **A. Keep them** | 1–5 | A fair start, quick retries, a clear next goal |
| **B. Bring them back to each level** | 6–9, plus 2–3 bonus levels from 10 | Challenges, stars that open bonus levels, your own ghost, bigger moments |
| **C. More to ride** | 10–12 | 10 new levels, a daily track, Crash Test mode |
| **Later** | 13–17 | Rider level, missions, Stunt Park, rivals, themes |

## What a 30-minute session could look like
This is a design target, not a forecast.

| Minutes | What the player does | What pulls them on |
|---|---|---|
| 0–3 | Clears level 1 | First jump works; first medal and cash |
| 3–6 | Buys a first item, rides level 2 | "NEXT ITEM $60 AWAY" on results |
| 6–15 | Levels 3–5 with some retries | Quick restart, "0.8 S FROM GOLD" |
| 15–22 | Returns to earlier levels for challenges | Stars toward the first bonus level |
| 22–28 | Bonus level, or today's track | Something new |
| 28+ | Crash Test, or beating their own ghost | Low-pressure fun to end on |

## Backlog, in priority order
Effort: **S** = small change to existing parts · **M** = a new system or screen · **L** = several systems, content and testing.

"Your OK" marks what touches handling, economy, ads or art direction beyond normal approval.

### Package A: keep them
| # | Item | Impact | Effort | Your OK |
|---|---|---|---|---|
| 1 | Safe first jumps | Very high | S | Handling |
| 2 | Gentler levels 1–4 | Very high | M | – |
| 3 | Fast retries | High | S | Ads |
| 4 | "One more try" results | High | S | – |
| 5 | Medal times that fit the bike | High | S | – |

**1. Safe first jumps**
- *Problem:* holding GAS on the first ramp crashes every new player who follows the hint.
- *Design:* while GAS has been held since before take-off, it doesn't flip the bike. Release and press again in the air to flip. BRAKE works the same way. On small ramps the bike also gently lines up with the landing when the player gives no input; big ramps keep full manual control, but level 1's mega ramp becomes survivable hands-off.
- *Note:* this changes the "no auto-level" decision for small ramps only.
- *Measure:* the "hold GAS, never steer" test must clear the first ramp 10 times out of 10. Flips must still work in the stunt test.

**2. Gentler levels 1–4**
- *Problem:* a 3.1 m wide road with open drops comes 7 s into level 1. Early gaps, step-ups and S-bends stop weaker players.
- *Design:* put a checkpoint before level 1's ribbon and widen it. Move one early checkpoint forward in levels 2–4. Add calm road after sky-drop landings. Fix the repeat falls at L2 and L4 checkpoint 1. Levels 8–10 stay hard.
- *Measure:* re-run the same player models: average finishes levels 1–4; casual finishes level 1.

**3. Fast retries**
- *Problem:* a full restart needs the pause menu, and the revive prompt blocks GAS for 4 s.
- *Design:* hold R, or hold the respawn icon, for 0.5 s to restart the level. A tap still returns to the checkpoint. Retries start on the first press of GAS, with no countdown. GAS closes the revive prompt. A hold-restart doesn't ask for an ad, because the player is mid-ride; RETRY on results stays as it is.
- *Measure:* crash to riding under 1.5 s, restart to riding under 1 s.

**4. "One more try" results**
- *Problem:* results show the next medal's time, but not how close you were or what you are saving for.
- *Design:* one line for the nearest goal ("0.8 S FROM GOLD") and one for the next affordable item ("$60 TO CORAL RIMS") as a coral paint line. During the ride, checkpoints show the gap to your best run. Always true numbers; no countdowns.
- *Measure:* share of results followed by another ride, in local playtests.

**5. Medal times that fit the bike**
- *Problem:* clean rides miss gold on level 3 by 7 s, but beat it on levels 9 and 10 by over 30 s.
- *Design:* after items 1–2, re-set all levels with one rule from clean rides. Medals already earned are kept.
- *Measure:* gold sits the same percentage above the clean time on every level.

### Package B: bring them back to each level
| # | Item | Impact | Effort | Your OK |
|---|---|---|---|---|
| 6 | Three challenges per level | Very high | M | Economy |
| 7 | Your own ghost | High | M | – |
| 8 | Bigger moments | Medium | S–M | – |
| 9 | Side routes and secrets | Medium | M | – |
| 10a | 2–3 bonus levels (moved here from item 10) | High | M | Approved |

**6. Three challenges per level**
- *Problem:* a finished level has only one reason to return: time.
- *Design:* each level gets one easy, one skilful and one playful goal. Level 1 example: finish without crashing · backflip off the mega ramp · fly through every ring. Goals can be done on separate runs. Each gives a star, as do medals (1–3), so a level holds up to 6. Stars open **bonus levels only**; they never block the main 10.
- *Unlocks (owner's change):* 2–3 bonus levels move here from item 10, so stars have something to open from the first day.
- *Fairness:* boosted runs don't count for challenges, matching the medal rule.
- *Measure:* rides per level after the first finish; share of challenges completed.

**7. Your own ghost**
- *Design:* a see-through rider replays your best run, with an off switch. Stored locally: roughly 12 KB for a two-minute run, so about 120 KB for 10 levels, inside the 500 KiB save aim.
- *Level version (owner's change):* every level gets a version number, stored with its ghost. When a level changes, its ghost is discarded.
- *Why now:* it is the base for rival ghosts later, and it makes medal hunting visual.
- *Measure:* save size, draw calls, average improvement per retry.

**8. Bigger moments**
- *Design:* brief slow motion at the top of a mega jump when a trick is under way, a stronger PERFECT landing, rising sounds as combos grow, and wind noise with speed (needs a sound file). Respects reduced motion. The race clock stays fair because slow motion only stretches real time.
- *Measure:* no frame-rate loss; players still land tricks at least as often.

**9. Side routes and secrets**
- *Design:* one per level: a harder shortcut, or a hidden ramp with cash. Built from the existing split-road piece and marked with chalk arrows for sharp-eyed riders.
- *Measure:* both routes pass the validator; the shortcut saves 2–4 s.

### Package C: more to ride
| # | Item | Impact | Effort | Your OK |
|---|---|---|---|---|
| 10 | 10 more levels | Very high | M–L | Art direction |
| 11 | Track of the day | High | M | Economy |
| 12 | Crash Test mode | High | M | Economy |

**10. 10 more levels** (2–3 of them now belong to Package B)
- *Evidence:* I tried 24 new seeds on four current level setups. The test rider finished 22, and 9 had no crash or fall. So the generator can supply new tracks, but **every one must be checked before shipping**.
- *Design:* a second pack with its own light and sky, such as sunset, and one set-piece and landmark per level. Roughly 18 more minutes of clean riding at current level lengths. Downloads only when opened.
- *Measure:* all levels finish with no respawn loops, and pass Phase 3's level checks.

**11. Track of the day**
- *Design:* the date picks a track from a built-in list of pre-checked seeds, so it needs no server and everyone on the same date gets the same track. One small cash reward per day and a local best time. Missing a day costs nothing.
- *Limit:* the date comes from the device, so it can be changed. The reward should stay small.
- *Measure:* share of sessions that ride it.

**12. Crash Test mode**
- *Problem:* the ragdoll is the game's funniest feature, but racing punishes it.
- *Design:* launch off a ramp and score distance, bounces and targets hit. Runs last 15–30 s and restart instantly. Slapstick only, no gore, for the 13+ audience. Suggested unlock: after level 3.
- *Measure:* runs per visit; frame rate during crashes.

### Later
| # | Item | Impact | Effort | Why it waits |
|---|---|---|---|---|
| 13 | Rider level with small cosmetic rewards | High | M | Needs items 6 and 10 to feed it; economy approval |
| 14 | Three daily missions, no streak penalty | Medium | M | Better once modes give variety; shown beside the daily reward |
| 15 | Stunt Park: free ride and a 60 s max-combo mode | High | L | Needs a hand-built open map |
| 16 | Rival ghosts, then AI rivals | High | M–L | Builds on item 7; rival ghosts are recorded by us and shipped with the game |
| 17 | More themes and helmet / suit sets | Medium | L | Follows Phase 3 and 4 art work |

## Rejected
| Idea | Why |
|---|---|
| Energy or lives | Stops people playing; a dark pattern |
| Streaks that reset hard, or limited-time shop offers | Pressure tactics |
| Stars or cash gating the main 10 levels | Punishes weaker players, who already stall |
| Selling speed | Breaks the fairness rule |
| Online leaderboards or multiplayer of our own | No external calls allowed |
| Weekly challenge | Adds little beyond the daily track; revisit later |

## Limits every item must respect
- **Download:** the first load is 1,705 KiB, just 45 KiB under the build's hard limit. New modes, levels and art must load later.
- **Frame rate:** already below 60 fps on the test laptop. Ghosts and set-pieces need measuring, ideally on a real mid-range phone.
- **UI:** same painted style, one layer, coral accent, portrait first.
- **Data:** all new measurements stay on the device, in debug builds.

## How we would know it works
Local numbers can show that the game is fairer and faster to retry. They **can't prove 30-minute sessions**; that needs real people. I suggest 5–8 first-time players after Package A, and again after C.

| Measure | Today | Target |
|---|---|---|
| First ramp, holding GAS | Crash every time | Lands every time |
| Crash to riding, with ads available, pressing GAS | 4.07 s | Under 1.5 s |
| Average player model finishing levels 1–4 | Level 1 only | All four |
| Goals per level | 1 finish + 3 medals | + 3 challenges |
| Clean riding time available | About 18 min | About 36 min, plus daily track and Crash Test |
| Average real session | Not measured | 30+ min |

## Economy (star and daily values approved in principle, not built)
| Item | Suggested cash | Reason |
|---|---|---|
| Challenge star, once each | $30 | 3 stars pay about half a run |
| Track of the day, once a day | $75 | Same as one free-cash ad |
| Crash Test run | Up to $15, with a daily cap | Keeps racing the main income |
| Medal bonus | Once per medal; a better medal pays the difference | **Decided and built** |
