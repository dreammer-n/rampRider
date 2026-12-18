// Level performance (Milestone 3): per level and device profile, load the level, skip the countdown, autopilot in
// real time and sample fps / cpu ms / draw calls / triangles; also time-to-drivable and the level build time.
// usage: node scripts/level_perf.mjs [baseUrl] [levels=1,2,3] [seconds=60] [audio=on|off]  (on: a key press starts the
// audio first, so the engine worklet, voices and obstacle sounds are part of the measurement)
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:4175/';
const IDS = (process.argv[3] ?? '1,2,3').split(',');
const SECS = Number(process.argv[4] ?? 60);
const AUDIO = (process.argv[5] ?? 'off') === 'on';
const PROFILES = [
  { name: 'desktop', viewport: { width: 1920, height: 1080 }, dpr: 1, mobile: false, cpu: 1 },
  { name: 'phone_portrait 4x', viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, cpu: 4 },
  { name: 'phone_landscape 4x', viewport: { width: 844, height: 390 }, dpr: 3, mobile: true, cpu: 4 },
];
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', ...(AUDIO ? ['--autoplay-policy=no-user-gesture-required'] : [])] });
const rows = [];
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
for (const id of IDS) for (const p of PROFILES) {
  const ctx = await browser.newContext({ viewport: p.viewport, deviceScaleFactor: p.dpr, isMobile: p.mobile, hasTouch: p.mobile });
  const page = await ctx.newPage();
  const errors = [], logs = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); else logs.push(m.text()); });
  if (p.cpu > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
  await page.goto(`${base}?debug&level=${id}`);
  await page.waitForFunction(() => window.__rr, null, { timeout: 120000 });
  const ready = await page.evaluate(() => window.__rr.readyMs);
  if (AUDIO) { await page.keyboard.press('Shift'); await page.waitForFunction(() => window.__rr.audio.engine?.node, null, { timeout: 15000 }).catch(() => {}); }
  await page.waitForTimeout(1000);
  await page.evaluate(() => { const r = window.__rr; r.skipCountdown(); r.setAutopilot(true); });
  const fps = [], cpu = [], calls = [], tris = []; let tier = '';
  const t0 = Date.now();
  while (Date.now() - t0 < SECS * 1000) {
    await page.waitForTimeout(500);
    const s = await page.evaluate(() => { const r = window.__rr; return { fps: r.fps(), info: r.info(), cpu: r.loop.frameMs, st: r.race.state, tier: r.quality?.tier }; });
    if (Date.now() - t0 > 2000) { fps.push(s.fps); cpu.push(s.cpu); calls.push(s.info.calls); tris.push(s.info.triangles); }
    tier = s.tier ?? tier; if (s.st === 'finished') break;
  }
  const build = (logs.find((l) => /built in/.test(l)) ?? '').match(/built in (\d+) ms/)?.[1];
  rows.push({
    level: id, profile: p.name, readyMs: Math.round(ready), buildMs: Number(build), fpsMed: Math.round(pct(fps, 0.5)), fpsP5: Math.round(pct(fps, 0.05)),
    cpuMsMed: +pct(cpu, 0.5).toFixed(1), cpuMsP95: +pct(cpu, 0.95).toFixed(1), callsMax: Math.max(...calls), trisMaxK: Math.round(Math.max(...tris) / 1000), tier, audio: AUDIO ? (await page.evaluate(() => window.__rr.audio.sys.ctx?.state ?? 'none')) : 'off', errors: errors.length,
  });
  await ctx.close();
}
console.table(rows);
await browser.close();
