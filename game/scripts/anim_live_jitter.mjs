// Live rider jitter: every bone's local rotation (and the mesh's skinned head) per rendered frame while standing in the
// garage / results, angular velocity change per frame and how often it reverses (zigzag = shake).
// usage: node scripts/anim_live_jitter.mjs [baseUrl] [screen] [hz]   (hz: deterministic frames at that rate, default 144)
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const SCREEN = process.argv[3] ?? 'garage';
const HZ = +(process.argv[4] ?? 144);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
const res = await page.evaluate(async ({ screen, hz }) => {
  const r = window.__rr, T = r.THREE, bones = r.rider.boneList, H = r.loop.hooks;
  r.screen(screen);
  await new Promise((res) => setTimeout(res, 3000));
  r.loop.stop();
  // deterministic: fixed physics steps at 60 Hz, a render every 1/hz s (alpha from the accumulator, like the real loop)
  const Q = bones.map(() => []), dts = [];
  let acc = 0;
  for (let n = 0; n < Math.round(hz * 2); n++) {
    acc += 1 / hz;
    while (acc >= 1 / 60) { H.step(1 / 60); acc -= 1 / 60; }
    H.render(acc * 60, 1 / hz);
    dts.push(1000 / hz);
    bones.forEach((b, i) => Q[i].push(b.quaternion.clone()));
  }
  const d = new T.Quaternion();
  const out = bones.map((b, i) => {
    const w = [];
    for (let k = 1; k < Q[i].length; k++) {
      d.copy(Q[i][k - 1]).invert().multiply(Q[i][k]);
      if (d.w < 0) { d.x = -d.x; d.y = -d.y; d.z = -d.z; d.w = -d.w; }
      const ang = 2 * Math.acos(Math.min(1, d.w)) * 180 / Math.PI, s = Math.hypot(d.x, d.y, d.z) || 1;
      w.push([d.x / s * ang, d.y / s * ang, d.z / s * ang]);
    }
    let mx = 0, flips = 0, vmax = 0, ss = 0;
    for (let k = 1; k < w.length; k++) {
      vmax = Math.max(vmax, Math.hypot(...w[k]));
      const a = [0, 1, 2].map((j) => w[k][j] - w[k - 1][j]);
      const am = Math.hypot(...a); mx = Math.max(mx, am); ss += am * am;
      if (k > 1) { const p = [0, 1, 2].reduce((s, j) => s + a[j] * (w[k - 1][j] - w[k - 2][j]), 0); if (p < -1e-4) flips++; }
    }
    return { bone: b.name, vmax: +vmax.toFixed(3), maxAcc: +mx.toFixed(3), rmsAcc: +Math.sqrt(ss / (w.length - 1)).toFixed(4), zigzag: +(flips / (w.length - 2)).toFixed(2) };
  });
  dts.sort((a, b) => a - b);
  return { clip: r.show.anim.current, dtMed: dts[0].toFixed(1), out };
}, { screen: SCREEN, hz: HZ });
console.log(SCREEN, 'clip', res.clip, 'frame ms', res.dtMed);
const body = res.out.filter((o) => !/soft|hair/.test(o.bone));
console.log("mean rmsAcc (body bones)", (body.reduce((s, o) => s + o.rmsAcc, 0) / body.length).toFixed(4), "deg/frame²");
console.table(res.out.sort((a, b) => b.rmsAcc - a.rmsAcc).slice(0, 8));
await browser.close();
