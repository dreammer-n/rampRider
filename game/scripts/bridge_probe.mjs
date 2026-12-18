// Real Playgama Bridge in the production build (local hosting → platform 'standalone'): init, events, storage
// round trip across a reload, external requests. usage: node scripts/bridge_probe.mjs [baseUrl]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const b = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const logs = [], errs = [], external = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => errs.push(e.message));
page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http')) external.push(r.url()); });
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr?.flow, null, { timeout: 90000 });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const p = window.__rr.platform, br = window.bridge;
  return { name: p.name, cls: p.constructor.name, version: br.version, init: br.isInitialized, lang: p.language(), audio: p.isAudioEnabled(),
    inter: p.interstitialSupported(), rewarded: p.rewardedSupported(), lb: br.leaderboards.type, saveLang: window.__rr.store.data.lang, v: window.__rr.store.data.v };
});
console.log('platform', JSON.stringify(info));
// storage round trip: change the wallet, flush, reload, read back
await page.evaluate(() => { const s = window.__rr.store; s.data.wallet = 4321; s.touch(); s.flush(); window.__rr.platform.storageFlush(); });
await page.waitForTimeout(800);
await page.reload();
await page.waitForFunction(() => window.__rr?.flow, null, { timeout: 90000 });
const after = await page.evaluate(() => ({ wallet: window.__rr.store.data.wallet, state: window.__rr.store.loadState }));
console.log('after reload', JSON.stringify(after), after.wallet === 4321 ? 'PASS' : 'FAIL');
await page.evaluate(() => { const s = window.__rr.store; s.data.wallet = 0; s.touch(); s.flush(); window.__rr.platform.storageFlush(); });
await page.waitForTimeout(600);
console.log('bridge lines:', logs.filter((l) => /bridge|platform/i.test(l)).slice(0, 6).join('\n  '));
console.log('external requests:', external.length ? external.join('\n  ') : 'none');
console.log('page errors:', errs.length ? errs.join(' | ') : 'none');
console.log('console errors:', logs.filter((l) => l.startsWith('error')).join(' | ') || 'none');
await b.close();
