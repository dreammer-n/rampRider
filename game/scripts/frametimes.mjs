// Frame times along an autopilot lap (phone portrait, 4x CPU throttle, production preview by default).
// Lists every frame > 60 ms with its track position / program count / LODs, then median fps per 50 m of track.
// usage: node scripts/frametimes.mjs [show|hide] [port|land]   (hide = rider hidden, for A/B)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: process.argv[3] === 'land' ? { width: 844, height: 390 } : { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await page.goto((process.env.URL ?? 'http://localhost:4173/') + '?debug&level=test');
await page.waitForFunction(() => window.__rr, null, { timeout: 120000 });
await page.evaluate(() => {
  window.__ft = []; let last = performance.now();
  window.__long = []; const f = (t) => { const r = window.__rr, dt = t - last; window.__ft.push([dt, r.prog.distance]); if (dt > 60) window.__long.push(`${dt.toFixed(0)}ms d=${r.prog.distance.toFixed(0)} mode=${r.bike.mode} progs=${r.renderer.info.programs.length} lodR=${r.rider.lod} lodB=${r.visual.lod} calls=${r.renderer.info.render.calls}`); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f);
});
await page.waitForTimeout(1500);
if (process.argv[2] === 'hide') await page.evaluate(() => { window.__rr.crash.updateReal = () => {}; window.__rr.rider.root.visible = false; });
await page.evaluate(() => window.__rr.setAutopilot(true));
await page.waitForFunction(() => window.__rr.prog.distance > window.__rr.track.length - 15, null, { timeout: 90000 });
console.log(await page.evaluate(() => {
  const ft = window.__ft; const buckets = {};
  for (const [dt, d] of ft) { const k = Math.floor(d / 50) * 50; (buckets[k] ??= []).push(dt); }
  const long = ft.filter(([dt]) => dt > 40).length;
  return window.__long.join(String.fromCharCode(10)) + `
frames ${ft.length}, >40ms: ${long}, >100ms: ${ft.filter(([dt]) => dt > 100).length}\n` + Object.entries(buckets).map(([k, a]) => { a.sort((x, y) => x - y); return `d ${k.padStart(4)}  median ${(1000 / a[a.length >> 1]).toFixed(0)} fps  worst ${a[a.length - 1].toFixed(0)} ms  n ${a.length}`; }).join('\n');
}));
await browser.close();
