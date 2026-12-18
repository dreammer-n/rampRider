// Stutter check (garage, standing): real-time frames (requestAnimationFrame). Per frame, the screen position (px) of the
// head, hands and pelvis; residual = distance from a local quadratic fit over ±3 frames (timestamp-aware), i.e. motion
// that isn't smooth. Then the same with parts switched off to find the source.
// usage: node scripts/stutter.mjs [baseUrl] [screen]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const SCREEN = process.argv[3] ?? 'garage';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
await page.evaluate((s) => { document.getElementById('debug').hidden = true; window.__rr.screen(s); }, SCREEN);
await page.waitForTimeout(2500);
const variants = ['normal', 'no_springs', 'anim_paused', 'camera_frozen', 'physics_paused'];
const rows = [];
for (const v of variants) {
  const r = await page.evaluate(async (v) => {
    const r = window.__rr, T = r.THREE, cam = r.cam.camera, rig = r.rider;
    const restore = [];
    if (v === 'no_springs') { const u = rig.springs.update; rig.springs.update = () => {}; restore.push(() => { rig.springs.update = u; }); }
    if (v === 'anim_paused') { const a = r.show.anim, u = a.update; a.update = () => {}; restore.push(() => { a.update = u; }); }
    if (v === 'camera_frozen') { const m = r.menuCam, u = m.update; const p = cam.position.clone(), q = cam.quaternion.clone(); m.update = (c) => { c.position.copy(p); c.quaternion.copy(q); }; restore.push(() => { m.update = u; }); }
    if (v === 'physics_paused') { const H = r.loop.hooks, st = H.step; H.step = () => {}; restore.push(() => { H.step = st; }); }
    const names = ['head', 'hand_L', 'hand_R', 'pelvis', 'chest'];
    const bones = names.map((n) => rig.boneList.find((b) => b.name === n));
    const S = bones.map(() => []), tt = [], v3 = new T.Vector3();
    await new Promise((res) => {
      let n = 0;
      const tick = (t) => {
        // sample after the game's own rAF callback ran this frame (it was registered first)
        tt.push(t);
        bones.forEach((b, i) => { b.getWorldPosition(v3).project(cam); S[i].push([(v3.x + 1) * 195, (1 - v3.y) * 422]); });
        if (++n < 300) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
    restore.forEach((f) => f());
    // residual from a quadratic fit through ±3 neighbours (least squares in time)
    const fit = (ts, ys, t0) => { let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, b0 = 0, b1 = 0, b2 = 0; for (let k = 0; k < ts.length; k++) { const x = ts[k] - t0, y = ys[k]; s0++; s1 += x; s2 += x * x; s3 += x * x * x; s4 += x * x * x * x; b0 += y; b1 += x * y; b2 += x * x * y; }
      const M = [[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]], B = [b0, b1, b2]; // solve 3x3 (Cramer)
      const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const D = det(M); const M0 = M.map((row, i) => [B[i], row[1], row[2]]); return det(M0) / D; };
    let sum = 0, cnt = 0, big = 0, mx = 0;
    for (let i = 0; i < S.length; i++) for (let k = 3; k < tt.length - 3; k++) {
      const ts = [], xs = [], ys = [];
      for (let j = k - 3; j <= k + 3; j++) { if (j === k) continue; ts.push(tt[j]); xs.push(S[i][j][0]); ys.push(S[i][j][1]); }
      const ex = fit(ts, xs, tt[k]), ey = fit(ts, ys, tt[k]);
      const d = Math.hypot(S[i][k][0] - ex, S[i][k][1] - ey);
      sum += d * d; cnt++; mx = Math.max(mx, d); if (d > 0.5) big++;
    }
    const dts = tt.slice(1).map((t, i) => t - tt[i]).sort((a, b) => a - b);
    return { variant: v, rms_px: +Math.sqrt(sum / cnt).toFixed(3), max_px: +mx.toFixed(2), frames_over_half_px: big, frame_ms_med: +dts[dts.length >> 1].toFixed(1), frame_ms_p95: +dts[Math.floor(dts.length * 0.95)].toFixed(1), clip: r.show.anim.current };
  }, v);
  rows.push(r);
}
console.log(SCREEN);
console.table(rows);
await browser.close();
