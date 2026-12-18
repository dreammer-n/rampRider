// Screens for the pre-M6 follow-up report: plain sky world (no city / clouds / pillars), an in-race celebration from
// the chase camera, results dance, garage, title; plus a take-off cut check and the menu draw calls.
// usage: node scripts/pre_m6b_shots.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/pre_m6b';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`${BASE}?debug&level=1`);
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
const info = await page.evaluate(() => {
  const r = window.__rr, H = r.loop.hooks;
  r.loop.stop();
  document.getElementById('debug').hidden = true;
  window.__adv = (sec, until) => { for (let i = 0; i < Math.round(sec * 60); i++) { H.step(1 / 60); H.render(1, 1 / 60); if (until && until()) return true; } H.render(1, 1 / 60); return false; };
  r.restart();
  window.__adv(6, () => r.race.state === 'running');
  const names = []; r.scene.traverse((o) => { if (/pillar|water|city|cloud|sky/i.test(o.name)) names.push(o.name); });
  return { leftovers: names, background: '#' + r.scene.background.getHexString() };
});
console.log('scene leftovers', info);
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
// riding: wait for the first celebration, picture it 0.6 s in
const cel = await page.evaluate(() => {
  const r = window.__rr; let got = null;
  r.events.on('celebrate', (e) => { got ??= e; });
  r.setAutopilot(true, 99);
  window.__adv(120, () => !!got);
  window.__adv(0.6);
  return got;
});
console.log('celebrate', cel);
await shot('ride_celebration');
const sky = await page.evaluate(() => { const r = window.__rr; window.__adv(3); return r.info(); });
console.log('ride draw calls', sky.calls, 'tris', sky.triangles);
await shot('ride_plain_sky');
// take-off cut: start a celebration and report the bike airborne → it must fade out
const cut = await page.evaluate(() => {
  const r = window.__rr, s = r.show, a = s.anim;
  s.debugSkipCooldown();
  const clip = s.landing({ grade: 'perfect', air: 2, tricks: 1, points: 900 }, { wheelie: false, speed: 20, pegs: false, air: false });
  const before = a.busy;
  for (let i = 0; i < 20; i++) s.update(1 / 60, { wheelie: false, speed: 20, pegs: false, air: true }), a.update(1 / 60);
  return { clip, busyBefore: before, busyAfterTakeoff: a.busy, weights: a.weights };
});
console.log('takeoff cut', JSON.stringify(cut));
await page.evaluate(() => { const r = window.__rr; r.setAutopilot(false); window.__adv(150, () => r.race.state === 'finished'); window.__adv(1.4); window.__adv(3, () => r.flow.screen === 'results'); window.__adv(1.2); });
await shot('results_dance');
const res = await page.evaluate(() => ({ screen: window.__rr.flow.screen, clip: window.__rr.show.anim.current, root: window.__rr.rider.root.parent?.name }));
console.log('results', res);
await page.evaluate(() => { window.__rr.screen('garage'); window.__adv(1.5); });
await shot('garage');
await page.evaluate(() => { const r = window.__rr; r.screen('title'); window.__adv(1.5); });
await shot('title');
console.log('errors', errs);
await browser.close();
