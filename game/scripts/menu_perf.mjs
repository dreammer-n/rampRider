// Menu performance (Milestone 5): fps / cpu ms / draw calls on each menu screen (live scene behind the UI),
// desktop and a 4x CPU-throttled phone profile. usage: node scripts/menu_perf.mjs [baseUrl] [secondsPerScreen=8]
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:4175/';
const SECS = Number(process.argv[3] ?? 8);
const PROFILES = [
  { name: 'desktop', viewport: { width: 1920, height: 1080 }, dpr: 1, mobile: false, cpu: 1 },
  { name: 'phone_portrait 4x', viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, cpu: 4 },
];
const SCREENS = ['title', 'levels', 'garage', 'settings', 'results', 'pause'];
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const rows = [];
for (const p of PROFILES) {
  const ctx = await browser.newContext({ viewport: p.viewport, deviceScaleFactor: p.dpr, isMobile: p.mobile, hasTouch: p.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (p.cpu > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
  await page.goto(`${base}?debug`);
  await page.waitForFunction(() => window.__rr, null, { timeout: 120000 });
  for (const s of SCREENS) {
    if (s === 'pause') await page.evaluate(() => { window.__rr.flow.ride(window.__rr.level); window.__rr.skipCountdown(); });
    await page.evaluate((s) => window.__rr.screen(s), s);
    await page.waitForTimeout(1500);
    const fps = [], cpu = [], calls = [];
    const t0 = Date.now();
    while (Date.now() - t0 < SECS * 1000) {
      await page.waitForTimeout(500);
      const v = await page.evaluate(() => { const r = window.__rr; return { fps: r.fps(), cpu: r.loop.frameMs, calls: r.info().calls, tier: r.quality.tier }; });
      fps.push(v.fps); cpu.push(v.cpu); calls.push(v.calls);
    }
    const tier = await page.evaluate(() => window.__rr.quality.tier);
    rows.push({ profile: p.name, screen: s, fpsMed: Math.round(pct(fps, 0.5)), fpsP5: Math.round(pct(fps, 0.05)), cpuMsMed: +pct(cpu, 0.5).toFixed(1), callsMax: Math.max(...calls), tier, errors: errors.length });
  }
  await ctx.close();
}
console.table(rows);
await browser.close();
