// Screenshots of the cash currency (title purse, garage prices, results payout, stunt popup) for the M6 report.
// usage: node scripts/cash_shots.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/m6/screens';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr?.flow, null, { timeout: 90000 });
await page.evaluate(() => { document.getElementById('debug').hidden = true; window.__rr.screen('title'); });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/cash_title.png` });
await page.evaluate(() => window.__rr.screen('garage'));
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/cash_garage.png` });
await page.evaluate(() => window.__rr.screen('results'));
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/cash_results.png` });
console.log(errs.length ? 'errors: ' + errs.join(' | ') : 'no page errors');
await browser.close();
