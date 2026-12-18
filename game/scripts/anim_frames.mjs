// Frame strips of every rider clip in the game (pre-M6 celebrations report).
// For each clip: frames at even times through the clip, rendered by the game itself (loop stopped, fixed 1/30 s
// render steps, so the crossfades and IK fades are real). Upper clips play on the parked bike over the live ride pose,
// full clips standing beside the bike at its stand_point. Also a blend strip (idle → celebration → idle) per mode.
// usage: node scripts/anim_frames.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:5173/';
const OUT = process.argv[3] ?? '../docs/reports/pre_m6/frames';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: { width: 420, height: 560 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem('rr_save', JSON.stringify({ v: 2, onboarded: true, wallet: 9000, levels: { 1: { best: 60, medal: 'gold' } } })));
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(BASE + '?debug&animtest');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
await page.evaluate(() => {
  const r = window.__rr;
  r.flow.openTitle();
  r.loop.stop();
  for (const id of ['ui', 'debug', 'animtest', 'hud', 'icons']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; }
  r.menuCam.speed = 0;
  // fixed framing per mode (bike: 3/4 front-left; standing: facing her)
  window.__cam = (stand) => {
    const m = r.menuCam;
    m.set(stand ? -0.42 : -0.75, stand ? 3.3 : 3.7, stand ? 1.05 : 1.2, { x: 0, y: 0 }, { x: 0, y: 0 }, stand ? 0.95 : 1.05);
    m.snapFocus();
  };
  window.__adv = (sec) => { const H = r.loop.hooks; const n = Math.round(sec * 30); for (let i = 0; i < n; i++) H.render(1, 1 / 30); };
});
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const clips = await page.evaluate(() => [...window.__rr.show.anim.clips].map(([n, c]) => ({ n, dur: c.dur, layer: c.meta.layer, loop: c.meta.loop })));
const index = [];
for (const c of clips) {
  const stand = c.layer === 'full';
  await page.evaluate(([n, s]) => { window.__rr.show.debugPlay(n, 1, false); window.__cam(s); window.__adv(0.02); }, [c.n, stand]);
  const N = 6, times = [];
  for (let k = 0; k < N; k++) {
    const t = (c.dur * k) / (N - 1);
    times.push(+t.toFixed(2));
    await page.evaluate(([dt]) => window.__adv(dt), [k === 0 ? 0 : c.dur / (N - 1) - (k === N - 1 ? 0.04 : 0)]);
    await shot(`${c.n}_${k}`);
  }
  index.push({ ...c, times });
}
// blend strips: idle → clip → idle, 0.1 s apart around the fades
for (const [clip, stand] of [['cel_wave', false], ['stand_thumbs_up', true]]) {
  await page.evaluate(([s]) => { const r = window.__rr; r.show.debugClear(); r.flow.openTitle(); if (s) r.flow.openGarage(); window.__cam(s); window.__adv(1.0); }, [stand]);
  await page.evaluate(([n]) => window.__rr.show.anim.play(n, { loop: false }), [clip]);
  const tl = [0, 0.1, 0.2, 0.3, 0.5, 1.2];
  let prev = 0; const log = [];
  for (const t of tl) { await page.evaluate(([d]) => window.__adv(d), [t - prev]); prev = t; log.push(await page.evaluate(() => window.__rr.show.anim.weights)); await shot(`blend_${clip}_${t.toFixed(1)}`); }
  index.push({ blend: clip, times: tl, weights: log });
}
writeFileSync(`${OUT}/index.json`, JSON.stringify({ index, errs }, null, 1));
console.log('clips', clips.length, 'errors', errs);
await browser.close();
