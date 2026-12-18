// Build-time guard on the first download (everything fetched before gameReady), brotli-compressed like the
// platforms serve it. Run by `npm run build` after vite build:
//   node scripts/check_size.mjs [distDir=dist]
// Fails (exit 1) above FAIL_KIB so a change can't quietly grow the first load; warns above the TARGET_KIB goal.
// The first-load set: index.html, Bridge + its config, the scripts / module preloads / stylesheet index.html names,
// and the assets the boot path requests before gameReady (FIRST_LOAD: keep it in step with main.ts / environment.ts
// / cloudLayers.ts / fonts.ts). `npm run load:profile` measures the same thing in a real browser.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import path from 'node:path';

const TARGET_KIB = 1536;   // goal: 1.5 MiB
const FAIL_KIB = 1750;     // hard stop (the first load measured 1.68 MiB when this check was added)
const FIRST_LOAD = [
  /^rapier_wasm3d_bg-.*\.wasm$/,
  /^(bike_1|rider_female_01|helmet_retro_01)_lite-.*\.glb$/,
  /^sky_cloudtop2_512-.*\.webp$/, /^sky_cloudtop2_env-.*\.webp$/, /^cloud_sea_256-.*\.webp$/,
  /^saira-.*\.woff2$/,
];

const dist = path.resolve(process.argv[2] ?? 'dist');
const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
const files = new Set(['index.html', 'playgama-bridge.js', 'playgama-bridge-config.json']);
for (const m of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) files.add(m[1]);
for (const f of readdirSync(path.join(dist, 'assets'))) if (FIRST_LOAD.some((r) => r.test(f))) files.add('assets/' + f);

const PRECOMPRESSED = /\.(webp|png|jpe?g|mp3|woff2)$/;
let total = 0;
const rows = [];
for (const f of files) {
  const p = path.join(dist, f);
  let raw;
  try { raw = readFileSync(p); } catch { continue; }
  const br = PRECOMPRESSED.test(f) ? raw.length : brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  total += br;
  rows.push([br, statSync(p).size, f]);
}
rows.sort((a, b) => b[0] - a[0]);
const kib = (n) => (n / 1024).toFixed(0).padStart(6);
console.log('first download (before gameReady), brotli:');
for (const [br, raw, f] of rows) console.log(`  ${kib(br)} KiB  (${kib(raw)} raw)  ${f}`);
const t = total / 1024;
console.log(`  ${kib(total)} KiB  total in ${rows.length} files  (goal ${TARGET_KIB} KiB, limit ${FAIL_KIB} KiB)`);
if (t > FAIL_KIB) { console.error(`first download ${t.toFixed(0)} KiB is over the ${FAIL_KIB} KiB limit`); process.exit(1); }
if (t > TARGET_KIB) console.warn(`note: ${(t - TARGET_KIB).toFixed(0)} KiB over the ${TARGET_KIB} KiB goal`);
