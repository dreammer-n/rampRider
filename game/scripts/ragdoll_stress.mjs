// Ragdoll stress: slam the ragdoll into the flat start straight (18 m/s down, 25 m/s forward) and record the worst
// joint separation (cm) over 1.5 s for several solver settings. Also reports physics ms per step while it tumbles.
// Usage: node scripts/ragdoll_stress.mjs [url] [cpuThrottle]
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://localhost:5173/';
const throttle = Number(process.argv[3] ?? 1);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
await page.goto(base + '?debug&level=test');
await page.waitForFunction(() => window.__rr, null, { timeout: 60000 });
if (throttle > 1) { const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle }); }

const settings = [[4, 1], [4, 4], [8, 1], [8, 4], [12, 4]];
for (const [solver, pgs] of settings) {
  const res = await page.evaluate(async ([solver, pgs]) => {
    const r = window.__rr, rd = r.ragdoll;
    r.RAGDOLL_ITERS.solver = solver; r.RAGDOLL_ITERS.pgs = pgs;
    r.respawnAt('start');
    await new Promise((ok) => setTimeout(ok, 1300));
    r.crash.crash('debug');
    for (const rb of rd.list) rb.body.setLinvel({ x: 0, y: -18, z: 25 }, true);
    const idx = (b) => r.rider.boneList.indexOf(b);
    let worst = 0, sum = 0, n = 0, stepMs = 0, steps = 0;
    const t0 = performance.now();
    // time the physics step itself
    const W = r.physics.world, orig = W.step.bind(W);
    W.step = (...a) => { const s = performance.now(); orig(...a); stepMs += performance.now() - s; steps++; };
    while (performance.now() - t0 < 1500) {
      await new Promise((ok) => requestAnimationFrame(ok));
      let e = 0;
      for (const rb of rd.list) {
        if (!rb.parent) continue;
        const a = r.rider.restPos[idx(rb.bone)].clone().applyQuaternion(rb.parent.currQ).add(rb.parent.currP);
        e = Math.max(e, a.distanceTo(rb.currP));
      }
      worst = Math.max(worst, e); sum += e; n++;
    }
    W.step = orig;
    return { worstCm: +(worst * 100).toFixed(1), meanCm: +((sum / n) * 100).toFixed(2), msPerStep: +(stepMs / steps).toFixed(3), steps };
  }, [solver, pgs]);
  console.log(`solver ${solver} pgs ${pgs}:`, JSON.stringify(res));
}
await browser.close();
