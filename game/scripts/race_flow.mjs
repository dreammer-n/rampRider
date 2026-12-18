// Race flow test (Milestone 3; results screen selectors updated in M5): countdown holds the bike, timer runs from GO, checkpoint glow + split, finish →
// results (medal, best time saved), Retry restarts, Next swaps the level without a reload (no collider leak).
// Deterministic fixed steps; screenshots for the milestone report.
// usage: node scripts/race_flow.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const OUT = process.argv[3] ?? '../docs/reports/m3';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

async function run(w, h, tag) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${BASE}?debug&web&level=1`);
  await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
  await page.evaluate(() => {
    localStorage.removeItem('rr_save');
    const r = window.__rr, H = r.loop.hooks;
    r.loop.stop();
    document.getElementById('debug').hidden = true;
    window.__adv = (sec, until) => {
      for (let i = 0; i < Math.round(sec * 60); i++) { H.step(1 / 60); if (i % 2 === 0) H.render(1, 1 / 30); if (until && until()) break; }
      H.render(1, 1 / 60);
    };
    r.restart();
  });
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}_${name}.png` });

  // countdown (1.5 s since 2026-12-18): full throttle is ignored until GO
  await page.evaluate(() => { window.__rr.setControls({ throttle: 1, brake: 0, steer: 0 }); window.__adv(0.8); });
  await shot('countdown');
  let s = await page.evaluate(() => ({ st: window.__rr.race.state, v: window.__rr.bike.speed, t: window.__rr.race.time }));
  check(s.st === 'countdown' && Math.abs(s.v) < 0.05 && s.t === 0, `${tag}: countdown holds the bike (state ${s.st}, speed ${s.v.toFixed(2)})`);
  await page.evaluate(() => window.__adv(1.6));
  s = await page.evaluate(() => ({ st: window.__rr.race.state, v: window.__rr.bike.speed, t: window.__rr.race.time, txt: document.getElementById('timeVal').textContent }));
  check(s.st === 'running' && s.v > 1 && s.t > 0, `${tag}: GO starts the timer and the bike (t ${s.t.toFixed(2)} s, ${s.txt}, speed ${s.v.toFixed(1)})`);

  // first checkpoint: glow + split toast
  await page.evaluate(() => { const r = window.__rr; r.setControls(null); r.setAutopilot(true, 99); window.__adv(60, () => r.prog.checkpoint >= 1); window.__adv(0.3); });
  await shot('checkpoint');
  s = await page.evaluate(() => {
    const r = window.__rr, g = r.track.group.getObjectByName('cp_lights_1');
    return { cp: r.prog.checkpoint, glow: g ? g.material.color.g : -1, msg: document.getElementById('centerMsg').textContent, cpTxt: document.getElementById('cpVal').textContent };
  });
  check(s.cp === 1 && s.glow > 1.5 && /CHECKPOINT 1/.test(s.msg), `${tag}: checkpoint 1 lights up and shows the split ("${s.msg}", ${s.cpTxt})`);

  // a jump in the air (screenshot)
  await page.evaluate(() => { const r = window.__rr; window.__adv(40, () => r.bike.mode === 'air' && r.bike.airTime > 0.35 && /gap|mega/.test(r.track.segments[r.track.frames[r.prog.frame].seg].name)); });
  await shot('jump');

  // finish → results
  await page.evaluate(() => { const r = window.__rr; window.__adv(120, () => r.race.state === 'finished'); window.__adv(1.6); window.__adv(3, () => r.flow.screen === 'results'); window.__adv(0.6); });
  await shot('results');
  s = await page.evaluate(() => ({
    st: window.__rr.race.state, t: window.__rr.race.time, shown: window.__rr.flow.screen === 'results',
    time: document.querySelector('.results .r-time')?.textContent.trim(), medal: document.querySelector('.results .r-medal-name')?.textContent.trim(),
    best: document.querySelector('.results .r-best')?.textContent.trim(), save: localStorage.getItem('rr_save'),
    next: !!document.querySelector('.results [data-act=next]') && !document.querySelector('.results [data-act=next]').hidden,
  }));
  check(s.st === 'finished' && s.shown && s.next, `${tag}: finish shows the results (${s.time}, ${s.medal}, ${s.best})`);
  check(!!s.save && JSON.parse(s.save).levels['1']?.best > 0, `${tag}: best time saved (${s.save})`);

  // retry
  await page.click('.results [data-act=retry]');
  await page.evaluate(() => window.__adv(0.2));
  s = await page.evaluate(() => ({ st: window.__rr.race.state, t: window.__rr.race.time, d: window.__rr.prog.distance, hidden: window.__rr.flow.screen !== 'results', glow: window.__rr.track.group.getObjectByName('cp_lights_1').material.color.g }));
  check(s.st === 'countdown' && s.t === 0 && s.d < 20 && s.hidden && s.glow < 1, `${tag}: Retry restarts at the start gate (state ${s.st}, d ${s.d.toFixed(0)} m)`);

  // next level without a reload, then back: physics collider count returns to the same value (the deck past the
  // first stretch is built while riding, so both counts are taken with the deck complete)
  const c1 = await page.evaluate(() => { window.__rr.track.buildMore(Infinity); return window.__rr.physics.world.colliders.len(); });
  await page.evaluate(() => { const r = window.__rr; window.__adv(4); window.__adv(120, () => r.race.state === 'finished'); window.__adv(1.6); window.__adv(3, () => r.flow.screen === 'results'); window.__adv(0.6); });
  await page.click('.results [data-act=next]');
  await page.evaluate(() => window.__adv(0.8));
  await shot('level2_start');
  s = await page.evaluate(() => ({ id: window.__rr.level.id, len: window.__rr.track.length, st: window.__rr.race.state, title: document.getElementById('centerMsg').textContent, c: window.__rr.physics.world.colliders.len() }));
  check(s.id === '2' && s.st === 'countdown', `${tag}: Next loads level 2 in place (${s.len.toFixed(0)} m, "${s.title}", ${s.c} colliders)`);
  await page.evaluate(() => { window.__rr.loadLevel('1'); window.__adv(0.2); });
  const c3 = await page.evaluate(() => { window.__rr.track.buildMore(Infinity); return window.__rr.physics.world.colliders.len(); });
  check(c1 === c3, `${tag}: no collider leak across level changes (${c1} → ${c3})`);
  check(errs.length === 0, `${tag}: no page errors ${errs.join(' | ')}`);
  await page.close();
}

await run(540, 960, 'portrait');
await run(1280, 720, 'landscape');
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
