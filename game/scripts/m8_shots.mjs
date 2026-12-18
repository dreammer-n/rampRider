// M8 phase 2/3 screenshots: title (portrait + landscape), every shop tab, an item preview, garage, daily reward, results with
// DOUBLE + try-a-celebration, revive prompt, skip offer, power-up strip, BOOSTED RUN results.
// usage: node scripts/m8_shots.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/m8/phase2';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errs = [];

/** a returning player: level 1–3 finished, some cash, a few owned items and power-ups */
const SAVE = {
  v: 4, wallet: 2450, onboarded: true, levels: { 1: { best: 52.1, medal: 'gold', score: 2100, coins: 80 }, 2: { best: 61.4, medal: 'silver', score: 1800, coins: 70 }, 3: { best: 70.2, medal: 'bronze', score: 900, coins: 40 } },
  owned: ['suit_navy', 'suit_red', 'helmet_black', 'helmet_stripe', 'bike_blue', 'bike_orange', 'cel_fist_pump', 'cel_thumbs_up', 'cel_wave', 'gloves_black', 'boots_black', 'rims_silver', 'trail_none', 'trail_vapor', 'rider_f01'],
  equipped: { rider: 'rider_f01', suit: 'suit_navy', helmet: 'helmet_black', gloves: 'gloves_black', boots: 'boots_black', bike: 'bike_blue', rims: 'rims_silver', trail: 'trail_none', cel_bike: 'cel_fist_pump', cel_stand: 'cel_thumbs_up' },
  stats: { runs: 6, finishes: 3, playSec: 200 }, firstGold: true, adProgress: { cel_hiphop: 1, cel_dance: 2 },
  powerups: { magnet: 2, double: 1, revive: 0, shield: 1, nitro: 0 }, daily: { last: -1, streak: 0 }, freeCash: { day: 0, count: 0 },
  tried: {}, fails: {}, skipped: [], celOffer: { since: 2, last: false }, medalPaid: {}, lang: 'en',
};

async function open(vp, extra = '') {
  const page = await browser.newPage({ viewport: vp });
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('rr_save', JSON.stringify(s)); sessionStorage.setItem('seeded', '1'); } }, SAVE);
  await page.goto(BASE + '?debug&web&ads&fakead=300' + extra);
  await page.waitForFunction(() => window.__rr?.flow?.screen === 'title' || window.__rr?.flow?.screen === 'daily', null, { timeout: 90000 });
  await page.evaluate(() => { document.getElementById('debug').hidden = true; });
  await page.waitForTimeout(1200);
  return page;
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const click = (page, sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel);

for (const [tag, vp] of [['portrait', { width: 390, height: 844 }], ['landscape', { width: 844, height: 390 }]]) {
  const page = await open(vp);
  // the daily reward opens by itself for a returning player
  await page.waitForTimeout(2200);
  await shot(page, `daily_${tag}`);
  await page.evaluate(() => window.__rr.flow.openTitle());
  await page.waitForTimeout(1300);
  await click(page, '.title [data-pu=magnet]');
  await click(page, '.title [data-pu=shield]');
  await page.waitForTimeout(500);
  await shot(page, `title_${tag}`);
  if (tag === 'portrait') {
    for (const t of ['riders', 'outfits', 'bikes', 'style', 'powerups', 'cash']) {
      await page.evaluate((t) => window.__rr.flow.openShop(t), t);
      await page.waitForTimeout(1300);
      await shot(page, `shop_${t}`);
    }
    // item preview: a locked standing celebration plays on the turntable
    await page.evaluate(() => window.__rr.flow.openShop('style', 'STANDING', 'cel_hiphop'));
    await page.waitForTimeout(2200);
    await shot(page, 'shop_preview_celebration');
    await page.evaluate(() => window.__rr.flow.openShop('riders', 'BUNDLES', 'bundle_neon'));
    await page.waitForTimeout(1500);
    await shot(page, 'shop_preview_bundle');
    await page.evaluate(() => window.__rr.flow.openGarage());
    await page.waitForTimeout(1500);
    await shot(page, 'garage');
    // a ride with the vapor trail: track cash ahead, the trail behind
    await page.evaluate(() => { const r = window.__rr, d = r.store.data; d.equipped.trail = 'trail_vapor'; r.flow.ride(r.LEVELS[0]); r.skipCountdown(); r.setAutopilot(true, 99); });
    for (let i = 0; i < 3; i++) { await page.waitForTimeout(i ? 2600 : 3500); await shot(page, `ride_cash_${i + 1}`); }
  } else {
    await page.evaluate(() => window.__rr.flow.openShop('outfits'));
    await page.waitForTimeout(1500);
    await shot(page, 'shop_landscape');
    await page.evaluate(() => window.__rr.flow.openGarage());
    await page.waitForTimeout(1500);
    await shot(page, 'garage_landscape');
  }
  await page.close();
}
console.log(errs.length ? 'errors: ' + [...new Set(errs)].join(' | ') : 'no page errors');
await browser.close();
