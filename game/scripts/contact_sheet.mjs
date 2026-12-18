// Contact sheet: lays PNGs out in a labelled grid and saves one image. usage: node scripts/contact_sheet.mjs out.png cols a.png b.png …
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
const [out, cols, ...files] = process.argv.slice(2);
const cells = files.map((f) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${basename(f, '.png')}</figcaption></figure>`).join('');
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 270 * +cols, height: 400 } });
await page.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},270px)}figure{margin:0;position:relative}img{width:270px;display:block}figcaption{position:absolute;top:0;left:0;background:#000a;color:#fff;font:bold 13px sans-serif;padding:3px 6px}</style>${cells}`);
await page.waitForTimeout(300);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
