// Milestone 2 crash scenarios: debug crash at speed, over-rotated landing on the mega jump, wall/rail impact.
// Checks joint integrity (child body stays on its parent's anchor), helmet detach, slow-mo, auto + tap respawn,
// then saves screenshots of the tumble.
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://localhost:5173/';
const outDir = process.argv[3] ?? '.';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
await page.goto(base + '?debug&level=test');
await page.waitForFunction(() => window.__rr, null, { timeout: 60000 });

const state = () => page.evaluate(() => {
  const r = window.__rr, rd = r.ragdoll;
  // joint error: distance between the child body's origin and the parent's anchor (child's rest head)
  let jointErr = 0;
  if (rd.active) {
    const i = (b) => r.rider.boneList.indexOf(b);
    for (const rb of rd.list) {
      if (!rb.parent) continue;
      const a = r.rider.restPos[i(rb.bone)].clone().applyQuaternion(rb.parent.currQ).add(rb.parent.currP);
      jointErr = Math.max(jointErr, a.distanceTo(rb.currP));
    }
  }
  const pel = rd.byName.pelvis.currP;
  return {
    crashed: r.crash.crashed, reason: r.crash.reason, t: +r.crash.t.toFixed(2), ts: +r.loop.timeScale.toFixed(2),
    helmet: rd.helmetOff, jointErrCm: +(jointErr * 100).toFixed(1), ghost: +r.crash.ghost.toFixed(2),
    pelvis: pel.toArray().map((v) => +v.toFixed(1)), maxV: +rd.maxSpeed().toFixed(1), mode: r.bike.mode,
    bikeV: +(r.bike.velocity.length()).toFixed(1), fps: Math.round(r.fps()),
  };
});
const shot = (n) => page.screenshot({ path: `${outDir}/${n}.png` });
const results = [];

// 1) debug crash at ~90 km/h on the flat start straight
await page.evaluate(() => { const r = window.__rr; r.respawnAt('start'); r.setAutopilot(true, 25); });
await page.waitForTimeout(2600);
await page.evaluate(() => { window.__rr.setAutopilot(false); window.__rr.setControls({ throttle: 0, brake: 0, steer: 0 }); window.__rr.crash.crash('debug'); });
let worst = 0;
for (let i = 0; i < 12; i++) {
  await page.waitForTimeout(250);
  const s = await state();
  worst = Math.max(worst, s.jointErrCm);
  if (i === 1) await shot('crash_debug_0.5s');
  if (i === 4) await shot('crash_debug_1.25s');
  if (i % 2 === 0) results.push('debug  ' + JSON.stringify(s));
}
results.push(`debug: worst joint error ${worst} cm`);
await page.waitForTimeout(1500);
results.push('after auto respawn ' + JSON.stringify(await state()));
await page.waitForTimeout(300);
await shot('respawn_ghost');

// 2) nose-dive into the mega landing: in mid-air pitch the bike 80° nose-down (deterministic landing-angle crash)
await page.evaluate(() => { const r = window.__rr; r.setControls(null); r.respawnAt('mega_deck'); r.setAutopilot(true, 99); });
let landed = null;
for (let i = 0; i < 200 && !landed; i++) {
  await page.waitForTimeout(100);
  const m = await page.evaluate(() => window.__rr.bike.mode === 'air' && window.__rr.bike.airTime > 1.2);
  if (m) {
    await page.evaluate(() => {
      const r = window.__rr, b = r.bike.body, q = b.rotation(), Q = r.bike.currQuat.clone().set(q.x, q.y, q.z, q.w);
      const right = r.bike.currPos.clone().set(1, 0, 0).applyQuaternion(Q); // local +X (left); +80° about it = nose down
      const d = Q.clone().setFromAxisAngle(right, 80 * Math.PI / 180).multiply(Q);
      b.setRotation({ x: d.x, y: d.y, z: d.z, w: d.w }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      r.setAutopilot(false); r.setControls({ throttle: 0, brake: 0, steer: 0 });
    });
    for (let k = 0; k < 60; k++) {
      await page.waitForTimeout(100);
      const s = await state();
      if (s.crashed) { landed = s; break; }
    }
    break;
  }
}
results.push('mega nose-dive: ' + JSON.stringify(landed));
await page.waitForTimeout(400);
await shot('crash_megaflip');
worst = 0;
for (let i = 0; i < 6; i++) { await page.waitForTimeout(150); worst = Math.max(worst, (await state()).jointErrCm); }
results.push(`megaflip: worst joint error ${worst} cm, helmet ${(await state()).helmet}`);
// tap to respawn early
await page.evaluate(() => window.__rr.setControls({ throttle: 1, brake: 0, steer: 0 }));
await page.waitForTimeout(150);
results.push('after tap (gas) ' + JSON.stringify(await state()));

// 3) full gas, no steering → head-on into the wall at the end of the track
await page.evaluate(() => { const r = window.__rr; r.setAutopilot(false); r.setControls({ throttle: 0, brake: 0, steer: 0 }); r.respawnAt('finish'); });
await page.waitForTimeout(1300); // ghost period
await page.evaluate(() => window.__rr.setControls({ throttle: 1, brake: 0, steer: 0 }));
let wall = null;
for (let i = 0; i < 80 && !wall; i++) { await page.waitForTimeout(100); const s = await state(); if (s.crashed) wall = s; }
results.push('wall impact: ' + JSON.stringify(wall));
await page.waitForTimeout(500);
await shot('crash_wall');

const log = await page.evaluate(() => window.__rr.log);
console.log(results.join('\n'));
console.log('--- events\n' + log.join('\n'));
console.log('--- errors\n' + errs.join('\n'));
await browser.close();
