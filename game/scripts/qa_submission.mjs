// M8 phase 4: submission QA on the production build (our own version of the Playgama QA tool's checks plus the YouTube
// Playables technical requirements we can test locally). Uses the REAL bundled Playgama Bridge (no ?web).
//  A. the dist folder: size, file count, per-file limits, safe file names, index.html at the root, relative paths,
//     absolute URLs in the code
//  B. in the browser: Bridge initialised, game_ready only after the loader is gone, initial download (everything fetched
//     before game ready), no external requests (load, title, shop, a ride), no AudioContext before the first input,
//     aspect ratios from 9:21 to 21:9 + 1:1 (fills the viewport, no page scroll), state kept on resize/rotation,
//     peak JS heap, save size, page / console errors
// usage: node scripts/qa_submission.mjs [baseUrl] [outDir] [distDir=dist]   (distDir: the folder baseUrl serves)
import { chromium } from 'playwright-core';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/m8/phase4';
const DIST = process.argv[4] ?? 'dist';
mkdirSync(OUT + '/screens', { recursive: true });
const checks = [], lines = [];
const say = (m) => { lines.push(m); console.log(m); };
const ok = (name, cond, detail) => { say(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); checks.push({ name, pass: !!cond, detail }); };
/** a SHOULD item: reported as WARN, not a failure */
const should = (name, cond, detail) => { say(`${cond ? 'PASS' : 'WARN'}  ${name}${detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); checks.push({ name, pass: true, warn: !cond, detail }); };
const KiB = 1024, MiB = 1024 * 1024;
const mib = (n) => (n / MiB).toFixed(2) + ' MiB';

// ------------------------------------------------------------------ A. dist
say('== A. build folder (dist/)');
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); const st = statSync(p); if (st.isDirectory()) walk(p); else files.push({ path: relative(DIST, p).replace(/\\/g, '/'), size: st.size }); } };
walk(DIST);
const total = files.reduce((t, f) => t + f.size, 0);
files.sort((a, b) => b.size - a.size);
ok('index.html at the archive root', files.some((f) => f.path === 'index.html'));
ok('total size < 250 MiB (YouTube), < 300 MB (Playgama); aim ≤ 15 MiB', total < 15 * MiB, mib(total));
ok('file count ≤ 8000', files.length <= 8000, files.length);
ok('every file < 30 MiB', files.every((f) => f.size < 30 * MiB), files[0] && `${files[0].path} ${mib(files[0].size)}`);
const over512 = files.filter((f) => f.size > 512 * KiB);
should('no file over 512 KiB (YouTube SHOULD)', over512.length === 0, over512.map((f) => `${f.path} ${(f.size / KiB).toFixed(0)} KiB`).join(', ') || 'none');
const badNames = files.filter((f) => !/^[A-Za-z0-9_\-./]+$/.test(f.path));
ok('file names: letters, digits, _ - . only', badNames.length === 0, badNames.map((f) => f.path));
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
ok('index.html references are relative (data: favicon allowed)', refs.every((r) => r.startsWith('./') || r.startsWith('data:') || (!r.startsWith('/') && !/^[a-z]+:/i.test(r))), refs);
ok('Bridge SDK is the first script in <head>', /<head>[\s\S]*?<script[^>]*src="\.\/playgama-bridge\.js"/.test(html) && html.indexOf('playgama-bridge.js') < html.indexOf('<script type="module"'));
// absolute URLs in our own code (the Bridge SDK loads each platform's own scripts by itself: allowed)
const urlHits = {};
for (const f of files.filter((x) => /\.(js|css|html)$/.test(x.path) && x.path !== 'playgama-bridge.js')) {
  const src = readFileSync(join(DIST, f.path), 'utf8');
  for (const m of src.matchAll(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)]*/gi)) (urlHits[f.path] ??= new Set()).add(m[0].slice(0, 80));
}
const urlList = Object.entries(urlHits).map(([k, v]) => `${k}: ${[...v].join(' ')}`);
say('   absolute URLs as strings in our bundle (never requested, see B): ' + (urlList.join(' | ') || 'none'));
const breakdown = {};
for (const f of files) { const k = f.path.endsWith('.glb') ? 'models (.glb)' : /\.(webp|png|jpg|svg)$/.test(f.path) ? 'images' : /\.(mp3|ogg)$/.test(f.path) ? 'sounds' : /\.(woff2?|ttf)$/.test(f.path) ? 'fonts' : /\.wasm$/.test(f.path) ? 'wasm' : f.path === 'playgama-bridge.js' ? 'Playgama Bridge SDK' : /\.js$/.test(f.path) ? 'game code (.js)' : 'other'; breakdown[k] = (breakdown[k] ?? 0) + f.size; }

// ------------------------------------------------------------------ B. browser
say('\n== B. production build in the browser (real Playgama Bridge, local → platform "mock")');
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-precise-memory-info'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const external = [], errs = [], consoleErr = [], reqs = [];
page.on('request', (r) => { const u = new URL(r.url()); reqs.push(r.url()); if (u.protocol.startsWith('http') && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) external.push(r.url()); });
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') consoleErr.push(m.text()); });
const t0 = Date.now();
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr?.flow, null, { timeout: 90000 });
const tReady = Date.now() - t0;
await page.waitForFunction(() => window.__rr.platform.readySent, null, { timeout: 30000 });
await page.waitForTimeout(300);
const boot = await page.evaluate(() => {
  const r = window.__rr, p = r.platform, br = window.bridge;
  const res = performance.getEntriesByType('resource').filter((e) => e.startTime <= r.readyMs);
  const initial = res.reduce((t, e) => t + (e.encodedBodySize || e.transferSize || 0), 0) + (performance.getEntriesByType('navigation')[0]?.encodedBodySize ?? 0);
  const later = performance.getEntriesByType('resource').filter((e) => e.startTime > r.readyMs).map((e) => e.name.split('/').pop().split('?')[0]);
  return { viaBridge: !!p.b && p.b === br, name: p.name, sdk: br?.version, initialized: br?.isInitialized, platform: br?.platform?.id, readySent: p.readySent, loaderGone: !document.getElementById('loading'),
    readyMs: Math.round(r.readyMs), readyAt: Math.round(r.readyAt()), initialBytes: initial, lazy: later, audioCtx: !!r.audio.sys.ctx, lang: r.store.data.lang, v: r.store.data.v, screen: r.flow.screen };
});
ok('Playgama Bridge initialised; the game talks only to Bridge', boot.viaBridge && boot.initialized, { sdk: boot.sdk, platform: boot.platform });
ok('game_ready sent, and only after the loader is gone', boot.readySent && boot.loaderGone, { readySent: boot.readySent, loaderGone: boot.loaderGone });
should('playable < 5 s (YouTube SHOULD)', boot.readyMs < 5000, `first frame + input ${boot.readyMs} ms, game_ready ${boot.readyAt} ms after navigation start (headless desktop, local server, cold cache)`);
ok('initial download (before game ready) ≤ 15 MiB, aim ≤ 8 MiB', boot.initialBytes < 8 * MiB, mib(boot.initialBytes));
say('   loaded after game ready (lazy): ' + boot.lazy.join(', '));
ok('no AudioContext before the first input', !boot.audioCtx);
ok('language from the platform only, stored in the save', boot.lang === 'en', boot.lang);
// interactions: first tap, title (first launch rides L1), shop, a ride, pause
await page.mouse.click(195, 420);
await page.waitForTimeout(500);
const afterTap = await page.evaluate(() => ({ ctx: window.__rr.audio.sys.ctx?.state ?? null }));
ok('audio starts on the first input', afterTap.ctx === 'running', afterTap);
await page.evaluate(() => { const r = window.__rr; r.race.waitForGas = false; r.skipCountdown(); r.setAutopilot(true, 99); });
await page.waitForTimeout(8000);
// resize / rotate mid-ride: state kept
const before = await page.evaluate(() => ({ level: window.__rr.level.id, t: window.__rr.race.time, d: window.__rr.prog.distance, wallet: window.__rr.store.data.wallet }));
await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(1500);
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(1500);
const after = await page.evaluate(() => ({ level: window.__rr.level.id, t: window.__rr.race.time, d: window.__rr.prog.distance, wallet: window.__rr.store.data.wallet, w: document.getElementById('view').clientWidth }));
ok('rotation / resize mid-ride keeps the run (same level, clock and distance keep going)', after.level === before.level && after.t > before.t && after.d > before.d && after.w === 390, { before, after });
await page.evaluate(() => window.__rr.setAutopilot(false));
await page.evaluate(() => { window.__rr.flow.openShop('style'); });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__rr.flow.openTitle(); });
await page.waitForTimeout(1200);
// aspect ratios
for (const [tag, w, h] of [['9x21', 360, 840], ['9x16', 405, 720], ['3x4', 600, 800], ['1x1', 640, 640], ['4x3', 800, 600], ['16x9', 1280, 720], ['21x9', 1260, 540], ['32x9', 1600, 450]]) {
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(900);
  const m = await page.evaluate(() => { const c = document.getElementById('view').getBoundingClientRect(), se = document.scrollingElement;
    const over = [...document.querySelectorAll('.title button:not([hidden])')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1); }).map((b) => b.dataset.act || b.dataset.pu);
    return { fill: Math.round(c.width) === innerWidth && Math.round(c.height) === innerHeight, scroll: se.scrollHeight > innerHeight + 1 || se.scrollWidth > innerWidth + 1, over }; });
  await page.screenshot({ path: `${OUT}/screens/title_${tag}.png` });
  ok(`aspect ${tag} (${w}×${h}): fills the viewport, no page scroll, title buttons on screen`, m.fill && !m.scroll && m.over.length === 0, m);
}
const heap = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0);
ok('JS heap < 512 MB', heap > 0 && heap < 512 * MiB, mib(heap));
const save = await page.evaluate(() => { const d = window.__rr.store.data; return { now: JSON.stringify(d).length }; });
// worst case: everything owned, every level, every counter
const full = await page.evaluate(() => {
  const r = window.__rr, d = structuredClone(r.store.data);
  for (const l of r.LEVELS) { d.levels[l.id] = { best: 123.456, medal: 'gold', score: 999999, coins: 9999 }; d.medalPaid[l.id] = 3; d.fails[l.id] = 99; }
  const ids = []; for (let i = 0; i < 200; i++) ids.push('item_' + i);
  d.owned.push(...ids); for (const id of ids) { d.adProgress[id] = 4; d.tried[id] = 99999; }
  d.wallet = 999999999;
  return JSON.stringify(d).length;
});
ok('save data < 500 KiB (SHOULD) / 3 MiB (MUST)', full < 500 * KiB, `now ${save.now} B, worst case (200 items owned + tried + ad progress) ${full} B`);
ok('no external requests (load, first ride, shop, title, 8 aspect ratios)', external.length === 0, external.length ? external : `${reqs.length} requests, all local`);
ok('no page errors', errs.length === 0, errs);
ok('no console errors', consoleErr.length === 0, consoleErr);
await browser.close();

const fails = checks.filter((c) => !c.pass).length;
say(`\n${checks.length - fails}/${checks.length} checks passed (${checks.filter((c) => c.warn).length} SHOULD items as WARN)`);
say('\nbundle breakdown: ' + Object.entries(breakdown).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${mib(v)}`).join(' · '));
say('largest files: ' + files.slice(0, 10).map((f) => `${f.path} ${(f.size / KiB).toFixed(0)} KiB`).join(' · '));
writeFileSync(OUT + '/qa_submission.txt', lines.join('\n') + '\n');
writeFileSync(OUT + '/dist_files.json', JSON.stringify({ total, count: files.length, breakdown, files }, null, 1));
process.exit(fails ? 1 : 0);
