// Tutorial check (M4): rides level 1 on the clean-line autopilot (debug panel hidden) in portrait and landscape and
// screenshots each tutorial hint when it appears, plus the trick text after the mega jump.
// Saves docs/reports/m4/tutorial/<orientation>_NN.png and prints the hint order with the track distance.
// usage: node scripts/tutorial_shots.mjs [baseUrl]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const OUT = '../docs/reports/m4/tutorial';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errs = [];
for (const [name, vp, touch] of [['portrait', { width: 432, height: 936 }, true], ['landscape', { width: 1280, height: 720 }, false]]) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${BASE}?debug&level=1`);
  await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
  await page.evaluate(() => {
    document.getElementById('debug').hidden = true;
    const r = window.__rr; r.loop.stop(); r.restart(); r.skipCountdown(); r.setAutopilot(true, 99);
    window.__seen = '';
  });
  const order = [];
  let shot = 0, trickShot = false;
  for (let chunk = 0; chunk < 2400; chunk++) {
    const st = await page.evaluate(() => {
      const r = window.__rr, H = r.loop.hooks;
      for (let k = 0; k < 3; k++) H.step(1 / 60);
      H.render(1, 3 / 60);
      const h = document.getElementById('hint'), t = document.getElementById('trickText');
      const hint = h.hidden ? '' : h.textContent;
      const fresh = hint && hint !== window.__seen;
      if (fresh) window.__seen = hint;
      return { hint, fresh, d: Math.round(r.prog.distance), trick: t && t.offsetParent ? t.textContent : '', finished: r.race.state === 'finished' };
    });
    if (st.fresh) {
      // let the hint's entry animation settle, then shoot
      await page.evaluate(() => { const r = window.__rr; for (let k = 0; k < 12; k++) r.loop.hooks.step(1 / 60); r.loop.hooks.render(1, 0.2); });
      order.push(`${st.d} m  ${st.hint.replace('\n', ' / ')}`);
      await page.screenshot({ path: `${OUT}/${name}_${String(shot++).padStart(2, '0')}.png` });
    }
    if (!trickShot && /PERFECT|GOOD/.test(st.trick) && st.d > 1100) {
      trickShot = true;
      await page.screenshot({ path: `${OUT}/${name}_${String(shot++).padStart(2, '0')}_trick.png` });
    }
    if (st.finished) break;
  }
  console.log(`== ${name}\n${order.join('\n')}`);
  await ctx.close();
}
console.log('errors', errs);
await browser.close();
