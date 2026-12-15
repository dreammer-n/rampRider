"""Process the generated environment images (originals are kept untouched).

Run with Blender's Python (has numpy + OpenImageIO):
  blender -b --factory-startup --python assets/env/process_env.py -- [preview_dir]

Outputs (next to the originals, WebP, each <= 512 KB):
  cloud_puffs_sheet.webp  + cloud_puffs_sheet.json   3x2 sheet, 1024 wide, trimmed sprites, colour-bled straight alpha
  cloud_sea_1024.webp                                  seamless tile 1024x1024, colour-bled straight alpha
  sky_cloudtop2_4096.webp / sky_cloudtop2_2048.webp   equirect from sky_cloudTop2.webp (4080x2040), seam blended,
                                                       4096x2048 (medium / high quality) and 2048x1024 (low)
  env_meta.json                                        sun direction / colour measured from the sky image
Previews (tiling, seams) go to preview_dir.

Alpha: all processing is done PREMULTIPLIED (OpenImageIO associates alpha on read), so filtering, resizing and seam
blending never pull transparent colour into the clouds. The generator painted the soft edges darker than the cloud
body (0.63-0.75 of its brightness: a grey rim over a blue sky); fix_edges() replaces that colour with the colour bled
out from the solid body. WebP has no premultiplied flag (browsers always read it as straight alpha, and libwebp
rewrites the colour under fully transparent pixels), so the files are written as straight alpha with that bled
colour continued under every transparent pixel; the game premultiplies on upload (texture.premultiplyAlpha) and
blends ONE, ONE_MINUS_SRC_ALPHA, i.e. premultiplied end to end, with no fringe whatever the filtering or mip level.
"""
import json
import os
import sys

import numpy as np
import OpenImageIO as oiio
from OpenImageIO import ImageBufAlgo as IBA

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREV = argv[0] if argv else os.path.join(HERE, "_preview")
os.makedirs(PREV, exist_ok=True)


# ---------------------------------------------------------------- io helpers
def load(name):
    b = oiio.ImageBuf(os.path.join(HERE, name))
    return b.get_pixels(oiio.FLOAT).astype(np.float32)


def buf(a):
    b = oiio.ImageBuf(oiio.ImageSpec(a.shape[1], a.shape[0], a.shape[2], oiio.FLOAT))
    b.set_pixels(oiio.ROI(), np.ascontiguousarray(a, dtype=np.float32))
    return b


def to_straight(pm):
    """Premultiplied -> straight alpha; where alpha is ~0 the colour is the alpha-weighted colour of the neighbourhood
    (bled outward), so nothing dark or random sits under the transparent parts."""
    a = pm[..., 3:4]
    col = pm[..., :3] / np.maximum(a, 1e-4)
    filled = a > 0.02
    for s in (2, 6, 18, 54):
        num, den = blur(pm[..., :3], s), blur(a, s)
        c = num / np.maximum(den, 1e-6)
        take = (~filled) & (den > 1e-5)
        col = np.where(take, c, col)
        filled = filled | take
    col = np.where(filled, col, 1.0)
    return np.concatenate([np.clip(col, 0, 1), a], axis=-1)


def save_webp(a, name, quality=88):
    """RGB, or RGBA given premultiplied: written as straight alpha with bled colour (see module doc)."""
    path = os.path.join(HERE, name)
    sp = oiio.ImageSpec(a.shape[1], a.shape[0], a.shape[2], oiio.UINT8)
    sp.attribute("Compression", f"webp:{quality}")
    if a.shape[2] == 4:
        a = to_straight(a)
        sp.attribute("oiio:UnassociatedAlpha", 1)     # the data is already straight: write it as is
    o = oiio.ImageOutput.create(path)
    o.open(path, sp)
    o.write_image((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    o.close()
    size = os.path.getsize(path)
    print(f"WROTE {name} {a.shape[1]}x{a.shape[0]} {size} B")
    assert size <= 512 * 1024, f"{name} over 512 KB"
    return size


def save_webp_fit(a, name, quality=88, limit=500 * 1024):
    """save_webp, lowering the quality until the file fits under the limit."""
    path = os.path.join(HERE, name)
    for q in range(quality, 59, -4):
        sp = oiio.ImageSpec(a.shape[1], a.shape[0], a.shape[2], oiio.UINT8)
        sp.attribute("Compression", f"webp:{q}")
        o = oiio.ImageOutput.create(path)
        o.open(path, sp)
        o.write_image((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        o.close()
        size = os.path.getsize(path)
        if size <= limit:
            print(f"WROTE {name} {a.shape[1]}x{a.shape[0]} q{q} {size} B")
            return size
    raise AssertionError(f"{name} does not fit in {limit} B")


def save_png(a, name):
    path = os.path.join(PREV, name)
    sp = oiio.ImageSpec(a.shape[1], a.shape[0], a.shape[2], oiio.UINT8)
    o = oiio.ImageOutput.create(path)
    o.open(path, sp)
    o.write_image((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    o.close()


def resize(a, w, h):
    return IBA.resize(buf(a), roi=oiio.ROI(0, w, 0, h, 0, 1, 0, a.shape[2]), filtername="lanczos3").get_pixels(oiio.FLOAT)


def blur(a, sigma):
    """Separable Gaussian (edge-clamped), numpy only."""
    r = int(sigma * 3)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    out = a
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r, r)
        p = np.pad(out, pad, mode="edge")
        acc = np.zeros_like(out)
        for i, w in enumerate(k):
            sl = [slice(None)] * a.ndim
            sl[ax] = slice(i, i + out.shape[ax])
            acc += w * p[tuple(sl)]
        out = acc
    return out


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def fix_edges(pm, solid=0.6, haze=(0.06, 0.14)):
    """Premultiplied RGBA in, premultiplied RGBA out: soft-edge colour = colour bled from the solid body, faint haze
    (alpha below `haze`) faded out. Edge alpha itself is kept (soft edges stay soft)."""
    a = pm[..., 3:4]
    col = np.where(a > 1e-3, pm[..., :3] / np.maximum(a, 1e-3), 0)
    w = (a > solid).astype(np.float32)
    # normalised convolution: average body colour spread outward (several radii so it reaches every edge pixel)
    bled = np.zeros_like(col)
    have = np.zeros_like(a)
    for s in (2, 6, 16, 40):
        num, den = blur(col * w, s), blur(w, s)
        c = num / np.maximum(den, 1e-6)
        take = (den > 1e-4) & (have < 0.5)
        bled = np.where(take, c, bled)
        have = np.maximum(have, take.astype(np.float32))
    k = smoothstep(0.25, solid + 0.15, a)              # 0 at the soft edge -> bled colour, 1 inside -> own colour
    col = bled * (1 - k) + col * k
    a2 = a * smoothstep(haze[0], haze[1], a)           # drop the near-invisible haze specks (they read as dirt)
    return np.concatenate([np.clip(col, 0, 1) * a2, a2], axis=-1)


def over(pm, bg):
    return pm[..., :3] + np.asarray(bg, np.float32) * (1 - pm[..., 3:4])


meta = {}

# ---------------------------------------------------------------- 1. cloud puffs: 3x2 sheet, trimmed, 1024 wide
src = load("cloud_puffs.webp")                    # 1536x1024, premultiplied
H, W = src.shape[:2]
CW, CH = W // 3, H // 2
OUTW = 1024
CELL = OUTW // 3                                  # 341 px cells, sheet 1024 x 682
PAD = 6
sheet = np.zeros((CELL * 2, OUTW, 4), np.float32)
sprites = []
for r in range(2):
    for c in range(3):
        cell = src[r * CH:(r + 1) * CH, c * CW:(c + 1) * CW]
        cell = fix_edges(cell)
        ys, xs = np.nonzero(cell[..., 3] > 0.01)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        crop = cell[y0:y1, x0:x1]
        s = (CELL - 2 * PAD) / max(crop.shape[0], crop.shape[1])
        nw, nh = max(1, round(crop.shape[1] * s)), max(1, round(crop.shape[0] * s))
        small = np.clip(resize(crop, nw, nh), 0, None)
        small[..., :3] = np.minimum(small[..., :3], small[..., 3:4])   # lanczos ringing must not break premultiply
        ox = c * CELL + (CELL - nw) // 2
        oy = r * CELL + (CELL - nh) // 2
        sheet[oy:oy + nh, ox:ox + nw] = small
        # UV rect (three.js: v up from the bottom)
        sprites.append({"x": ox / OUTW, "y": 1 - (oy + nh) / sheet.shape[0], "w": nw / OUTW, "h": nh / sheet.shape[0],
                        "aspect": round(nw / nh, 4)})
meta["puffs"] = {"file": "cloud_puffs_sheet.webp", "premultiplied": True, "sprites": sprites}
save_webp(sheet, "cloud_puffs_sheet.webp", 90)
with open(os.path.join(HERE, "cloud_puffs_sheet.json"), "w") as f:
    json.dump(meta["puffs"], f, indent=1)
save_png(over(sheet, (0.33, 0.55, 0.86)), "puffs_sheet_over_blue.png")
save_png(over(sheet, (0.05, 0.08, 0.12)), "puffs_sheet_over_dark.png")
# straight-alpha reading of the ORIGINAL, for the report (the dark rims)
o = src
save_png(o[..., :3] / np.maximum(o[..., 3:4], 1e-3) * o[..., 3:4] * o[..., 3:4] + np.array([0.33, 0.55, 0.86]) * (1 - o[..., 3:4]),
         "puffs_original_as_straight_alpha.png")

# ---------------------------------------------------------------- 2. cloud sea tile: seamless, gaps transparent, 1024
src = load("cloud_sea_tile.webp")                  # 1254x1254, premultiplied
src = fix_edges(src, haze=(0.10, 0.30))             # semi-transparent white patches in the gaps -> transparent
n = src.shape[0]
d = np.abs(np.arange(n) - n // 2).astype(np.float32)
BAND = n // 7
m1 = 1 - smoothstep(0, BAND, d)                    # 1 on the centre line, 0 beyond the band


def seam_blend(A, B, mask):
    """Premultiplied A/B blended by mask. A plain alpha cross-fade leaves washed, half-transparent "ghost" clouds in
    the band; here colour is mixed by coverage and alpha tends to the union of both in the middle of the band."""
    aA, aB = A[..., 3:4], B[..., 3:4]
    cA = A[..., :3] / np.maximum(aA, 1e-3)
    cB = B[..., :3] / np.maximum(aB, 1e-3)
    wA, wB = (1 - mask) * aA, mask * aB
    col = (cA * wA + cB * wB) / np.maximum(wA + wB, 1e-4)
    g = 1 - np.abs(2 * mask - 1)
    alpha = ((1 - mask) * aA + mask * aB) * (1 - g * 0.85) + (1 - (1 - aA) * (1 - aB)) * g * 0.85
    return np.concatenate([np.clip(col, 0, 1) * alpha, alpha], axis=-1)


# two passes (offset by half + blend), one axis at a time, so each pass only borrows content that already wraps:
# pass 1 rolls vertically: its seam is the centre ROW, covered by the un-rolled image (continuous there)
X = seam_blend(np.roll(src, n // 2, 0), src, m1[:, None, None])
# pass 2 rolls the vertically seamless result horizontally: its seam is the centre COLUMN, covered by X
tile = seam_blend(np.roll(X, n // 2, 1), X, m1[None, :, None])
seam = lambda a: float(np.abs(a[:, 0] - a[:, -1]).mean() + np.abs(a[0] - a[-1]).mean()) / 2
allpairs = lambda a: float(np.abs(np.diff(a, axis=1)).mean() + np.abs(np.diff(a, axis=0)).mean()) / 2
# resize with wrap: 3x3, resize, take the middle
big = np.tile(tile, (3, 3, 1))
small = resize(big, 3072, 3072)[1024:2048, 1024:2048]
small = np.clip(small, 0, None)
small[..., :3] = np.minimum(small[..., :3], small[..., 3:4])
save_webp(small, "cloud_sea_1024.webp", 86)
meta["sea"] = {"file": "cloud_sea_1024.webp", "premultiplied": True}
prev = np.tile(small, (3, 3, 1))
save_png(over(prev, (0.33, 0.55, 0.86)), "sea_tiled_3x3.png")
orig3 = np.tile(src, (3, 3, 1))
save_png(over(resize(orig3, 1536, 1536), (0.33, 0.55, 0.86)), "sea_original_tiled_3x3.png")
print(f"SEA seam diff original {seam(src):.4f}  processed {seam(small):.4f}  (mean over all neighbouring columns/rows: {allpairs(small):.4f})")

# ---------------------------------------------------------------- 3. sky: seam blend, sun, sizes
sky = load("sky_cloudTop2.webp")[..., :3]          # 4080x2040 (user's high-res sky; sky_cloudTop.webp was 1774x887)
h, w = sky.shape[:2]
K = w / 1774                                        # the pixel sizes below were tuned on the 1774-wide image
print(f"SKY seam diff before {float(np.abs(sky[:, 0] - sky[:, -1]).mean()):.4f}")
# low-frequency correction: per row, the left/right mismatch (3 columns each side, smoothed down the image) is
# spread linearly over a band on both sides, then a narrow cross-blend of the two sides hides the remaining detail
B = round(96 * K)
diff = sky[:, :3].mean(1) - sky[:, -3:].mean(1)                      # (h, 3)
diff = blur(diff[:, None, :], 6 * K)[:, 0, :]
ramp = 1 - np.arange(B, dtype=np.float32) / B
out = sky.copy()
out[:, :B] -= diff[:, None, :] * 0.5 * ramp[None, :, None]
out[:, -B:] += diff[:, None, :] * 0.5 * ramp[::-1][None, :, None]
N = round(14 * K)                                                              # px: cross-blend across the seam
wrap = np.concatenate([out[:, -N:], out[:, :N]], axis=1)              # 2N px straddling the seam
t = smoothstep(0, 1, (np.arange(2 * N, dtype=np.float32) + 0.5) / (2 * N))
sm = blur(wrap, 2.0 * K)
k = (1 - np.abs(t - 0.5) * 2)[None, :, None]                          # 1 at the seam, 0 at the band ends
wrap = wrap * (1 - k) + sm * k
out[:, -N:], out[:, :N] = wrap[:, :N], wrap[:, N:]
out = np.clip(out, 0, 1)
print(f"SKY seam diff after  {float(np.abs(out[:, 0] - out[:, -1]).mean()):.4f}  (neighbour columns: {float(np.abs(out[:, 400] - out[:, 401]).mean()):.4f})")
save_png(resize(np.roll(out, w // 2, 1), 1774, 887), "sky_seam_centred_after.png")
save_png(resize(np.roll(sky, w // 2, 1), 1774, 887), "sky_seam_centred_before.png")
# the seam band, full resolution, centred
save_png(np.roll(out, w // 2, 1)[h // 4:h * 3 // 4, w // 2 - 400:w // 2 + 400], "sky_seam_centred_after_crop.png")
save_png(np.roll(sky, w // 2, 1)[h // 4:h * 3 // 4, w // 2 - 400:w // 2 + 400], "sky_seam_centred_before_crop.png")
big = np.concatenate([out[:, -16:], out, out[:, :16]], axis=1)        # wrap for the horizontal filter
for W in (4096, 2048):
    s = W / w
    up = resize(big, round(big.shape[1] * s), W // 2)
    o16 = round(16 * s)
    up = np.clip(up[:, o16:o16 + W], 0, 1)
    save_webp_fit(up, f"sky_cloudtop2_{W}.webp", 92)

# sun: centroid of the brightest blob in the upper 40 % (the cloud sea below is as white); colour from its halo ring
lum = out.mean(-1)
top = lum[:int(h * 0.4)]
m = np.zeros_like(lum, bool)
m[:int(h * 0.4)] = top > top.max() - 0.01
ys, xs = np.nonzero(m)
# the blob may wrap around u = 0/1: use the angle mean
ang = xs / w * 2 * np.pi
u = (np.arctan2(np.sin(ang).mean(), np.cos(ang).mean()) / (2 * np.pi)) % 1
v_img = ys.mean() / h
yy, xx = np.mgrid[0:h, 0:w]
dx = np.minimum(np.abs(xx - u * w), w - np.abs(xx - u * w))
dist = np.hypot(dx, yy - ys.mean())
ring = (dist > 12 * K) & (dist < 34 * K)                   # the glow just outside the clipped white disc
halo = out[ring].mean(0)
# three.js equirect: u = atan2(dir.z, dir.x) / 2pi + 0.5, v = asin(dir.y) / pi + 0.5, image top = v 1
az = (u - 0.5) * 2 * np.pi
el = (0.5 - v_img) * np.pi
sun = [float(np.cos(el) * np.cos(az)), float(np.sin(el)), float(np.cos(el) * np.sin(az))]
# horizon: the brightest row band between 35 % and 65 % of the height (the glow over the cloud sea)
rows = out.mean((1, 2))
lo, hi = int(h * 0.35), int(h * 0.65)
hz = lo + int(np.argmax(rows[lo:hi]))
horizon_col = out[max(0, hz - 6):hz + 6].mean((0, 1))
lightc = halo / halo.max()
meta["sky"] = {"files": {"high": "sky_cloudtop2_4096.webp", "low": "sky_cloudtop2_2048.webp"}, "source": "sky_cloudTop2.webp",
               "sun_uv": [round(float(u), 4), round(float(1 - v_img), 4)], "sun_dir": [round(x, 4) for x in sun],
               "sun_elevation_deg": round(float(np.degrees(el)), 2), "sun_azimuth_deg": round(float(np.degrees(az)), 2),
               "sun_light_rgb": [round(float(x), 4) for x in lightc],
               "horizon_row_frac": round(hz / h, 4), "horizon_rgb": [round(float(x), 4) for x in horizon_col],
               "zenith_rgb": [round(float(x), 4) for x in out[:round(20 * K)].mean((0, 1))],
               "below_rgb": [round(float(x), 4) for x in out[-round(60 * K):].mean((0, 1))]}
print("SKY", json.dumps(meta["sky"]))
with open(os.path.join(HERE, "env_meta.json"), "w") as f:
    json.dump(meta, f, indent=1)
print("DONE")
