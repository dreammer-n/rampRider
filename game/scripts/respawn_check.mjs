// Respawn check (road pass): for every level and checkpoint, respawn there from a standstill (as after a crash) and
// ride on with the test pilot; the rider must reach the next checkpoint (or the finish) without falling back to the
// same checkpoint 3 times (a respawn loop: e.g. a jump that can't be cleared from a standstill).
// usage: node scripts/respawn_check.mjs [baseUrl] [levels=1..5]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:5173/';
const LEVELS = (process.argv[3] ?? '1,2,3,4,5').split(',');
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
let fails = 0;
for (const id of LEVELS) {
  if (page.url().startsWith(BASE)) await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.goto(`${BASE}?debug&level=${id}`);
  await page.waitForFunction((id) => window.__rr && String(window.__rr.level?.id) === String(id) && window.__rr.obstacles
    && (window.__rr.machines || !window.__rr.gen.elements.obstacles.some((o) => o.kind !== 'cone')), id, { timeout: 90000 });
  const res = await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks; r.loop.stop();
    const cps = r.track.checkpoints, out = [];
    for (let i = 1; i < cps.length; i++) {
      r.restart(); r.skipCountdown(); r.setAutopilot(true, 99);
      for (let k = 0; k < 30; k++) H.step(1 / 60);
      r.prog.checkpoint = i; r.prog.respawn('manual', i); r.log.length = 0;
      let backs = 0, steps = 0, reached = false;
      const goal = i + 1 < cps.length ? cps[i + 1].frame : r.track.finishFrame;
      while (steps++ < 60 * 150) {
        H.step(1 / 60);
        if (r.prog.frame >= goal || r.race.state === 'finished') { reached = true; break; }
        backs = r.log.filter((l) => /respawn/.test(l)).length;
        if (backs >= 3) break;
      }
      out.push({ cp: i, reached, respawns: backs, secs: +(steps / 60).toFixed(1), log: r.log.filter((l) => /crash|respawn/.test(l)).slice(0, 3) });
    }
    return out;
  });
  for (const c of res) {
    const ok = c.reached && c.respawns < 3;
    if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'} level ${id} cp${c.cp}: ${c.reached ? 'reached the next checkpoint' : 'did NOT reach the next checkpoint'} in ${c.secs}s, respawns ${c.respawns}${c.log.length ? '  ' + c.log.join(' | ') : ''}`);
  }
}
console.log(fails ? `${fails} checkpoint(s) FAILED` : 'all checkpoints OK');
await browser.close();
