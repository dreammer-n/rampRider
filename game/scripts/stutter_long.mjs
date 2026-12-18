// Long stutter scan (garage, standing), deterministic with UNEVEN frame times like a real display (60 Hz with jitter
// and occasional 33 ms drops): head / hands / pelvis screen positions; residual from a timestamp-aware quadratic fit;
// prints the worst moments with the clip time, so loop seams / idle swaps / pops show up.
// usage: node scripts/stutter_long.mjs [baseUrl] [screen] [seconds]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const SCREEN = process.argv[3] ?? 'garage';
const SECS = +(process.argv[4] ?? 20);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
await page.evaluate((s) => { document.getElementById('debug').hidden = true; window.__rr.screen(s); }, SCREEN);
await page.waitForTimeout(1500);
const res = await page.evaluate((secs) => {
  const r = window.__rr, T = r.THREE, H = r.loop.hooks, cam = r.cam.camera, rig = r.rider;
  r.loop.stop();
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const names = ['head', 'hand_L', 'hand_R', 'pelvis', 'foot_L'];
  const bones = names.map((n) => rig.boneList.find((b) => b.name === n));
  const S = bones.map(() => []), tt = [], info = [], v3 = new T.Vector3();
  let t = 0, acc = 0;
  while (t < secs) {
    let dt = 1 / 60 + (rnd() - 0.5) * 0.004;
    if (rnd() < 0.03) dt = 1 / 30;
    t += dt; acc += dt;
    let n = 0; while (acc >= 1 / 60 && n < 5) { H.step(1 / 60); acc -= 1 / 60; n++; }
    H.render(acc * 60, dt);
    tt.push(t * 1000);
    bones.forEach((b, i) => { b.getWorldPosition(v3).project(cam); S[i].push([(v3.x + 1) * 195, (1 - v3.y) * 422]); });
    info.push(r.show.anim.weights);
  }
  const fit = (ts, ys, t0) => { let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, b0 = 0, b1 = 0, b2 = 0; for (let k = 0; k < ts.length; k++) { const x = (ts[k] - t0) / 16, y = ys[k]; s0++; s1 += x; s2 += x * x; s3 += x ** 3; s4 += x ** 4; b0 += y; b1 += x * y; b2 += x * x * y; }
    const M = [[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]], B = [b0, b1, b2];
    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    return det(M.map((row, i) => [B[i], row[1], row[2]])) / det(M); };
  const worst = [];
  let sum = 0, cnt = 0;
  for (let k = 3; k < tt.length - 3; k++) {
    let m = 0, who = '';
    for (let i = 0; i < S.length; i++) {
      const ts = [], xs = [], ys = [];
      for (let j = k - 3; j <= k + 3; j++) { if (j === k) continue; ts.push(tt[j]); xs.push(S[i][j][0]); ys.push(S[i][j][1]); }
      const d = Math.hypot(S[i][k][0] - fit(ts, xs, tt[k]), S[i][k][1] - fit(ts, ys, tt[k]));
      sum += d * d; cnt++;
      if (d > m) { m = d; who = names[i]; }
    }
    worst.push({ t: +(tt[k] / 1000).toFixed(2), px: +m.toFixed(2), bone: who, anim: info[k] });
  }
  worst.sort((a, b) => b.px - a.px);
  return { rms: Math.sqrt(sum / cnt).toFixed(3), frames: tt.length, over05: worst.filter((w) => w.px > 0.5).length, top: worst.slice(0, 12) };
}, SECS);
console.log(SCREEN, 'frames', res.frames, 'rms px', res.rms, 'frames with a bone off its smooth path by > 0.5 px:', res.over05);
console.table(res.top);
await browser.close();
