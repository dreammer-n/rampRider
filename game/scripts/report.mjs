// Milestone report: per device profile, load the build, autopilot a lap, measure fps / draw calls / triangles /
// time-to-drivable, and save screenshots at the start, in the banked corner and in the air on the mega jump.
// Then (M2) bail out in mid-air on the mega jump (debug crash): fps while the ragdoll hits the landing at speed.
// usage: node scripts/report.mjs <baseUrl> <outDir>
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'report';
mkdirSync(out, { recursive: true });

const PROFILES = [
  { name: 'desktop', viewport: { width: 1920, height: 1080 }, dpr: 1, mobile: false, cpu: 1 },
  { name: 'phone_portrait', viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, cpu: 4 },
  { name: 'phone_landscape', viewport: { width: 844, height: 390 }, dpr: 3, mobile: true, cpu: 4 },
];

const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const results = [];
for (const p of PROFILES) {
  const ctx = await browser.newContext({ viewport: p.viewport, deviceScaleFactor: p.dpr, isMobile: p.mobile, hasTouch: p.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (p.cpu > 1) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
  }
  await page.goto(base + '?debug&level=test');
  await page.waitForFunction(() => window.__rr, null, { timeout: 120000 });
  const ready = await page.evaluate(() => window.__rr.readyMs);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${p.name}_start.png` });
  await page.evaluate(() => window.__rr.setAutopilot(true));

  const fps = [], calls = [], tris = [], cpu = [];
  const shots = { corner: false, jump: false };
  const t0 = Date.now();
  while (Date.now() - t0 < 70000) {
    await page.waitForTimeout(250);
    const s = await page.evaluate(() => { const r = window.__rr; return { d: r.prog.distance, len: r.track.length, mode: r.bike.mode, fps: r.fps(), info: r.info(), seg: r.track.frames[r.prog.frame].seg, cpu: r.loop.frameMs }; });
    if (s.fps > 0) fps.push(s.fps);
    cpu.push(s.cpu);
    calls.push(s.info.calls); tris.push(s.info.triangles);
    if (!shots.corner && s.seg === 3 && s.d > 175) { await page.screenshot({ path: `${out}/${p.name}_corner.png` }); shots.corner = true; }
    if (!shots.jump && s.mode === 'air' && s.d > 525) { await page.screenshot({ path: `${out}/${p.name}_jump.png` }); shots.jump = true; }
    if (s.d > s.len - 15) break;
  }
  const lap = (Date.now() - t0) / 1000;
  const log = await page.evaluate(() => window.__rr.log.filter((l) => /respawn|crash/.test(l)));

  // ---- crash: bail out in mid-air on the mega jump, measure while the ragdoll hits the landing and tumbles
  await page.evaluate(() => { const r = window.__rr; r.respawnAt('mega_deck'); r.setAutopilot(true); });
  await page.waitForFunction(() => window.__rr.bike.mode === 'air' && window.__rr.bike.airTime > 1.0, null, { timeout: 60000, polling: 16 });
  await page.evaluate(() => { const r = window.__rr; r.setAutopilot(false); r.crash.crash('debug'); });
  const crashFps = [];
  let crashShot = false;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(200);
    const c = await page.evaluate(() => ({ fps: window.__rr.fps(), crashed: window.__rr.crash.crashed, calls: window.__rr.info().calls }));
    if (c.crashed) { crashFps.push(c.fps); calls.push(c.calls); }
    if (i === 2 && c.crashed) { await page.screenshot({ path: `${out}/${p.name}_crash.png` }); crashShot = true; }
  }
  if (crashShot) shots.crash = true;
  crashFps.sort((a, b) => a - b);
  await page.evaluate(() => window.__rr.setControls(null));
  fps.sort((a, b) => a - b);
  cpu.sort((a, b) => a - b);
  results.push({
    profile: p.name, cpuThrottle: p.cpu + 'x', readyMs: Math.round(ready),
    cpuMsMed: +cpu[cpu.length >> 1].toFixed(1), cpuMsP95: +cpu[Math.floor(cpu.length * 0.95)].toFixed(1),
    fpsMedian: Math.round(fps[fps.length >> 1]), fpsP5: Math.round(fps[Math.floor(fps.length * 0.05)]),
    callsMax: Math.max(...calls), trisMaxK: Math.round(Math.max(...tris) / 1000), lapSec: lap.toFixed(1),
    crashFpsMin: crashFps.length ? Math.round(crashFps[0]) : '-',
    shots: Object.entries(shots).filter(([, v]) => v).map(([k]) => k).join('+'), lapEvents: log.length, errors: errors.length, log,
  });
  await ctx.close();
}
console.table(results);
for (const r of results) if (r.log?.length) console.log(r.profile, r.log.join(' / '));
await browser.close();
