// Pre-M6 celebrations: FPS / CPU impact of the clip player, plus screenshots of the finish-line celebration, the garage
// MOVES tab and the results screen. usage: node scripts/anim_report.mjs [baseUrl] [outDir] [cpuThrottle]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const OUT = process.argv[3] ?? '../docs/reports/pre_m6';
const THROTTLE = +(process.argv[4] ?? 4);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};

async function open(w, h, save) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript((s) => localStorage.setItem('rr_save', s), JSON.stringify(save));
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?debug');
  await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
  await page.evaluate(() => { document.getElementById('debug').hidden = true; });
  return { ctx, page, errs };
}
const owned = ['suit_navy', 'helmet_black', 'bike_blue', 'cel_fist_pump', 'cel_thumbs_up', 'cel_wave', 'cel_dance', 'cel_arms_up'];

// ---------------------------------------------------------------- 1. perf: rider update cost and fps, with / without clips
{
  const { page, errs } = await open(390, 844, { v: 2, onboarded: true, wallet: 9000, owned });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  await page.evaluate(() => {
    const r = window.__rr, rig = r.rider, orig = rig.update.bind(rig);
    window.__acc = { ms: 0, n: 0 };
    rig.update = (...a) => { const t = performance.now(); orig(...a); window.__acc.ms += performance.now() - t; window.__acc.n++; };
  });
  const measure = async (label, setup) => {
    await page.evaluate(setup);
    await wait(1500);
    const res = await page.evaluate(() => new Promise((res) => {
      window.__acc.ms = 0; window.__acc.n = 0;
      let frames = 0; const t0 = performance.now();
      const f = () => { frames++; if (performance.now() - t0 < 4000) requestAnimationFrame(f); else res({ fps: frames / ((performance.now() - t0) / 1000), riderMs: window.__acc.ms / Math.max(1, window.__acc.n) }); };
      requestAnimationFrame(f);
    }));
    report[label] = { fps: +res.fps.toFixed(1), riderUpdateMs: +res.riderMs.toFixed(3) };
    console.log(label, report[label]);
  };
  await measure('title: no clip (ride pose only)', () => { const r = window.__rr; r.flow.openTitle(); r.show.debugClear(); });
  await measure('title: sit_idle (upper layer)', () => { const r = window.__rr; r.flow.openTitle(); });
  await measure('title: cel_arms_up (upper, both hands free)', () => { const r = window.__rr; r.show.debugPlay('cel_arms_up', 0.4, true); });
  await measure('garage: stand_idle (full body)', () => { const r = window.__rr; r.flow.openGarage(); });
  await measure('garage: stand_dance (full body)', () => { const r = window.__rr; r.show.debugPlay('stand_dance', 1, true); });
  report.throttle = THROTTLE;
  report.perfErrors = errs;
  await page.context().close();
}

// ---------------------------------------------------------------- 2. screenshots (portrait phone)
{
  const { page, errs } = await open(390, 844, { v: 2, onboarded: true, wallet: 9000, owned, equipped: { cel_bike: 'cel_wave' } });
  // finish line: ride L1 to the line with fixed steps, then show the celebration while she rolls out
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks; r.flow.ride(r.level); r.loop.stop();
    r.skipCountdown(); r.setAutopilot(true, 99);
    let n = 0; while (r.race.state !== 'finished' && n < 60 * 300) { H.step(1 / 60); n++; if (n % 6 === 0) H.render(1, 0.1); }
    r.setAutopilot(false);
    window.__adv = (s) => { for (let i = 0; i < Math.round(s * 60); i++) { H.step(1 / 60); if (i % 2 === 0) H.render(1, 1 / 30); } };
    for (const id of ['animtest']) { const e = document.getElementById(id); if (e) e.remove(); }
  });
  for (const t of [0.5, 0.9, 1.4]) {
    await page.evaluate(([d]) => window.__adv(d), [t === 0.5 ? 0.5 : t === 0.9 ? 0.4 : 0.5]);
    await page.screenshot({ path: `${OUT}/finish_${t.toFixed(1)}s.png` });
  }
  report.finishClip = await page.evaluate(() => window.__rr.show.anim.weights);
  await page.evaluate(() => { const r = window.__rr; window.__adv(3); r.loop.start(); });
  await page.waitForFunction(() => window.__rr.flow.screen === 'results', null, { timeout: 20000 });
  await wait(2500);
  await page.screenshot({ path: `${OUT}/results_gold_dance.png` });
  report.resultsClip = await page.evaluate(() => window.__rr.show.anim.weights);
  // garage MOVES tab
  await page.evaluate(() => window.__rr.flow.openGarage());
  await wait(800);
  await page.locator('.garage [data-tabs] button', { hasText: 'MOVES' }).first().click();
  await wait(1400);
  await page.screenshot({ path: `${OUT}/garage_moves.png` });
  // tap a locked standing move (preview plays even when locked)
  await page.locator('.garage .g-item[aria-label="SILLY DANCE"]').click();
  await wait(1300);
  await page.screenshot({ path: `${OUT}/garage_preview_silly.png` });
  report.garageClip = await page.evaluate(() => window.__rr.show.anim.weights);
  await page.evaluate(() => window.__rr.flow.openTitle());
  await wait(1500);
  await page.screenshot({ path: `${OUT}/title_sit_idle.png` });
  report.screenshotErrors = errs;
  await page.context().close();
}
writeFileSync(`${OUT}/perf_anims.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await browser.close();
