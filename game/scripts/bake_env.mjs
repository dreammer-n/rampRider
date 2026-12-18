// Bakes the sky's PBR environment map (three.js PMREM: a cube map with prefiltered mip levels) into one image, so
// the game never runs PMREM at startup. The first PMREM pass compiles three blur shaders: ≈ 1 s on Windows
// (ANGLE / D3D11) and a stall on phones too, right in the loading path.
//
//   node scripts/bake_env.mjs        → assets/env/sky_cloudtop2_env.webp   (loaded by src/scene/bakedEnv.ts)
//
// Re-run when the sky image or three.js (its PMREM filtering) changes. Uses the installed Chrome (playwright-core).
//
// Layout: one row per mip level (level 0 on top, each level half the size of the one above), the six cube faces side
// by side in each row (+X −X +Y −Y +Z −Z), pixel rows in GL order (row 0 = t 0). Linear values stored as sRGB 8-bit.
// three.js mirrors X when it samples a cube texture that is not a render target (envMapRotation), so the faces are
// stored mirrored (±X swapped, every face flipped horizontally) to sample exactly like the PMREM render target did.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const sharp = require('sharp');

const GAME = resolve(fileURLToPath(import.meta.url), '../..');
const ROOT = resolve(GAME, '..');
const SKY = 'assets/env/sky_cloudtop2_2048.webp';
const OUT = join(ROOT, 'assets/env/sky_cloudtop2_env.webp');
const SOURCE_W = 1024;       // equirect width fed to PMREM: cube faces of 256 px (PMREM: width / 4)

const PAGE = `<!doctype html><script type="module">
import * as THREE from '/game/node_modules/three/build/three.module.js';
const r = new THREE.WebGLRenderer();
const gl = r.getContext();
const pm = new THREE.PMREMGenerator(r);
const full = await new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' }).loadAsync('/${SKY}');
const bmp = await createImageBitmap(full, { resizeWidth: ${SOURCE_W}, resizeHeight: ${SOURCE_W / 2}, resizeQuality: 'high' });
const tex = new THREE.Texture(bmp);
tex.flipY = false; tex.needsUpdate = true;
tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
const rt = pm.fromEquirectangular(tex);
const size = rt.texture.mipmaps[0].width, levels = rt.texture.mipmaps.length;
const glTex = r.properties.get(rt.texture).__webglTexture;
const fb = gl.createFramebuffer();
gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
const W = size * 6;
let H = 0; for (let j = 0; j < levels; j++) H += size >> j;
const out = new Uint8Array(W * H * 3);
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const SRC = [1, 0, 2, 3, 4, 5];          // stored face f comes from PMREM face SRC[f] (±X swapped)
let max = 0, y0 = 0;
for (let j = 0; j < levels; j++) {
  const s = size >> j, buf = new Float32Array(s * s * 4);
  for (let f = 0; f < 6; f++) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + SRC[f], glTex, j);
    gl.readPixels(0, 0, s, s, gl.RGBA, gl.FLOAT, buf);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + (s - 1 - x)) * 4, o = ((y0 + y) * W + f * s + x) * 3;   // mirrored horizontally
      for (let c = 0; c < 3; c++) {
        max = Math.max(max, buf[i + c]);
        out[o + c] = Math.round(Math.min(1, Math.max(0, toSrgb(buf[i + c]))) * 255);
      }
    }
  }
  y0 += s;
}
const err = gl.getError();
let str = ''; for (let i = 0; i < out.length; i += 0x8000) str += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
window.__out = { W, H, size, levels, max, err, data: btoa(str) };
</script>`;

const TYPES = { '.js': 'text/javascript', '.webp': 'image/webp' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); return; }
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.__out, null, { timeout: 60000 });
  const { W, H, size, levels, max, err, data } = await page.evaluate(() => window.__out);
  if (err) throw new Error(`WebGL error ${err} while reading the PMREM`);
  // lossy q90: 49 KiB (near-lossless would be 307). Face sizes are multiples of 8 and level rows start on multiples
  // of 8, so the 2×2 colour subsampling never mixes two faces; the content is smooth sky
  await sharp(Buffer.from(data, 'base64'), { raw: { width: W, height: H, channels: 3 } })
    .webp({ quality: 90, effort: 6 }).toFile(OUT);
  const kb = (await readFile(OUT)).length / 1024;
  console.log(`baked environment: cube ${size} px, ${levels} levels, atlas ${W}×${H}, max linear ${max.toFixed(3)} → ${OUT} (${kb.toFixed(1)} KiB)`);
  if (max > 1.001) console.warn('warning: values above 1 were clipped (8-bit storage)');
} finally {
  await browser.close();
  server.close();
}
