// Contact sheet: node scripts/montage.mjs out.png cols a.png b.png ... (labels from file names; uses a headless page canvas)
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
const [out, cols, ...files] = process.argv.slice(2);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true });
const page = await browser.newPage();
const imgs = files.map((f) => 'data:image/png;base64,' + readFileSync(f).toString('base64'));
const labels = files.map((f) => f.split(/[\/]/).pop().replace('.png', ''));
const data = await page.evaluate(async ({ imgs, cols, labels }) => {
  const els = await Promise.all(imgs.map((s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = s; })));
  const w = 360, h = Math.round(w * els[0].height / els[0].width), C = +cols, R = Math.ceil(els.length / C);
  const c = document.createElement('canvas'); c.width = w * C; c.height = h * R; const g = c.getContext('2d');
  els.forEach((e, k) => { g.drawImage(e, (k % C) * w, Math.floor(k / C) * h, w, h); g.fillStyle = '#000a'; g.fillRect((k % C) * w, Math.floor(k / C) * h, w, 22); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(labels[k], (k % C) * w + 6, Math.floor(k / C) * h + 16); });
  return c.toDataURL('image/png');
}, { imgs, cols, labels });
writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
await browser.close();
