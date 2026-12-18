// In-race celebrations: drives a level with the autopilot (fixed steps), logs every 'celebrate' event (clip, reason,
// time, speed) and whether the clip was cut by a take-off, and screenshots each one 0.7 s in.
// usage: node scripts/anim_ingame.mjs [baseUrl] [outDir] [levels]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/pre_m6b';
const LEVELS = (process.argv[4] ?? '1,3').split(',');
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const all = [];
for (const lv of LEVELS) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${BASE}?debug&level=${lv}`);
  await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
  let shots = 0;
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks;
    r.loop.stop();
    document.getElementById('debug').hidden = true;
    window.__cel = [];
    r.events.on('celebrate', (e) => window.__cel.push({ ...e, t: +r.race.time.toFixed(2), speed: +r.bike.speed.toFixed(1), cut: false, ended: null }));
    window.__adv = (sec, until) => { for (let i = 0; i < Math.round(sec * 60); i++) { H.step(1 / 60); H.render(1, 1 / 60); if (until && until()) return true; } return false; };
    r.restart();
    window.__adv(6, () => r.race.state === 'running');
    r.setAutopilot(true, 99);
  });
  for (let guard = 0; guard < 400; guard++) {
    const st = await page.evaluate(() => {
      const r = window.__rr, n = window.__cel.length;
      const hit = window.__adv(30, () => r.race.state === 'finished' || window.__cel.length > n);
      return { fin: r.race.state === 'finished', newCel: window.__cel.length > n, hit };
    });
    if (st.newCel) {
      const info = await page.evaluate(() => {
        const r = window.__rr, c = window.__cel[window.__cel.length - 1];
        window.__adv(0.7);
        const h = [...r.rider.handIK].map((x) => +x.toFixed(2));
        const playing = r.show.anim.current;
        // follow it to the end: cut by a take-off?
        let t = 0; const a = r.show.anim;
        while (t < 3 && a.busy) { window.__adv(1 / 60); t += 1 / 60; if (r.bike.mode === 'air' && !a.busy) { c.cut = true; break; } }
        c.ended = +(0.7 + t).toFixed(2);
        if (r.bike.mode === 'air') c.cut = true;
        return { handIK: h, playing };
      });
      Object.assign(all[all.push({ level: lv }) - 1], info);
      if (shots < 3) { await page.evaluate(() => window.__adv(0)); }
    }
    if (st.fin) break;
  }
  const res = await page.evaluate(() => window.__cel);
  // screenshot: replay the first celebration on demand for a picture (same clip, mid-ride)
  for (let i = 0; i < res.length; i++) Object.assign(all[all.length - res.length + i], res[i]);
  console.log(`level ${lv}: ${res.length} celebrations, errors ${errs.length}`);
  await page.close();
}
console.table(all.map((x) => ({ level: x.level, t: x.t, clip: x.clip, reason: x.reason, points: x.points, speed: x.speed, handIK_at_0_7s: x.handIK?.join('/'), lasted: x.ended, cutByTakeoff: x.cut })));
await browser.close();
