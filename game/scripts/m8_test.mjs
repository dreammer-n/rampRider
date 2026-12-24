// Milestone 8 phase 3 test (production build, web stand-in):
//  1. reward / economy rules (pure functions over a save object, run in the page): daily streak, free cash cap, try-once,
//     skip offer, celebration offer cadence, first-gold gift, power-ups, interstitial placement rule, payout (medal bonus
//     once per medal), ad unlocks
//  2. interstitial frequency (Bridge-like timing in the web stand-in + our placement rules) → frequency_log.txt
//  3. boosted-run rule: time-affecting power-ups → no medal / record / leaderboard, cash still paid; magnet + double are not boosted
//  4. revive, shield, nitro in a ride
//  5. screenshots: results with DOUBLE + try-a-celebration, tried, first gold NEW CELEBRATION, revive prompt, skip offer,
//     daily reward streak, BOOSTED RUN results
// usage: node scripts/m8_test.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/m8/phase3';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const checks = [];
const ok = (name, cond, detail) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); checks.push({ name, pass: !!cond, detail }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const RETURNING = {
  v: 4, wallet: 2450, onboarded: true,
  // (v = track version, save.ts TRACK_VERSION: times without it are from the old tracks and are reset on load)
  levels: { 1: { best: 52.1, medal: 'gold', score: 2100, coins: 80, v: 2 }, 2: { best: 61.4, medal: 'silver', score: 1800, coins: 70, v: 2 }, 3: { best: 70.2, medal: 'bronze', score: 900, coins: 40, v: 2 } },
  stats: { runs: 6, finishes: 3, playSec: 200 }, firstGold: true, powerups: { magnet: 2, double: 1, revive: 1, shield: 1, nitro: 1 },
  daily: { last: -1, streak: 0 }, celOffer: { since: 0, last: false },
};

async function open(save, q = '', vp = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('rr_save', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(save));
  const page = await ctx.newPage();
  const errs = [], logs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { logs.push({ t: Date.now(), text: m.text() }); if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(BASE + '?debug&web' + q);
  await page.waitForFunction(() => window.__rr?.flow, null, { timeout: 90000 });
  await page.evaluate(() => { document.getElementById('debug').hidden = true; });
  await wait(500);
  return { ctx, page, errs, logs };
}
/** Rides the current level to the finish with fixed steps (loop stopped), then lets the real loop show the results. */
async function fastFinish(page) {
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks; r.loop.stop();
    r.race.waitForGas = false; r.skipCountdown(); r.setAutopilot(true, 99);
    let n = 0; while (r.race.state !== 'finished' && n < 60 * 300) {
      H.step(1 / 60); n++; if (n % 6 === 0) H.render(1, 0.1);
      // a revive prompt holds the respawn until it is answered: decline, like a player tapping NO THANKS
      if (r.revive.isOpen) document.querySelector('.revive [data-act=no]').click();
    }
    r.setAutopilot(false); r.loop.start();
    if (r.race.state !== 'finished') throw new Error(`level ${r.level.id} not finished after 300 s, at ${Math.round(r.prog.distance)} m`);
  });
  await page.waitForFunction(() => window.__rr.flow.screen === 'results', null, { timeout: 20000 });
  await wait(700);
}
const ride = (page, id) => page.evaluate((id) => { const r = window.__rr; r.flow.ride(r.LEVELS.find((l) => l.id === id)); }, id);
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

// ------------------------------------------------------------------ 1. rules
{
  const { ctx, page, errs } = await open(RETURNING);
  const r = await page.evaluate(() => {
    const R = window.__rr.rules, base = window.__rr.store.data;
    const fresh = () => {
      const d = structuredClone(base);
      Object.assign(d, { wallet: 0, daily: { last: -1, streak: 0 }, freeCash: { day: 0, count: 0 }, tried: {}, fails: {}, skipped: [], levels: {},
        celOffer: { since: 0, last: false }, firstGold: false, adProgress: {}, powerups: { magnet: 0, double: 0, revive: 0, shield: 0, nitro: 0 },
        owned: base.owned.filter((id) => ['suit_navy', 'helmet_black', 'gloves_black', 'boots_black', 'bike_blue', 'rims_silver', 'trail_none', 'cel_fist_pump', 'cel_thumbs_up', 'rider_f01'].includes(id)) });
      return d;
    };
    const out = {};
    // daily streak
    let d = fresh();
    const s1 = R.dailyStatus(d, 100), c1 = R.claimDaily(d, false, 100), s1b = R.dailyStatus(d, 100);
    const c2 = R.claimDaily(d, true, 101);           // next day, doubled
    const c3 = R.claimDaily(d, false, 103);          // one day missed: streak kept (grace)
    const st4 = R.dailyStatus(d, 106);                // three days missed: back to day 1
    out.daily = { s1, c1, again: s1b.ready, c2, streak2: 2, c3, after3: d.daily.streak, resetDay: st4.day };
    d = fresh(); for (let i = 0; i < 7; i++) R.claimDaily(d, false, 200 + i);
    out.daily.day8 = R.dailyStatus(d, 207).day; out.daily.wallet7 = d.wallet;
    // free cash cap
    d = fresh(); const got = []; for (let i = 0; i < 6; i++) got.push(R.takeFreeCash(d, 300));
    out.free = { got, nextDay: R.freeCashLeft(d, 301) };
    // try once per item per day
    d = fresh(); const it = R.itemById('suit_red');
    out.tryOnce = [R.canTry(d, it, 400), (R.markTried(d, it, 400), R.canTry(d, it, 400)), R.canTry(d, it, 401)];
    // skip after 3 failed attempts
    d = fresh(); const sk = []; for (let i = 0; i < 3; i++) { R.levelFailed(d, '4'); sk.push(R.canSkip(d, '4')); }
    R.skipLevel(d, '4'); sk.push(R.canSkip(d, '4'), d.skipped.includes('4'));
    out.skip = sk;
    // celebration offer cadence (rewarded on): at most once per 3 finishes, never twice in a row
    d = fresh(); const seq = []; for (let i = 0; i < 9; i++) seq.push(!!R.celebrationOffer(d, true, () => 0.3));
    const none = []; d = fresh(); for (let i = 0; i < 6; i++) none.push(!!R.celebrationOffer(d, false));
    out.offer = { seq, none };
    // first gold gift once
    d = fresh(); const g1 = R.firstGoldGift(d, () => 0), g2 = R.firstGoldGift(d, () => 0);
    out.gift = { first: g1?.id ?? null, owned: g1 ? d.owned.includes(g1.id) : false, second: g2 };
    // power-ups
    d = fresh(); d.wallet = 100; out.power = [R.buyPowerup(d, 'magnet'), d.wallet, d.powerups.magnet, R.buyPowerup(d, 'shield')];
    // interstitial placement rule
    const A = R.interstitialAllowed;
    out.inter = [A({ riding: false }), A({ riding: true })];
    // payout: finish 50 + medal + track + stunts; boosted: no medal bonus; double ×2
    d = fresh(); const p1 = R.payout(d, 'gold', 40, 30, { boosted: false, double: false });
    const p2 = R.payout(d, 'gold', 40, 30, { boosted: true, double: false });
    const p3 = R.payout(d, 'silver', 40, 30, { boosted: false, double: true });
    // the medal bonus is paid once per medal: silver, then gold pays the difference, then gold again pays none
    const m1 = R.payout(d, 'silver', 0, 0, { boosted: false, double: false, id: '1' }, { prevMedalRank: 0 });
    const m2 = R.payout(d, 'gold', 0, 0, { boosted: false, double: false, id: '1' }, { prevMedalRank: 2 });
    const m3 = R.payout(d, 'gold', 0, 0, { boosted: false, double: false, id: '1' }, { prevMedalRank: 3 });
    out.payout = { p1: p1.total, p2: p2.total, p3: p3.total, silver: m1.medal, upgrade: m2.medal, again: m3.medal, gold: p1.medal };
    // unlock by ads: progress saved, unlocks at the tier's count; buying
    d = fresh(); const hip = R.itemById('cel_hiphop'), dance = R.itemById('cel_dance');
    const a1 = R.addAdView(d, hip), prog1 = d.adProgress.cel_hiphop, a2 = R.addAdView(d, hip), a3 = R.addAdView(d, hip);
    out.ads = { a1, prog1, a3, owned: d.owned.includes('cel_hiphop'), progAfter: d.adProgress.cel_hiphop ?? null };
    d.wallet = 500; out.buy = [R.buyWithCoins(d, R.itemById('bike_red')), R.buyWithCoins(d, dance), R.buyWithCoins(d, R.itemById('suit_red')), R.buyWithCoins(d, R.itemById('suit_red')), R.buyWithCoins(d, R.itemById('rider_m01')), d.wallet];
    return out;
  });
  const D = r.daily;
  ok('daily: day 1 pays 50, once a day', D.s1.ready && D.s1.day === 1 && D.c1 === 50 && !D.again, D);
  ok('daily: day 2 doubled with the ad = 120', D.c2 === 120, D.c2);
  ok('daily: one missed day keeps the streak (day 3 = 75)', D.c3 === 75 && D.after3 === 3, D);
  ok('daily: three missed days gently restart at day 1', D.resetDay === 1, D.resetDay);
  ok('daily: 7-day streak pays 815 with the day-7 prize, then starts again', D.wallet7 === 815 && D.day8 === 1, D);
  ok('free cash: 5 per day (+75 each), then 0, resets the next day', r.free.got.join() === '75,75,75,75,75,0' && r.free.nextDay === 5, r.free);
  ok('try for one run: once per item per day', r.tryOnce.join() === 'true,false,true', r.tryOnce);
  ok('skip offer after 3 failed attempts, gone once skipped', r.skip.join() === 'false,false,true,false,true', r.skip);
  ok('try-a-celebration: every 3rd finish, never twice in a row', r.offer.seq.join() === 'false,false,true,false,false,true,false,false,true' && !r.offer.seq.some((v, i) => v && r.offer.seq[i - 1]), r.offer.seq);
  ok('try-a-celebration: never without rewarded ads', r.offer.none.every((v) => !v), r.offer.none);
  ok('first gold gift: one locked celebration, once', !!r.gift.first && r.gift.owned && r.gift.second === null, r.gift);
  ok('power-ups: bought with cash, stock +1, no buy when poor', r.power.join() === 'true,40,1,false', r.power);
  ok('interstitial rule: at every break, never while riding (timing is Bridge\'s: decisions 2026-12-15 / 12-18)', r.inter.join() === 'true,false', r.inter);
  ok('payout: gold 200, boosted 120 (no medal bonus), silver doubled 320', r.payout.p1 === 200 && r.payout.p2 === 120 && r.payout.p3 === 320, r.payout);
  ok('payout: medal bonus once (silver → gold pays the difference, gold again pays none)', r.payout.silver > 0 && r.payout.silver + r.payout.upgrade === r.payout.gold && r.payout.again === 0, r.payout);
  ok('ad unlock: progress saved 1/3, unlocks on the 3rd view, progress cleared', r.ads.prog1 === 1 && !r.ads.a1.unlocked && r.ads.a3.unlocked && r.ads.owned && r.ads.progAfter === null, r.ads);
  ok('buy: too poor / ad-only / ok / owned / coming soon', r.buy.join() === 'poor,adOnly,ok,owned,soon,200', r.buy);
  ok('no page errors (rules)', errs.length === 0, errs);
  await ctx.close();
}

// ------------------------------------------------------------------ 2. interstitial frequency
const freq = [];
const note = (m) => { freq.push(m); console.log('   ' + m); };
{
  // first session: fresh save, level 1 → NEXT
  const { ctx, page, logs } = await open(null, '&ads');
  await fastFinish(page);
  await page.click('.results [data-act=next]'); await wait(700);
  const l = logs.map((x) => x.text).filter((t) => /interstitial/.test(t));
  note('first session, level 1 → NEXT: ' + (l.join(' | ') || '(nothing)'));
  ok('freq: first session, level 1 → NEXT: asked for, held back by the 60 s initial delay', l.some((t) => /requested/.test(t)) && l.some((t) => /skipped: frequency limit/.test(t)) && !l.some((t) => /fake interstitial/.test(t)), l);
  await ctx.close();
}
{
  const { ctx, page, logs } = await open(RETURNING, '&ads&fakead=200');
  const inter = () => logs.map((x) => x.text).filter((t) => /interstitial '/.test(t));
  const step = async (label, prep) => {
    const n = inter().length;
    if (prep) await page.evaluate(prep);
    await ride(page, '2'); await fastFinish(page);
    await page.click('.results [data-act=next]'); await wait(600);
    const got = inter().slice(n);
    note(`${label}: ${got.join(' | ') || '(nothing)'}`);
    return got.join(' ');
  };
  let g = await step('returning player, 10 s after load (Bridge initial delay 60 s)');
  ok('freq: none inside the initial delay', /skipped: frequency limit/.test(g) && !/fake interstitial/.test(g), g);
  g = await step('after the initial delay (clock +61 s)', () => { window.__rr.platform.t0 -= 61000; });
  ok('freq: shown after the initial delay', /fake interstitial 'level_completed'/.test(g), g);
  g = await step('right after that one (gap 90 s)');
  ok('freq: none inside the 90 s gap', /skipped: frequency limit/.test(g) && !/fake interstitial/.test(g), g);
  // a completed rewarded ad (DOUBLE) does not hold interstitials back: no timing rule of our own (decision 2026-12-18)
  await page.evaluate(() => { window.__rr.platform.lastInterstitial -= 91000; });
  await ride(page, '2'); await fastFinish(page);
  await page.click('.results [data-act=double]'); await wait(900);
  let n = inter().length;
  await page.click('.results [data-act=next]'); await wait(600);
  g = inter().slice(n).join(' ');
  note(`gap over, but a rewarded ad (DOUBLE) just completed: ${g || '(nothing)'}`);
  ok('freq: gap over → shown, also after a rewarded ad', /fake interstitial 'level_completed'/.test(g), g);
  // leaving a level to the menu
  await page.evaluate(() => { window.__rr.platform.lastInterstitial -= 91000; });
  await ride(page, '3'); await wait(1500);
  n = inter().length;
  const during = inter().length;
  await page.evaluate(() => window.__rr.flow.requestPause()); await wait(300);
  await page.click('.pause [data-act=exit]'); await wait(700);
  g = inter().slice(n).join(' ');
  note(`exit a level to the menu: ${g || '(nothing)'}`);
  ok('freq: interstitial when leaving a level to the menu (not while riding)', /fake interstitial 'menu_return'/.test(g) && during === n, g);
  await ctx.close();
}
writeFileSync(OUT + '/frequency_log.txt', freq.join('\n') + '\n');

// ------------------------------------------------------------------ 3. boosted-run rule
{
  const { ctx, page, errs } = await open(RETURNING, '&ads&fakead=200');
  await page.evaluate(() => { const r = window.__rr; r.scores = []; const p = r.platform, s = p.sendScore.bind(p); p.sendScore = (n) => { r.scores.push(n); s(n); }; });
  // boosted: shield + nitro on level 1 (a gold already saved)
  await page.evaluate(() => { const r = window.__rr; r.mods.toggle('shield'); r.mods.toggle('nitro'); });
  const w0 = await page.evaluate(() => window.__rr.store.data.wallet);
  await ride(page, '1');
  const used = await page.evaluate(() => ({ stock: { ...window.__rr.store.data.powerups }, shield: window.__rr.mods.shield, nitro: window.__rr.mods.nitro }));
  await fastFinish(page);
  const b = await page.evaluate(() => {
    const r = window.__rr, el = document.querySelector('.results');
    return { boostedTape: !el.querySelector('[data-boosted]').hidden, newBest: !el.querySelector('[data-newbest]').hidden, medal: el.querySelector('[data-medalname]').textContent,
      target: el.querySelector('[data-target]').textContent, rec: r.store.data.levels['1'], wallet: r.store.data.wallet, scores: r.scores.length, note: el.querySelector('[data-coinnote]').textContent };
  });
  await wait(2200); await shot(page, 'results_boosted');
  ok('boosted: power-ups taken from stock at the start', used.stock.shield === 0 && used.stock.nitro === 0 && used.shield, used);
  ok('boosted: results show BOOSTED RUN, no medal, no NEW BEST', b.boostedTape && b.medal === 'NO MEDAL' && !b.newBest && /NO MEDAL OR RECORD/.test(b.target), b);
  ok('boosted: saved record unchanged (best 52.1, gold, score 2100)', b.rec.best === 52.1 && b.rec.medal === 'gold' && b.rec.score === 2100, b.rec);
  ok('boosted: no leaderboard score sent', b.scores === 0, b.scores);
  ok('boosted: cash still paid (finish, no medal bonus)', b.wallet > w0 && /FINISH 50/.test(b.note) && !/MEDAL/.test(b.note), { gained: b.wallet - w0, note: b.note });
  // not boosted: magnet + double
  await page.evaluate(() => { const r = window.__rr; r.mods.toggle('magnet'); r.mods.toggle('double'); });
  const w1 = await page.evaluate(() => window.__rr.store.data.wallet);
  await ride(page, '1');
  await fastFinish(page);
  const n = await page.evaluate(() => {
    const r = window.__rr, el = document.querySelector('.results');
    return { boostedTape: !el.querySelector('[data-boosted]').hidden, medal: el.querySelector('[data-medalname]').textContent, scores: r.scores.length, note: el.querySelector('[data-coinnote]').textContent, wallet: r.store.data.wallet, taken: r.trackCash?.taken };
  });
  ok('magnet + double: not a boosted run (medal shown, leaderboard sent)', !n.boostedTape && n.medal !== 'NO MEDAL' && n.scores === 1, n);
  ok('double cash: payout ×2 noted', /DOUBLE CASH/.test(n.note) && n.wallet > w1, { note: n.note, gained: n.wallet - w1, pickups: n.taken });
  // a boosted first finish of a level opens the next one
  await page.evaluate(() => { window.__rr.mods.toggle('revive'); window.__rr.store.data.powerups.nitro = 1; window.__rr.mods.toggle('nitro'); });
  await ride(page, '4'); await fastFinish(page);
  const u = await page.evaluate(() => { const r = window.__rr; return { skipped: r.store.data.skipped, rec4: r.store.data.levels['4'] ?? null, next: r.flow.nextUp().id }; });
  ok('boosted first finish: no record, next level opens', u.skipped.includes('4') && u.rec4 === null && u.next === '5', u);
  ok('no page errors (boosted)', errs.length === 0, errs);
  await ctx.close();
}

// ------------------------------------------------------------------ 4. revive / shield / nitro + screenshots
{
  const { ctx, page, errs } = await open({ ...RETURNING, celOffer: { since: 2, last: false } }, '&ads&fakead=300');
  // results with DOUBLE + try-a-celebration
  await ride(page, '2'); await fastFinish(page); await wait(1800);
  const offer = await page.evaluate(() => ({ try: !document.querySelector('.results [data-try]').hidden, label: document.querySelector('.results [data-trylabel]').textContent, dbl: !document.querySelector('.results [data-double]').hidden }));
  await shot(page, 'results_double_try');
  ok('results: DOUBLE and a try-a-celebration offer (named before the ad)', offer.try && offer.dbl && /^TRY: /.test(offer.label), offer);
  await page.click('.results [data-act=try]'); await wait(1600);
  const tried = await page.evaluate(() => ({ label: document.querySelector('.results [data-trylabel]').textContent, clip: window.__rr.show.anim?.current ?? null }));
  await shot(page, 'results_tried');
  ok('try-a-celebration: after the ad she plays it, then GET <name>', /^GET /.test(tried.label), tried);
  // revive prompt after a crash mid-run (a REVIVE TOKEN picked on the strip)
  await page.evaluate(() => window.__rr.mods.toggle('revive'));
  await ride(page, '2');
  await page.evaluate(() => { const r = window.__rr; r.race.waitForGas = false; r.skipCountdown(); r.setAutopilot(true, 99); });
  await wait(5000);
  await page.evaluate(() => { const r = window.__rr; r.setAutopilot(false); r.crash.crash('debug'); });
  await wait(600);
  const rv = await page.evaluate(() => ({ open: window.__rr.revive.isOpen, token: !document.querySelector('.revive [data-act=token]').hidden, hold: window.__rr.crash.hold }));
  await shot(page, 'revive_prompt');
  ok('revive: prompt after a crash (token in stock → USE TOKEN), respawn held', rv.open && rv.token && rv.hold, rv);
  const before = await page.evaluate(() => window.__rr.prog.distance);
  await page.click('.revive [data-act=token]'); await wait(500);
  const after = await page.evaluate(() => ({ crashed: window.__rr.crash.crashed, d: window.__rr.prog.distance, boosted: window.__rr.mods.boosted, revived: window.__rr.mods.revived, cp: window.__rr.prog.checkpoint }));
  ok('revive: back on the bike at the crash spot (not the checkpoint), run BOOSTED', !after.crashed && Math.abs(after.d - before) < 25 && after.boosted && after.revived, { before, ...after });
  await page.evaluate(() => { window.__rr.crash.crash('debug'); });
  await wait(500);
  ok('revive: once per run (no prompt on the second crash)', !(await page.evaluate(() => window.__rr.revive.isOpen)));
  // shield: a real crash reason is absorbed once
  await page.evaluate(() => { const r = window.__rr; r.mods.toggle('shield'); });
  await ride(page, '2');
  await page.evaluate(() => { const r = window.__rr; r.race.waitForGas = false; r.skipCountdown(); r.setAutopilot(true, 99); });
  await wait(4000);
  const sh = await page.evaluate(() => { const r = window.__rr; r.crash.crash('impact'); return { crashed: r.crash.crashed, shield: r.mods.shield, boosted: r.mods.boosted }; });
  await wait(300);
  const sh2 = await page.evaluate(() => { const r = window.__rr; r.setAutopilot(false); return { crashed: r.crash.crashed, state: r.race.state }; });
  ok('shield: one crash ignored, run BOOSTED', !sh.crashed && !sh.shield && sh.boosted && !sh2.crashed, { sh, sh2 });
  // nitro start
  await page.evaluate(() => { const r = window.__rr; r.store.data.powerups.nitro = 1; r.mods.toggle('nitro'); });
  await ride(page, '2');
  const ni = await page.evaluate(() => { const r = window.__rr, H = r.loop.hooks; r.loop.stop(); r.skipCountdown(); r.setControls({ throttle: 0, brake: 0, steer: 0 }); for (let i = 0; i < 6; i++) H.step(1 / 60); const v = r.bike.speed; r.setControls(null); r.loop.start(); return { v, boosted: r.mods.boosted, nitro: r.mods.nitro }; });
  ok('nitro: a boost on GO, run BOOSTED', ni.v > 5 && ni.boosted && !ni.nitro, ni);
  // skip offer after 3 failed attempts
  await page.evaluate(() => { const r = window.__rr; r.store.data.fails['4'] = 2; });
  await ride(page, '4'); await wait(1200);
  await page.evaluate(() => window.__rr.flow.requestPause()); await wait(300);
  await page.click('.pause [data-act=restart]'); await wait(1200);
  await page.evaluate(() => window.__rr.flow.requestPause()); await wait(1200);
  const sk = await page.evaluate(() => ({ skip: !document.querySelector('.pause [data-act=skip]').hidden, fails: window.__rr.store.data.fails['4'] }));
  await shot(page, 'pause_skip_offer');
  ok('skip: SKIP LEVEL (AD) on the pause screen after 3 failed attempts', sk.skip && sk.fails === 3, sk);
  await page.click('.pause [data-act=skip]'); await wait(1500);
  const sk2 = await page.evaluate(() => ({ level: window.__rr.level.id, skipped: window.__rr.store.data.skipped }));
  ok('skip: rewarded skip opens the next level', sk2.level === '5' && sk2.skipped.includes('4'), sk2);
  // daily reward with a streak
  await page.evaluate(() => { const r = window.__rr, d = r.store.data, today = r.rules.dayNumber(); d.daily = { last: today - 1, streak: 3 }; r.flow.openTitle(); r.flow.openDaily(); });
  await wait(1800);
  await shot(page, 'daily_streak');
  const dl = await page.evaluate(() => ({ today: document.querySelector('.daily .d-day.today')?.dataset.day, done: document.querySelectorAll('.daily .d-day.done').length }));
  ok('daily: streak day 4 highlighted, days 1–3 ticked', dl.today === '4' && dl.done === 3, dl);
  // first gold medal: NEW CELEBRATION
  await page.evaluate(() => { const r = window.__rr; r.store.data.firstGold = false; r.screen('results'); });
  await wait(2600);
  const fg = await page.evaluate(() => ({ shown: !document.querySelector('.results [data-newcel]').hidden, name: document.querySelector('.results [data-newcelname]').textContent }));
  await shot(page, 'results_first_gold');
  ok('first gold: NEW CELEBRATION moment with the unlocked move', fg.shown && fg.name.length > 0, fg);
  ok('no page errors (in-game)', errs.length === 0, errs);
  await ctx.close();
}

await browser.close();
const fails = checks.filter((c) => !c.pass).length;
console.log(`\n${checks.length - fails}/${checks.length} checks passed`);
writeFileSync(OUT + '/m8_test.json', JSON.stringify(checks, null, 1));
process.exit(fails ? 1 : 0);
