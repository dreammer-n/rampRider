// First-load versions of the sky images (post-processing of assets/env, like optimize_glb.mjs for models): the game
// shows these until gameReady, then streams the full-size ones in (scene/environment.ts, scene/cloudLayers.ts).
//   assets/env/sky_cloudtop2_512.webp   512×256 from the 2048 sky (dome + environment light at load)
//   assets/env/cloud_sea_256.webp       256×256 from the 1024 cloud-sea tile (alpha kept)
//   node scripts/make_env_small.mjs
import sharp from 'sharp';
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const env = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/env');
const jobs = [
  ['sky_cloudtop2_2048.webp', 'sky_cloudtop2_512.webp', 512, 256, 82],
  ['cloud_sea_1024.webp', 'cloud_sea_256.webp', 256, 256, 82],
];
for (const [src, dst, w, h, q] of jobs) {
  await sharp(path.join(env, src)).resize(w, h, { kernel: 'lanczos3' }).webp({ quality: q, alphaQuality: 90, effort: 6 }).toFile(path.join(env, dst));
  console.log(`${src} → ${dst}  ${(statSync(path.join(env, dst)).size / 1024).toFixed(1)} KiB`);
}
