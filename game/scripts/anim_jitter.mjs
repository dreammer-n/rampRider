// Clip smoothness: for every clip and bone, the angular velocity between consecutive 30 fps samples and its change
// (deg/frame²). Spikes = visible shaking. Also samples the live rider (springs included) standing in the garage.
// usage: node scripts/anim_jitter.mjs [baseUrl]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
const res = await page.evaluate(() => {
  const r = window.__rr, T = r.THREE, a = r.show.anim, names = r.rider.boneList.map((b) => b.name);
  const out = [];
  const q0 = new T.Quaternion(), q1 = new T.Quaternion(), d = new T.Quaternion();
  for (const [cn, c] of a.clips) {
    const n = Math.round(c.dur * 30);
    for (const bi of c.bones) {
      const w = [];
      for (let i = 1; i <= n; i++) {
        c.sample(bi, (i - 1) / 30, q0); c.sample(bi, i / 30, q1);
        d.copy(q0).invert().multiply(q1);
        const ang = 2 * Math.acos(Math.min(1, Math.abs(d.w))) * 180 / Math.PI;
        const s = Math.hypot(d.x, d.y, d.z) || 1;
        w.push([d.x / s * ang * Math.sign(d.w || 1), d.y / s * ang * Math.sign(d.w || 1), d.z / s * ang * Math.sign(d.w || 1)]);
      }
      let mx = 0, sum = 0, flips = 0;
      for (let i = 1; i < w.length; i++) {
        const acc = Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1], w[i][2] - w[i - 1][2]);
        mx = Math.max(mx, acc); sum += acc * acc;
        if (i > 1) { const p = [0, 1, 2].reduce((s, j) => s + (w[i][j] - w[i - 1][j]) * (w[i - 1][j] - w[i - 2][j]), 0); if (p < -0.05) flips++; }
      }
      out.push({ clip: cn, bone: names[bi], maxAcc: +mx.toFixed(2), rmsAcc: +Math.sqrt(sum / Math.max(1, w.length - 1)).toFixed(2), zigzag: +(flips / Math.max(1, w.length - 2)).toFixed(2) });
    }
  }
  return out;
});
const bad = res.filter((x) => x.maxAcc > 3 || x.zigzag > 0.5).sort((a, b) => b.maxAcc - a.maxAcc);
console.log('bones with spikes (maxAcc > 3 deg/frame² or zigzag > 50 %):', bad.length, 'of', res.length);
console.table(bad.slice(0, 40));
const per = {};
for (const x of res) { const p = (per[x.clip] ??= { clip: x.clip, maxAcc: 0, zigzagMax: 0 }); p.maxAcc = Math.max(p.maxAcc, x.maxAcc); p.zigzagMax = Math.max(p.zigzagMax, x.zigzag); }
console.table(Object.values(per));
await browser.close();
