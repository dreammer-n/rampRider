// Standing-rider jitter check: in the garage (stand_idle) samples, per rendered frame, the bike root, the rider root and the
// head bone in world space, and reports the RMS of the frame-to-frame second difference (mm) — shake shows up there, slow
// idle motion barely does. "child" re-runs it with the rider parented to the bike's lean pivot (the old setup).
// usage: node scripts/anim_shake.mjs [baseUrl]
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem('rr_save', JSON.stringify({ v: 2, onboarded: true, wallet: 5000, levels: { 1: { best: 60, medal: 'gold' } } })));
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(BASE + '?debug');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });

async function sample(label, child) {
  return page.evaluate(async ({ label, child }) => {
    const r = window.__rr, T = r.THREE;
    r.screen(label);
    await new Promise((res) => setTimeout(res, 2500));
    const root = r.rider.root, saved = root.parent;
    if (child) {               // old setup: rider as a child of the lean pivot at stand_point
      const m = new T.Matrix4().copy(r.visual.leanPivot.matrixWorld).invert().multiply(root.matrixWorld);
      r.visual.leanPivot.add(root); m.decompose(root.position, root.quaternion, new T.Vector3());
      r.show.follow = () => {};
    }
    const head = r.rider.boneList.find((b) => b.name === 'head');
    const P = { bike: [], root: [], head: [] };
    const v = new T.Vector3();
    await new Promise((res) => {
      let n = 0;
      const tick = () => {
        P.bike.push(r.visual.root.getWorldPosition(v).toArray());
        P.root.push(root.getWorldPosition(v).toArray());
        P.head.push(head.getWorldPosition(v).toArray());
        if (++n < 150) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
    if (child) { saved.add(root); delete r.show.follow; }
    const rms2 = (a) => { let s = 0, k = 0; for (let i = 2; i < a.length; i++) for (let j = 0; j < 3; j++) { const d = a[i][j] - 2 * a[i - 1][j] + a[i - 2][j]; s += d * d; k++; } return +(Math.sqrt(s / k) * 1000).toFixed(3); };
    return { label, setup: child ? 'child of bike (old)' : 'world anchor (new)', clip: r.show.anim.current, bike_mm: rms2(P.bike), root_mm: rms2(P.root), head_mm: rms2(P.head) };
  }, { label, child });
}
const out = [];
for (const s of ['garage', 'results']) { out.push(await sample(s, true)); out.push(await sample(s, false)); }
console.table(out);
console.log('errors', errs);
await browser.close();
