// Long main-thread tasks around game start (PerformanceObserver 'longtask') + resources loaded after the game is ready.
// usage: node scripts/start_stall.mjs [extraQuery]   (production build on :4176)
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await p.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); });
const logs = []; p.on('console', (m) => { if (/drivable|clips|sky|env/i.test(m.text())) logs.push(m.text()); });
await p.goto('http://localhost:4176/?debug' + (process.argv[2] ?? ''));
await p.waitForFunction(() => window.__rr?.platform?.readySent, null, { timeout: 60000 });
await p.waitForTimeout(3000);
console.log(logs.join('\n'));
console.log(await p.evaluate(() => JSON.stringify({ readyMs: Math.round(window.__rr.readyMs), readyAt: Math.round(window.__rr.readyAt()), long: window.__lt.filter((x) => x[1] > 100),
  res: performance.getEntriesByType('resource').filter((e) => e.startTime > window.__rr.readyMs - 50).map((e) => [e.name.split('/').pop().slice(0, 30), Math.round(e.startTime), Math.round(e.responseEnd)]) })));
await b.close();
