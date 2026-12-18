// Runs bench/ragdoll.html headless (Edge, real GPU) at 1x and 4x CPU throttling and prints the table.
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
for (const rate of [1, 4]) {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  if (rate > 1) { const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate }); }
  await page.goto(base + 'bench/ragdoll.html');
  await page.waitForFunction(() => window.__bench || /ERROR/.test(document.getElementById('out').textContent), null, { timeout: 300000 });
  console.log(`--- CPU throttle ${rate}x`);
  console.log(await page.evaluate(() => document.getElementById('out').textContent));
  if (errs.length) console.log('errors:', errs.join('\n'));
  await page.close();
}
await browser.close();
