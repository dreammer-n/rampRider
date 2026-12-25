// M8 phase 1: the Bridge platform wrapper against a scriptable Bridge (scripts/test/bridge_mock.js, served in place of
// playgama-bridge.js). Checks: init order + game_ready + loading progress, language → save, save migration through Bridge
// storage, host pause (loop, race clock, audio, save flush), platform audio on/off, interstitial and rewarded ads
// (loop paused, audio suspended, input blocked, clean resume) for every outcome: completed, skipped, failed, rewarded
// after closed, host never answering, host pause overlapping an ad; leaderboard score on a finish.
// usage: node scripts/bridge_test.mjs [baseUrl] [outLog]
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/m8/phase1_bridge_test.txt';
const MOCK = readFileSync(new URL('./test/bridge_mock.js', import.meta.url), 'utf8');
const b = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });

const lines = [];
const log = (s) => { lines.push(s); console.log(s); };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

async function open(query = '', storeObj = null) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('**/playgama-bridge.js', (r) => r.fulfill({ contentType: 'application/javascript', body: MOCK }));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const qs = new URLSearchParams(query);
  qs.set('debug', '');
  if (storeObj) qs.set('mockstore', JSON.stringify(storeObj));
  await page.goto(`${BASE}?${qs.toString().replace('debug=', 'debug')}`);
  await page.waitForFunction(() => window.__rr?.flow && window.__rr.race && window.__mock.calls.includes('message:game_ready'), null, { timeout: 90000 });
  await page.waitForTimeout(800);
  return { ctx, page, errs };
}
const state = (page) => page.evaluate(() => {
  const r = window.__rr, s = r.audio.sys;
  return { loop: r.loop.paused, audible: s.audible, ctx: s.ctx?.state ?? 'none', gas: r.input.kb.held.gas, screen: r.flow.cur,
    race: r.race.state, time: +r.race.time.toFixed(3), calls: window.__mock.calls.slice() };
});
const wait = (page, ms) => page.waitForTimeout(ms);
/** a fresh player's first ride waits for the first press of gas (decision 2026-12-18): start it */
const go = async (page) => {
  await page.evaluate(() => { window.__rr.race.waitForGas = false; });
  await page.waitForFunction(() => window.__rr.race.state === 'running', null, { timeout: 20000 });
};
/** the audio context resumes a moment after the game does: wait for it instead of a fixed time (up to 3 s) */
const audioBack = (page) => page.waitForFunction(() => window.__rr.audio.sys.audible && window.__rr.audio.sys.ctx?.state === 'running', null, { timeout: 3000 }).catch(() => {});
const unlockAudio = async (page) => { await page.mouse.click(195, 420); await wait(page, 400); };

// ------------------------------------------------------------------ 1. start-up, language, fresh save
{
  log('\n== start-up (fresh player, platform youtube, language de)');
  const { ctx, page, errs } = await open();
  const s = await state(page);
  const c = s.calls;
  check('initialize() is the first Bridge call', c[0] === 'initialize', c.slice(0, 3).join(', '));
  const prog = c.filter((x) => x.startsWith('progress:')).map((x) => +x.split(':')[1]);
  check('loading progress reported 0..100, never decreasing', prog.length > 2 && prog.at(-1) === 100 && prog.every((v, i) => i === 0 || v >= prog[i - 1]), `${prog.length} updates, last ${prog.at(-1)}`);
  const ready = c.filter((x) => x === 'message:game_ready').length;
  check('game_ready sent exactly once, after the last progress update', ready === 1 && c.indexOf('message:game_ready') > c.lastIndexOf('progress:100'));
  const loaderGone = await page.evaluate(() => !document.getElementById('loading'));
  check('loader removed when game_ready went out', loaderGone);
  check('storage read in one get() with tryParseJson=false', c.includes('storage.get:save:false'));
  const sv = await page.evaluate(() => ({ v: window.__rr.store.data.v, lang: window.__rr.store.data.lang, st: window.__rr.store.loadState }));
  check('fresh save is v5 and stores the platform language', sv.v === 5 && sv.lang === 'de' && sv.st === 'fresh', JSON.stringify(sv));
  check('first launch goes straight to riding', s.screen === 'none' && ['countdown', 'running'].includes(s.race), `${s.screen} / ${s.race}`);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

// ------------------------------------------------------------------ 2. save migration through Bridge storage
{
  log('\n== save migration (Bridge storage holds older or broken saves)');
  const v1 = { levels: { 1: { best: 61.2, medal: 'silver' }, 2: { best: 70.4, medal: null } }, wallet: 230, owned: ['suit_navy', 'helmet_black', 'bike_blue', 'suit_red', 'cel_twerk'], equipped: { suit: 'suit_red' } };
  const v2 = { v: 2, levels: { 1: { best: 58.7, medal: 'gold', score: 3194, coins: 61 } }, wallet: 900, owned: ['suit_navy', 'helmet_black', 'bike_blue', 'cel_fist_pump', 'cel_dance'], equipped: { suit: 'suit_navy', helmet: 'helmet_black', bike: 'bike_blue', cel_bike: 'cel_fist_pump', cel_stand: 'cel_dance' }, settings: { music: 0.2, sfx: 0.9, autoThrottle: true, tilt: false, sensitivity: 1.2, quality: 'low' }, onboarded: true, medalPaid: { 1: 3 }, stats: { runs: 12, finishes: 4, playSec: 300 } };
  const cases = [
    ['v1 (M4) save', { save: JSON.stringify(v1) }, (d, st) => st === 'migrated' && d.v === 5 && !Object.keys(d.levels).length && !Object.keys(d.medalPaid).length && d.onboarded && d.wallet === 230 + 550 && !d.owned.includes('cel_twerk') && d.equipped.suit === 'suit_red'],
    ['v2 (M5–M7) save', { save: JSON.stringify(v2) }, (d, st) => st === 'migrated' && d.v === 5 && d.wallet === 900 && d.settings.quality === 'low' && d.settings.autoThrottle && d.stats.runs >= 12 && d.lang === 'de'],
    ['corrupt JSON', { save: '{"v":2,"wallet":12' }, (d, st) => st === 'repaired' && d.v === 5 && d.wallet === 0 && Object.keys(d.levels).length === 0],
    ['tampered fields', { save: JSON.stringify({ ...v2, wallet: -50, levels: { 1: { best: 'fast' }, x: 5 }, settings: { music: 9 }, equipped: { suit: 'not_owned' } }) }, (d, st) => st === 'migrated' && d.wallet === 0 && !d.levels['1'] && d.settings.music === 1 && d.equipped.suit === 'suit_navy'],
    ['v3 (M8 phase 1) save', { save: JSON.stringify({ ...v2, v: 3, lang: 'en' }) }, (d, st) => st === 'migrated' && d.v === 5 && d.equipped.cel_stand === 'cel_dance' && d.owned.includes('cel_thumbs_up') && d.daily.last === -1 && d.powerups.shield === 0 && d.firstGold === true],
    ['v4 save of the ten long levels: records go, cash, items and settings stay', { save: JSON.stringify({ ...v2, v: 4, lang: 'de', fails: { 4: 3 }, skipped: ['4'], powerups: { magnet: 2 }, medalPaid: { 1: 3, 6: 3 }, levels: Object.fromEntries([1, 2, 6, 10].map((i) => [i, { best: 50 + i, medal: 'gold', score: 1000 + i, coins: 60, splits: [10, 20] }])) }) },
      (d, st) => st === 'migrated' && !Object.keys(d.levels).length && !Object.keys(d.medalPaid).length && !Object.keys(d.fails).length && !d.skipped.length
        && d.wallet === 900 && d.owned.includes('cel_dance') && d.powerups.magnet === 2 && d.settings.quality === 'low' && d.stats.finishes === 4 && d.onboarded],
    ['v5 save with a best time on a short level', { save: JSON.stringify({ ...v2, v: 5, levels: { 1: { best: 47.7, medal: 'gold', score: 1, coins: 1, splits: [9] } } }) }, (d) => d.levels['1'].best === 47.7 && d.levels['1'].medal === 'gold' && d.levels['1'].splits.length === 1 && d.medalPaid['1'] === 3],
    ['not a string (host returned an object)', { save: { v: 3, wallet: 77, lang: 'fr' } }, (d, st) => d.v === 5 && d.wallet === 77 && d.lang === 'de'],
  ];
  for (const [name, store, ok] of cases) {
    const { ctx, page, errs } = await open('', store);
    const r = await page.evaluate(() => ({ d: window.__rr.store.data, st: window.__rr.store.loadState }));
    await wait(page, 1800);   // debounced write of the migrated save
    const written = await page.evaluate(() => { const s = window.__mock.store.save; try { return JSON.parse(s).v; } catch { return null; } });
    check(`${name} → v5`, ok(r.d, r.st) && errs.length === 0, `state ${r.st}, wallet ${r.d.wallet}, lang ${r.d.lang}`);
    check(`${name}: migrated save written back as v5`, written === 5);
    await ctx.close();
  }
}

// ------------------------------------------------------------------ 3. host pause + platform audio
{
  log('\n== host pause / resume and platform audio');
  const { ctx, page, errs } = await open();
  await unlockAudio(page);
  await go(page);
  await page.evaluate(() => { const s = window.__rr.store; s.data.stats.runs += 0; s.touch(); });
  let s = await state(page);
  check('riding: loop running, audio running', !s.loop && s.audible && s.ctx === 'running', `ctx ${s.ctx}`);
  await page.evaluate(() => window.__mock.emitPause(true));
  await wait(page, 300);
  const t0 = (await state(page)).time;
  await wait(page, 1000);
  s = await state(page);
  check('pause_state_changed(true): loop paused, race clock frozen', s.loop && s.time === t0, `clock ${t0} → ${s.time}`);
  check('pause_state_changed(true): audio muted and context suspended', !s.audible && s.ctx === 'suspended', `ctx ${s.ctx}`);
  check('pause_state_changed(true): save written and Bridge storage flushed', s.calls.includes('storage.set:save') && s.calls.includes('storage.flush'));
  await page.evaluate(() => window.__mock.emitPause(false));
  await audioBack(page);
  s = await state(page);
  check('pause_state_changed(false): loop and audio resume', !s.loop && s.audible && s.ctx === 'running', `ctx ${s.ctx}`);
  await page.evaluate(() => window.__mock.emitAudio(false));
  await wait(page, 300);
  s = await state(page);
  check('audio_state_changed(false): game muted, still playing', !s.audible && s.ctx === 'suspended' && !s.loop);
  await page.evaluate(() => window.__mock.emitAudio(true));
  await audioBack(page);
  s = await state(page);
  check('audio_state_changed(true): sound back', s.audible && s.ctx === 'running');
  check('no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open('mockaudio=0');
  await unlockAudio(page);
  const s = await state(page);
  check('host audio off at start: stays muted after the first tap', !s.audible && s.ctx !== 'running', `ctx ${s.ctx}`);
  await ctx.close();
}

// ------------------------------------------------------------------ 4. ads
async function adCase(page, name, kind, steps, expectReward, extra) {
  await page.evaluate((st) => { window.__mock.next = st; window.__mock.calls.length = 0; }, steps);
  const res = page.evaluate((k) => (k === 'rewarded' ? window.__rr.platform.showRewarded('double_coins') : window.__rr.platform.showInterstitial('level_completed').then(() => 'closed')), kind);
  const open = steps.some(([st]) => st === 'loading' || st === 'opened');
  await wait(page, 220);   // loading → opened
  // a busy computer can take longer: press nothing before the ad has paused the game (if it never does, the checks below fail)
  if (open) await page.waitForFunction(() => window.__rr.loop.paused && window.__rr.audio.sys.ctx?.state !== 'running', null, { timeout: 3000, polling: 20 }).catch(() => {});
  // input while the ad is open: key, HUD pause button, Escape (an ad skipped at once never opens: input stays normal)
  if (open) {
    await page.keyboard.down('w');
    await page.click('[data-act="pause"]', { force: true }).catch(() => {});
    await page.keyboard.press('Escape');
  }
  const during = await state(page), t0 = during.time;   // the game may run on until the ad starts loading, not after
  await wait(page, 300);
  const t1 = (await state(page)).time;
  if (extra) await extra(page);
  const r = await res;
  if (open) await page.keyboard.up('w');
  await audioBack(page);
  await wait(page, 100);
  const after = await state(page);
  if (open) {
    check(`${name}: loop paused, race clock frozen while open`, during.loop && t1 === t0, `clock ${t0} → ${t1}`);
    check(`${name}: audio suspended while open`, !during.audible && during.ctx !== 'running', `ctx ${during.ctx}`);
    check(`${name}: input blocked (W key, pause button, Escape ignored)`, !during.gas && during.screen === 'none');
  }
  check(`${name}: resolved ${kind === 'rewarded' ? 'reward=' + r : r}`, kind === 'rewarded' ? r === expectReward : r === 'closed');
  check(`${name}: game resumes cleanly (loop, audio, no stuck key)`, !after.loop && after.audible && after.ctx === 'running' && !after.gas && after.screen === 'none', `loop ${after.loop} ctx ${after.ctx} gas ${after.gas} screen ${after.screen}`);
  // input works again
  await page.keyboard.down('w'); await wait(page, 50);
  const g = await page.evaluate(() => window.__rr.input.kb.held.gas);
  await page.keyboard.up('w');
  check(`${name}: input works again after the ad`, g);
}
{
  log('\n== ads (loop, race clock, audio, input, result)');
  const { ctx, page, errs } = await open();
  await unlockAudio(page);
  await go(page);
  await adCase(page, 'interstitial shown', 'interstitial', [['loading', 50], ['opened', 100], ['closed', 900]]);
  await adCase(page, 'interstitial failed after loading', 'interstitial', [['loading', 50], ['failed', 900]]);
  await adCase(page, 'interstitial skipped by frequency limit', 'interstitial', [['failed', 20]]);
  await adCase(page, 'rewarded watched to the end', 'rewarded', [['loading', 50], ['opened', 100], ['rewarded', 800], ['closed', 100]], true);
  await adCase(page, 'rewarded closed early (skipped)', 'rewarded', [['loading', 50], ['opened', 100], ['closed', 800]], false);
  await adCase(page, 'rewarded failed', 'rewarded', [['loading', 50], ['failed', 900]], false);
  await adCase(page, "rewarded: 'rewarded' arrives just after 'closed'", 'rewarded', [['loading', 50], ['opened', 100], ['closed', 800], ['rewarded', 150]], true);
  await adCase(page, 'host pause overlapping an ad', 'interstitial', [['loading', 50], ['opened', 100], ['closed', 900]], undefined, async (p) => {
    await p.evaluate(() => window.__mock.emitPause(true));
    await wait(p, 900);   // the ad closes while the host is still paused
    const s = await state(p);
    check('host pause overlapping an ad: still paused after the ad closed', s.loop && !s.audible);
    await p.evaluate(() => window.__mock.emitPause(false));
  });
  // host never answers: the watchdog releases the game
  await page.evaluate(() => { window.__mock.next = [['loading', 50]]; });
  const t = Date.now();
  const r = await page.evaluate(() => window.__rr.platform.showRewarded('revive'));
  await audioBack(page);
  const s = await state(page);
  check('rewarded stuck in loading: released by the 12 s watchdog, no reward', r === false && !s.loop && s.audible, `${((Date.now() - t) / 1000).toFixed(1)} s`);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open('mockrewarded=0&mockinter=0');
  const r = await page.evaluate(async () => ({ sup: window.__rr.platform.rewardedSupported(), res: await window.__rr.platform.showRewarded('double_coins'), calls: window.__mock.calls.filter((c) => c.startsWith('show')) }));
  check('rewarded not supported: reported, never shown, no reward', !r.sup && r.res === false && r.calls.length === 0);
  await ctx.close();
}

// ------------------------------------------------------------------ 5. leaderboard on a finish
{
  log('\n== leaderboard (total of best stunt scores, sent on finish)');
  const { ctx, page, errs } = await open();
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks;
    r.loop.stop();
    r.race.waitForGas = false;
    r.skipCountdown();
    r.setAutopilot(true, 99);
    for (let i = 0; i < 60 * 240 && r.race.state !== 'finished'; i++) { H.step(1 / 60); if (i % 30 === 0) H.render(1, 1 / 60); }
  });
  await wait(page, 300);
  const r = await page.evaluate(() => ({ st: window.__rr.race.state, total: Object.values(window.__rr.store.data.levels).reduce((t, l) => t + (l.score ?? 0), 0), calls: window.__mock.calls.filter((c) => c.startsWith('setScore')) }));
  check('finish sends setScore(total_stunt_score, total)', r.st === 'finished' && r.calls.length === 1 && r.calls[0] === `setScore:total_stunt_score:${r.total}`, `${r.st}, ${r.calls.join(' ')}`);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open('mocklb=not_available');
  const n = await page.evaluate(() => { window.__rr.platform.sendScore(1234); return window.__mock.calls.filter((c) => c.startsWith('setScore')).length; });
  check('leaderboards not_available: no setScore', n === 0);
  await ctx.close();
}

// ------------------------------------------------------------------ 6. analytics: off, except load times on Playgama's own platform
{
  log('\n== analytics (off by default; load-time events only on platform playgama)');
  for (const [id, want] of [['playgama', 'analytics:load_timing'], ['youtube', ''], ['crazy_games', ''], ['mock', '']]) {
    const { ctx, page } = await open('mockid=' + id);
    const got = await page.evaluate(() => { window.__rr.platform.track('some_other_event', {}); return window.__mock.calls.filter((c) => c.startsWith('analytics')).join(' '); });
    check(`platform ${id}: ${want || 'nothing'} sent`, got === want, got || '(nothing)');
    await ctx.close();
  }
}

log(`\n${pass}/${pass + fail} checks passed`);
writeFileSync(OUT, lines.join('\n') + '\n');
await b.close();
process.exit(fail ? 1 : 0);
