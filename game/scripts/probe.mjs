// Quick probe: open the game headless in Edge, report console errors, GPU renderer, readiness and a screenshot.
import { chromium } from 'playwright-core';
const url = process.argv[2] ?? 'http://localhost:5173/?debug&level=test';
const out = process.argv[3] ?? 'probe.png';
const browser = await chromium.launch({
  channel: process.env.RR_BROWSER || 'chrome', headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForFunction(() => window.__rr, null, { timeout: 60000 }).catch(() => logs.push('TIMEOUT waiting for __rr'));
const gpu = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a';
});
await page.waitForTimeout(3000);
const st = await page.evaluate(() => window.__rr && ({ ready: window.__rr.readyMs, fps: window.__rr.fps(), info: window.__rr.info(), mode: window.__rr.bike.mode, pos: window.__rr.bike.currPos.toArray().map(v=>+v.toFixed(2)) }));
await page.screenshot({ path: out });
console.log('GPU:', gpu);
console.log('STATE:', JSON.stringify(st));
console.log(logs.join('\n'));
await browser.close();
