// Milestone 5 flow test:
//  1. a recorded first launch in portrait phone: load → straight into L1 → ride (autopilot, real time) → finish →
//     results → level select → garage, then a reload (title, progress kept). Frames → <out>/recording/.
//  2. control hints (keyboard): shown on the first ride, each fades once used.
//  3. save robustness: fresh, corrupt JSON, v1 migration, tampered fields, maximum size, debounce / flush on pause.
//  4. interstitial placement rules (M8): none after the first level of a first session, none during a ride, one on NEXT
//     later (?adnow: the web stand-in's Bridge-like timing is off here; scripts/m8_test.mjs tests the timing).
// usage: node scripts/m5_flow.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const OUT = process.argv[3] ?? '../docs/reports/m5';
const REC = OUT + '/recording';
mkdirSync(REC, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const report = {};
const ok = (name, cond, detail) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); (report.checks ??= []).push({ name, pass: !!cond, detail }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(opts = {}, save) {
  const ctx = await browser.newContext({ viewport: opts.viewport ?? { width: 1280, height: 720 }, hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: 1 });
  if (save !== undefined) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('rr_save', s); sessionStorage.setItem('seeded', '1'); } }, save);
  const page = await ctx.newPage();
  const errs = [], ads = [], logs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { const t = m.text(); logs.push(t); const a = /fake interstitial '([^']+)'/.exec(t); if (a) ads.push(a[1]); });
  return { ctx, page, errs, ads, logs };
}
const ready = (page) => page.waitForFunction(() => window.__rr, null, { timeout: 90000 }).then(() => page.evaluate(() => { document.getElementById('debug').hidden = true; }));
const screen = (page) => page.evaluate(() => window.__rr.flow.screen);
const stored = (page) => page.evaluate(() => localStorage.getItem('rr_save'));
/** Rides the current level to the finish with fixed steps (loop stopped), then lets the real loop show the results. */
async function fastFinish(page) {
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks; r.loop.stop();
    r.race.waitForGas = false; r.skipCountdown(); r.setAutopilot(true, 99);
    let n = 0; while (r.race.state !== 'finished' && n < 60 * 300) { H.step(1 / 60); n++; if (n % 6 === 0) H.render(1, 0.1); }
    r.setAutopilot(false); r.loop.start();
  });
  await page.waitForFunction(() => window.__rr.flow.screen === 'results', null, { timeout: 20000 });
  await wait(600);
}

/** The first ride waits for GAS (2026-12-23): press it like a player until the clock runs. */
const go = async (page) => {
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__rr.race.state === 'running', null, { timeout: 10000 });
  await page.keyboard.up('KeyW');
};

// ---------------------------------------------------------------- 1. recorded first launch (portrait phone, touch)
{
  const { ctx, page, errs, ads, logs } = await open({ viewport: { width: 390, height: 844 }, touch: true });
  let k = 0; const shot = async (label) => page.screenshot({ path: `${REC}/${String(++k).padStart(2, '0')}_${label}.png` });
  const t0 = Date.now();
  await page.goto(BASE + '?debug&web');
  await wait(250); await shot('loading');
  await page.waitForFunction(() => window.__rr || (document.getElementById('loadPct')?.textContent && parseInt(document.getElementById('loadPct').textContent) >= 40), null, { timeout: 60000 }).catch(() => {});   // (loading may already be over)
  await shot('loading');
  await ready(page);
  const tReady = Date.now() - t0;
  const drivable = logs.map((l) => /drivable (\d+) ms after navigation start/.exec(l)).find(Boolean);
  await shot('first_ride_countdown');
  const first = await page.evaluate(() => ({ screen: window.__rr.flow.screen, level: window.__rr.level.id, hints: document.querySelectorAll('#ctlHints .ch').length, state: window.__rr.race.state }));
  ok('first launch goes straight into L1 (no menu)', first.screen === 'none' && first.level === '1', first);
  ok('control hints shown on the first ride', first.hints > 0, first.hints);
  await go(page);
  const tRun = Date.now() - t0;
  report.timeToFirstRide = { navToDrivableMs: drivable ? +drivable[1] : null, navToReadyHookMs: tReady, navToGoMs: tRun };
  ok('time to first ride (nav → GO) < 15 s', tRun < 15000, report.timeToFirstRide);
  await page.evaluate(() => window.__rr.setAutopilot(true, 99));
  // ride in real time, a frame every ~5 s
  for (let i = 0; i < 16; i++) {
    await wait(i === 0 ? 1500 : 4000);
    const st = await page.evaluate(() => window.__rr.race.state);
    await shot(st === 'finished' ? 'finish' : 'ride');
    if (st === 'finished') break;
  }
  await page.waitForFunction(() => window.__rr.flow.screen === 'results', null, { timeout: 60000 });
  await page.evaluate(() => window.__rr.setAutopilot(false));
  await wait(400); await shot('results');
  await wait(1600); await shot('results');
  const afterFinish = JSON.parse(await stored(page) ?? 'null');
  ok('finish is saved at once (level 1 record, coins, onboarded)', !!afterFinish?.levels?.['1'] && afterFinish.wallet > 0 && afterFinish.onboarded, afterFinish && { l1: afterFinish.levels['1'], wallet: afterFinish.wallet });
  await page.click('.results [data-act=levels]'); await wait(1400); await shot('level_select');
  ok('results → level select', (await screen(page)) === 'levels');
  await page.evaluate(() => document.querySelector('.levels .ls-track').scrollBy({ left: 400, behavior: 'smooth' })); await wait(1200); await shot('level_select_l2');
  await page.click('.levels [data-act=back]'); await wait(1400);
  // M8: after the first finished level the daily reward opens by itself once per session
  const daily = (await screen(page)) === 'daily';
  ok('daily reward opens by itself once level 1 is finished', daily);
  if (daily) { await shot('daily'); await page.click('.daily [data-act=claim]'); await wait(1900); }
  await shot('title');
  await page.click('.title [data-act=garage]'); await wait(1400); await shot('garage');
  // M8: the garage holds owned items only; MORE IN SHOP opens the shop on the same group, tapping an item previews it
  await page.click('.garage [data-a=shop]'); await wait(1200);
  ok('garage → MORE IN SHOP opens the shop', (await screen(page)) === 'shop');
  await page.click('.shop .g-item:nth-child(3)'); await wait(900); await shot('shop_preview');
  ok('no interstitial in the first session minute', ads.length === 0, ads);
  // reload: title (not a ride), progress and coins kept
  await page.click('.shop [data-act=back]'); await wait(300);
  const walletBefore = await page.evaluate(() => window.__rr.store.data.wallet);   // finish + the daily reward
  await page.reload(); await ready(page); await wait(1500); await shot('reload_title');
  const re = await page.evaluate(() => ({ screen: window.__rr.flow.screen, wallet: window.__rr.store.data.wallet, state: window.__rr.store.loadState, label: document.querySelector('.title')?.textContent.replace(/\s+/g, ' ').trim() }));
  ok('reload: title screen, progress kept', re.screen === 'title' && re.wallet === walletBefore && re.state === 'ok', re);
  ok('no page errors (recording)', errs.length === 0, errs);
  report.recordingFrames = k;
  await ctx.close();
}

// ---------------------------------------------------------------- 2. control hints fade when used (keyboard)
{
  const { ctx, page } = await open();
  await page.goto(BASE + '?debug&web'); await ready(page);
  const before = await page.evaluate(() => document.querySelectorAll('#ctlHints .ch.used').length);
  await go(page); await page.keyboard.down('KeyW'); await wait(700); await page.keyboard.up('KeyW');
  const afterGas = await page.evaluate(() => [...document.querySelectorAll('#ctlHints .ch')].map((e) => e.className + ':' + e.textContent.trim()));
  await page.keyboard.down('KeyA'); await wait(400); await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyS'); await wait(400); await page.keyboard.up('KeyS');
  await wait(800);
  const gone = await page.evaluate(() => { const e = document.getElementById('ctlHints'); return !e || e.hidden || getComputedStyle(e).opacity === '0' || e.querySelectorAll('.ch:not(.used)').length === 0; });
  ok('keyboard hints: none used at start, gas hint fades after W', before === 0 && afterGas.some((c) => /used/.test(c) && /GAS/.test(c)), afterGas);
  ok('keyboard hints: all gone after gas, steer and brake', gone);
  await ctx.close();
}

// ---------------------------------------------------------------- 3. save robustness
const saveCase = async (name, raw, check) => {
  const { ctx, page, errs } = await open({}, raw);
  await page.goto(BASE + '?debug&web'); await ready(page); await wait(400);
  const d = await page.evaluate(() => ({ state: window.__rr.store.loadState, data: window.__rr.store.data, screen: window.__rr.flow.screen }));
  const res = check(d);
  ok(`save: ${name}`, res && errs.length === 0, { loadState: d.state, screen: d.screen, errs });
  await ctx.close();
  return d;
};
await saveCase('fresh → first ride', undefined, (d) => d.state === 'fresh' && d.screen === 'none' && d.data.wallet === 0);
await saveCase('corrupt JSON → repaired defaults, game boots', '{"v":2,"wallet":12', (d) => d.state === 'repaired' && d.data.wallet === 0 && Object.keys(d.data.levels).length === 0);
await saveCase('v1 → migrated (cash, settings kept; records of the long levels dropped)',
  JSON.stringify({ v: 1, levels: { 1: { best: 60.1, medal: 'gold', score: 1200, coins: 40 } }, wallet: 300, settings: { music: 0.2 } }),
  (d) => d.state === 'migrated' && d.data.v === 5 && d.data.wallet === 300 && !Object.keys(d.data.levels).length && !Object.keys(d.data.medalPaid).length && d.data.onboarded && d.data.settings.music === 0.2 && d.screen === 'title');
await saveCase('tampered fields → clamped / dropped',
  JSON.stringify({ v: 5, wallet: -50, levels: { 1: { best: -3 }, 2: { best: 'x' }, '../x': { best: 5 }, 3: { best: 80, medal: 'platinum', score: 1e12 } },
    owned: ['suit_navy', 7, 'x'.repeat(60)], equipped: { suit: 'suit_red', helmet: 'helmet_black' }, settings: { music: 9, quality: 'ultra', sensitivity: -4 }, onboarded: 'yes' }),
  (d) => d.state === 'repaired' && d.data.wallet === 0 && Object.keys(d.data.levels).join() === '1,3' && d.data.levels['1'].best === 0 && d.data.levels['1'].medal === null && d.data.levels['3'].medal === null && d.data.levels['3'].score === 1e9
    && d.data.equipped.suit === 'suit_navy' && d.data.settings.music === 1 && d.data.settings.quality === 'auto' && d.data.settings.sensitivity === 0.5 && !d.data.owned.includes(7));
{
  const { ctx, page } = await open();
  await page.goto(BASE + '?debug&web'); await ready(page);
  const size = await page.evaluate(() => {
    const r = window.__rr, d = r.store.data;
    for (const l of r.LEVELS) d.levels[l.id] = { best: 123.456, medal: 'gold', score: 999999, coins: 9999 };
    for (const l of r.LEVELS) d.medalPaid[l.id] = 3;
    for (const id of ['suit_graphite', 'suit_hazard', 'suit_red', 'suit_olive', 'suit_teal', 'suit_white', 'suit_purple', 'suit_sand', 'helmet_white', 'helmet_stripe', 'helmet_twin', 'helmet_split', 'helmet_gold', 'bike_orange', 'bike_red', 'bike_lime', 'bike_white']) if (!d.owned.includes(id)) d.owned.push(id);
    d.wallet = 999999999; d.stats = { runs: 1e6, finishes: 1e6, playSec: 1e8 };
    return JSON.stringify(d).length;
  });
  report.maxSaveBytes = size;
  ok('save: everything filled stays far below 100 KB', size < 100 * 1024, size + ' bytes');
  // debounce: a change is written ~1.5 s later, not at once; pause flushes at once
  await go(page);
  const w0 = await stored(page);
  await page.evaluate(() => { window.__rr.store.data.wallet = 4242; window.__rr.store.touch(); });
  await wait(500); const w1 = await stored(page);
  await wait(1500); const w2 = await stored(page);
  ok('save: debounced (not written at 0.5 s, written by 2 s)', w1 === w0 && JSON.parse(w2).wallet === 4242);
  await page.evaluate(() => { window.__rr.store.data.wallet = 4343; window.__rr.store.touch(); window.__rr.flow.requestPause(); });
  await wait(100); const w3 = await stored(page);
  ok('save: pause flushes at once', JSON.parse(w3).wallet === 4343, JSON.parse(w3).wallet);
  await ctx.close();
}

// ---------------------------------------------------------------- 4. interstitial gating
{
  const { ctx, page, ads, errs } = await open();
  await page.goto(BASE + '?debug&web&adnow'); await ready(page);
  const riding = [];
  await fastFinish(page); // L1 of a first session
  riding.push(ads.length);
  await page.click('.results [data-act=next]'); await wait(800);
  // `adnow` switches the frequency limit off: every break asks for an ad (timing is Bridge's: decisions 2026-12-15 / 12-18; limits: m8_test)
  ok('ads: one at the break after level 1', ads.join() === 'level_completed', ads);
  await fastFinish(page); // L2
  riding.push(ads.length);
  ok('ads: none during the ride', riding.join() === '0,1', riding);
  await page.click('.results [data-act=next]'); await wait(800);
  ok('ads: one more at the break after level 2', ads.join() === 'level_completed,level_completed', ads);
  ok('no page errors (ads)', errs.length === 0, errs);
  await ctx.close();
}

await browser.close();
const fails = report.checks.filter((c) => !c.pass).length;
console.log(`\n${report.checks.length - fails}/${report.checks.length} checks passed`);
writeFileSync(OUT + '/flow_test.json', JSON.stringify(report, null, 1));
process.exit(fails ? 1 : 0);
