// Quick check of the rider clips: loading, binding, every clip playable in its mode, no errors.
// usage: node scripts/anim_smoke.mjs [baseUrl]
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:5199/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem('rr_save', JSON.stringify({ v: 2, onboarded: true, wallet: 5000, levels: { 1: { best: 60, medal: 'gold' } } })));
const page = await ctx.newPage();
const errs = [], logs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => logs.push(m.text()));
await page.goto(BASE + '?debug&animtest');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
const res = await page.evaluate(() => {
  const r = window.__rr, a = r.show.anim, rig = r.rider;
  const out = { clips: [...a.clips.keys()], screen: r.flow.screen, mode: a.mode, cur: a.current };
  // rest pose of the clips' nodes must match the rider's bones: compare frame-0 of stand_idle pelvis height to rest
  const c = a.clips.get('stand_idle'); const p = c.samplePos(0, rig.restPos[0].clone());
  out.pelvis0 = p.toArray().map((v) => +v.toFixed(3)); out.pelvisRest = rig.restPos[rig.boneList.findIndex((b) => b.name === 'pelvis')].toArray().map((v) => +v.toFixed(3));
  out.boneCount = rig.boneList.length;
  out.channels = Object.fromEntries([...a.clips].map(([n, k]) => [n, k.bones.length]));
  return out;
});
console.log(JSON.stringify(res, null, 1));
console.log('errors', errs, logs.filter((l) => /clips|error|warn/i.test(l)).slice(-6));
await browser.close();
