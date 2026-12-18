// Autopilot run over the whole test track: telemetry every 0.5 s + event log (landings, respawns, checkpoints).
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://localhost:5173/';
const secs = Number(process.argv[3] ?? 75);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
await page.goto(base + '?debug&level=test&autopilot');
await page.waitForFunction(() => window.__rr, null, { timeout: 60000 });
const rows = [];
let maxSpeed = 0;
for (let t = 0; t < secs * 2; t++) {
  await page.waitForTimeout(500);
  const s = await page.evaluate(() => { const r = window.__rr; return { d: r.prog.distance, len: r.track.length, mode: r.bike.mode, v: r.bike.speed * 3.6, y: r.bike.currPos.y, lat: r.prog.lateral(), fps: r.fps() }; });
  maxSpeed = Math.max(maxSpeed, s.v);
  if (t % 2 === 0) rows.push(`${(t / 2).toFixed(0).padStart(3)}s d=${s.d.toFixed(0).padStart(4)} ${s.mode.padEnd(7)} v=${s.v.toFixed(0).padStart(4)} km/h y=${s.y.toFixed(1).padStart(6)} lat=${s.lat.toFixed(2).padStart(6)} fps=${s.fps.toFixed(0)}`);
  if (s.d > s.len - 12) { rows.push(`finished at ${(t / 2).toFixed(1)} s`); break; }
}
const log = await page.evaluate(() => window.__rr.log);
console.log(rows.join('\n'));
console.log('max speed', maxSpeed.toFixed(0), 'km/h');
console.log('--- events\n' + log.join('\n'));
console.log('--- errors\n' + errs.join('\n'));
await browser.close();
