# Environment images, brighter look, title, standing stutter (2026-12-13)

## Image processing (`assets/env/process_env.py`, originals untouched)
| Output | Size | What was done |
|---|---|---|
| `sky_cloudtop2_4096.webp` | 299,506 B | from the user's `sky_cloudTop2.webp` (4080×2040): wrap seam blended, 4096×2048, q92 (medium / high) |
| `sky_cloudtop2_2048.webp` | 126,624 B | same, 2048×1024 (low, or GPUs without 4096 textures) |
| `cloud_sea_1024.webp` | 276,352 B | seamless (two-pass offset-by-half + band blend), white gaps → luminance alpha, soft edges kept, 1024² |
| `cloud_puffs_sheet.webp` | 94,954 B | 3×2 sheet, trimmed, fringes fixed, 1024 wide — processed but **not used** (removed on request) |

Proofs: `sea_tiled_3x3.png` (no seams) vs `sea_original_tiled_3x3.png`; `sky_seam_centred_before/after.png`;
`puffs_sheet_over_blue/dark.png` (no white / black fringes).

Sun: measured at 59.5° elevation from the image; the game's sun light uses that direction and the glow's colour.
`check_sun_centre.png`: camera aimed along the sun light → the drawn sun lands at the screen centre (196, 425 of 390×844).

## Changes in the game
- Sky dome from the image, cloud sea (2 tiled layers + blue base) under the track, fog into the horizon colour.
- Cloud puffs near the road removed.
- Brighter: exposure 0.58 → 1.0, pale sky fill + white cloud bounce from below, stronger image light; shadows soft.
  Menu top/bottom shades lightened; pause/settings dim is light.
- Sky "dashed line" fixed: the wrap column picked the smallest mip (derivative jump 1 → 0); the shader now takes the
  derivative from a copy that wraps elsewhere (`textureGrad`). `check_sky_seam.png` looks straight at it.
- Title screen: no logo, no top shade.

## Standing stutter (garage / results)
Cause: Blender's glTF exporter hard-codes meshopt's quaternion filter at **8 bits**. Leg rotations rounded differently
from key to key, so feet planted in Blender slid ~19 mm in the exported clip. `export_anims.py` now raises it to 16 bits.

| | before | after |
|---|---|---|
| foot travel in stand_idle (re-imported GLB) | 13–19 mm | ≤ 1.2 mm |
| garage, 20 s uneven frame times: rms off-path | 0.189 px | 0.024 px |
| frames with a joint > 0.5 px off its path | 133 | 0 |
| results dance rms | – | 0.058 px, 0 frames |
| anims GLB | 121,512 B | 160,592 B (lazy-loaded) |

## Tests (production build)
m5_flow 22/22, race_flow ALL PASS (portrait + landscape), anim_smoke (13 clips, no errors), verify_glb PASS,
env shots: no page errors, 47 draw calls in a ride.

## Performance
- Desktop: 144 fps (level 1 and 3).
- 4× CPU-throttled phone profile: 39–47 fps median on level 1. Hiding the cloud layers / sky / env map does **not**
  change that beyond run-to-run noise (A/B runs: 39–45 fps either way), so the environment is not the cost here. The
  machine was busy during these runs (a browser with heavy CPU/GPU use), so the numbers are lower than earlier reports
  and not comparable to them. Needs a real phone check.
- Whole build (dist) 8.07 MiB, including lazy-loaded files and the env images (≈ 0.43 MiB); the initial-download share was not re-measured.

## Known issues
- Sky detail: `sky_cloudTop2.webp` is an upscale of the first sky (same clouds, ~27 % more fine edge detail, see
  `sky_old_vs_new.png`: top = old image resized, bottom = new). Sharper, but an image generated at high resolution would
  add real detail.
- Flying through a stunt ring briefly washes the top of the screen with the ring's glow.
- `rider_female_01.glb` ride poses still use 8-bit quaternions (static poses: fixed small offset, no motion).
