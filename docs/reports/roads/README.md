# Road & level design improvement – report

Date: 2026-12-14. All work is in the existing project (`game/`); nothing was rebuilt from scratch and nothing is committed.

## What the course is made of now

### Road modules (`src/track/pieces.ts`, `TrackBuilder.ts`)
| Module | What it is | First level |
|---|---|---|
| Wide straight / recovery | full-width deck, dashed centre line, used after every hard section | L1 |
| Sky ribbon | narrow (4.1 m on L1 → 3.2 m on L10) asphalt ribbon high above the clouds that climbs and dips, often while bending; thin red/white curbs only, no rails, the drop is right at the edge; width tapers in and out gradually | **L1** (in the opening, so new players see it in the first 30 s) |
| Ring kicker / kicker / gap | small jumps with a clear landing; a ring placed on the flight line | L1 |
| Mega ramp | boost pad + big launch + long landing ramp (payoff) | L1 |
| Rolling hills and dips | full-width vertical waves | L2 |
| Step-down / step-up | broken road: jump to a lower / higher deck | L2 / L3 |
| Banked turns | left and right, with chevron boards on sharp ones | L3 |
| Narrow elevated bridge | tapers from full width to a bridge with drops on both sides; selective rails | L3 |
| **Sky drop** | 2–3 disconnected deck sections going steeply downward: dive ramp, +8° lip, 1.7–2.2 s of air down to the next section | **L3** |
| Crumbling bridge | bridge with broken, cracked edges | L4 |
| Split path | road splits around an open gap: one lane kicker + ring, the other a boost pad | L4 |
| Half-pipe zone | U-section with rolling / spiked rollers | L2 (roller) |
| **Tube** | honeycomb tube with a yellow speed strip, glass hex shell, yellow rings and portals | **L7** |

Transitions: width always tapers over 18–26 m; heights use smooth (ease) curves; jumps are fitted with `fitLanding` so the landing slope matches the flight; collider = rendered deck (same cross-section function).

### Danger dressing (`src/track/decor.ts`)
Hazard (yellow/black) edge strips, red/white curbs and barriers, chevron boards on difficult bends, warning signs ahead of narrow sections, jumps and traps, crumbling edges with cracks. Rails are only on bends and recovery sections, so most of the road shows its edge and the drop. Style stays bright: blue sky, white clouds, coral/yellow markings.

### Obstacle formations (`src/track/formations.ts`)
Cone slalom (spacing tightens with level), blocked lane (concrete barriers, open side alternates), narrow passage (3.7 m → 3.1 m opening, visible from the previous straight), jump challenge (kicker with barrels under the flight, empty take-off and landing zones), alternating cones + barriers, chicane (rows ≥ 26 m apart), curve cones. All placed in the road's local frame, so they follow curves and slopes. Every formation is checked by the generator's clean-line test (a route the bike can actually steer) before it is accepted.

### Traps (`src/obstacles/`)
Swinging hammer, rotating bar (now red/white), crusher walls (new: close, hold, open, with a warning light and an always-open timing window), pusher, spiked roller (round, spiky version of the rolling cylinder). Each one has a warning sign before it, a fixed cycle, and a collider that matches the mesh. Moving gates and falling blocks were skipped as you asked. Never two moving traps in one encounter except the planned "two traps" sections from L8.

### Difficulty rhythm (`src/track/sequences.ts`, `levels.json`)
Each level is a series of encounters: **open approach → first warning → escalation (narrowing, ribbon, barriers) → main danger (trap) → payoff (boost + jump / mega / sky drop) → recovery**. New features are unlocked per level and introduced first in an easy setting (`introduce` list in `levels.json`), then combined later:
L1 ribbon, kickers, slalom, blocked lane, hammer · L2 hills, step-down, narrow passage, spinner, pusher, roller · L3 sky drop, banked turns, bridge, alternating · L4 crumbling bridge, split path · L5 crusher · L7 tube · L8+ combined traps.

### Physics / gameplay fixes found by testing
- Cones could wedge under the bike and launch it. Props now don't physically push the bike; the game knocks them away in code and takes a little speed off.
- Getting caught between crusher walls could fling the bike. It's now a normal crash.
- No jump straight after a checkpoint or a half-pipe: there's a 40 m run-up, so respawning always works.

## Files changed
- **Track:** `src/track/pieces.ts`, `path.ts`, `generator.ts`, `sequences.ts`, `formations.ts`, `elements.ts`, `rideModel.ts`, `TrackBuilder.ts`, `decor.ts`, new `tube.ts`
- **Obstacles:** `src/obstacles/Obstacles.ts`, `kinds.ts`, `visuals.ts`
- **Gameplay:** `src/gameplay/CrashDirector.ts`, `src/main.ts`, `src/levels/levels.json` (features, introductions, encounters, medal times)
- **Docs:** `docs/GAME_DESIGN.md` (piece kit, unlock table, obstacles, decisions log)
- **Test scripts:** new `scripts/respawn_check.mjs` and `contact_sheet.mjs`; updated `validate_levels`/`road_shots`/`obstacle_test`/`level_maps`/`gen_probe`

## Tests (production build unless noted)
| Test | Result |
|---|---|
| All 10 levels driven by the test rider (`validation.txt`) | all finish, 0 falls; 1 crash (L10 spiked roller, test-driver timing) |
| Every formation's clean-line check | all pass |
| Respawn from every checkpoint, standing start | all OK |
| Obstacle test (each prop and trap, crusher line + hit) | 10/10, no page errors |
| M5 flow / race flow / M8 monetisation / audio / QA submission | 23/23 / 0 fail / 45/45 / 16/16 / 29/29 |

Level times, test rider: L1 60 s · L2 73 s · L3 103 s · L4 102 s · L5 108 s · L6 110 s · L7 136 s · L8 125 s · L9 134 s · L10 ~166 s clean. Medal times were set from these runs.

### Performance (`level_perf`, 20 s per run, two runs)
| Level | Desktop fps | Phone 4× CPU portrait | Phone 4× CPU landscape | Draw calls (max) | Triangles (max) |
|---|---|---|---|---|---|
| 1 | 144 | 76 | 80 | 73 | 198 k |
| 3 | 144 | 76 | 70 | 87 | 276 k |
| 5 | 144 | 61 | 54 | 93 | 297 k |
| 7 (tube) | 144 | 53–72 | 56 | 97 | 332 k |
| 10 | 144 | 58–68 | 35–70 | 109 | 391 k |

The phone profile only slows the CPU, and its numbers swing a lot between runs (L10 landscape: 35 then 70). The worst frames (5th percentile 7–10 fps) line up with the quality tier switching mid-run. Real-phone testing is still needed.

## Screenshots
`sheet_new_roads.png`, `sheet_skydrop.png`, `sheet_traps.png`, `sheet_traps_close.png`, and single shots in `shots/`.

## Known issues
- **Sky drop landing impacts** are 6.8–10.0 against the crash limit of 11, so a badly angled landing can crash. That's intended to feel risky, but watch it in playtests.
- **Test driver vs traps:** the autopilot can't time moving traps perfectly (the L10 roller crash). A human gets the warning sign and the cycle.
- **L10 length:** about 166 s clean, long for a mobile level.
- **Spinner close-up:** the close-up screenshot was taken from too far away, so the red/white bar isn't visually confirmed in a picture.
- **Draw calls and triangles** grew with the dressing (L10: 109 calls, 391 k triangles); fine on desktop, untested on a real phone.
