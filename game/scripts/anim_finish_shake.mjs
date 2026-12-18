// Standing jitter right after a real finish (bike still rolling / settling when the results come up): drives level 1
// with the autopilot, then samples the bike, rider root and head per rendered frame (60 Hz fixed steps) for 3 s on the
// results screen. "child" = the rider parented to the bike's lean pivot (old), "anchor" = the world anchor (new).
// usage: node scripts/anim_finish_shake.mjs [baseUrl]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const out = [];
for (const mode of ['child', 'anchor']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${BASE}?debug&level=1`);
  await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
  const r1 = await page.evaluate(async (mode) => {
    localStorage.removeItem('rr_save');
    const r = window.__rr, H = r.loop.hooks, T = r.THREE;
    r.loop.stop();
    const adv = (sec, until, each) => { for (let i = 0; i < Math.round(sec * 60); i++) { H.step(1 / 60); H.render(1, 1 / 60); each?.(); if (until && until()) break; } };
    r.restart();
    adv(5, () => r.race.state === 'running');
    r.setAutopilot(true, 99);
    adv(150, () => r.race.state === 'finished');
    r.setAutopilot(false);
    adv(4, () => r.flow.screen === 'results');
    const root = r.rider.root;
    if (mode === 'child') {
      r.show.follow = () => {};
      const m = new T.Matrix4().copy(r.visual.leanPivot.matrixWorld).invert().multiply(root.matrixWorld);
      r.visual.leanPivot.add(root); m.decompose(root.position, root.quaternion, new T.Vector3());
    }
    const head = r.rider.boneList.find((b) => b.name === 'head');
    const P = { bike: [], root: [], head: [] }, v = new T.Vector3();
    adv(3, null, () => { P.bike.push(r.visual.root.getWorldPosition(v).toArray()); P.root.push(root.getWorldPosition(v).toArray()); P.head.push(head.getWorldPosition(v).toArray()); });
    const rms2 = (a) => { let s = 0, k = 0; for (let i = 2; i < a.length; i++) for (let j = 0; j < 3; j++) { const d = a[i][j] - 2 * a[i - 1][j] + a[i - 2][j]; s += d * d; k++; } return +(Math.sqrt(s / k) * 1000).toFixed(3); };
    const drift = (a) => +(Math.hypot(...[0, 1, 2].map((j) => a[a.length - 1][j] - a[0][j])) * 1000).toFixed(1);
    return { mode, screen: r.flow.screen, clip: r.show.anim.current, bike_mm: rms2(P.bike), root_mm: rms2(P.root), head_mm: rms2(P.head), bikeDrift_mm: drift(P.bike), rootDrift_mm: drift(P.root) };
  }, mode);
  out.push({ ...r1, errors: errs.length });
  await page.close();
}
console.table(out);
await browser.close();
