// Obstacle interaction test (M4): a heavy hit is a crash, light props get knocked away without one, the planned clean
// line through a moving section passes with near-misses. Deterministic fixed steps; saves frame sequences to
// docs/reports/m4/frames/obst_<case>_NN.png and results to docs/reports/m4/obstacles.json.
// usage: node scripts/obstacle_test.mjs [baseUrl]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const OUT = '../docs/reports/m4/frames';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let page = await browser.newPage({ viewport: { width: 540, height: 960 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

async function load(level) {
  // a fresh browser context (fresh save) each time: with a save from the previous level the game opens on the title,
  // which parks the bike (the production build keeps its save through the Bridge, not only in localStorage)
  await page.context().close().catch(() => {});
  page = await (await browser.newContext({ viewport: { width: 540, height: 960 } })).newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${BASE}?debug&level=${level}`);
  // the level builds after the debug hook exists: wait for this level's track and obstacles
  await page.waitForFunction((id) => window.__rr && String(window.__rr.level?.id) === String(id) && window.__rr.obstacles && window.__rr.track, level, { timeout: 90000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const r = window.__rr; r.loop.stop();
    window.__ev = [];
    for (const n of ['nearMiss', 'obstacleHit', 'combo']) r.events.on(n, (e) => window.__ev.push({ n, ...e }));
  });
}

/**
 * Put the bike `back` frames before obstacle `idx` (first of `kind` if idx < 0), `x` m right of the centreline (default:
 * the obstacle's own lateral), at `speed`, after `wait` s of level clock; then coast straight for `secs`.
 */
async function ride(name, { kind, nth = 0, back = 40, x, speed = 16, wait = 0, secs = 3.5, pilot = false, shots = true }) {
  const setup = await page.evaluate(({ kind, nth, back, x, speed, wait, pilot }) => {
    const r = window.__rr, H = r.loop.hooks, T = r.track, O = r.obstacles;
    r.restart(); r.skipCountdown(); r.setStunt(false);
    window.__ev.length = 0;
    // a prop on a straight approach, away from the edge (formations put props on curves and edges too)
    const straight = (o) => o.frame >= back && T.frames[o.frame - back].fwd.dot(T.frames[o.frame].fwd) > 0.9995 && Math.abs(o.x) < T.frames[o.frame].width / 2 - 0.5 && !T.segments[T.frames[o.frame].seg].kicker;
    const specs = O.specs.filter((o) => o.kind === kind && (!['cone', 'barrel', 'crate'].includes(kind) || straight(o)));
    const o = specs[nth];
    if (!o) return null;
    // let the level clock run (moving obstacles' phase) with the bike parked at the start
    r.setControls({ throttle: 0, brake: 1, steer: 0 });
    for (let i = 0; i < Math.round(wait * 60); i++) H.step(1 / 60);
    const fi = Math.max(0, o.frame - back), f = T.frames[fi];
    const lat = x ?? Math.max(-f.width / 2 + 0.9, Math.min(f.width / 2 - 0.9, o.x));
    const pos = f.pos.clone().addScaledVector(f.right, lat);
    r.bike.teleport(pos, f.fwd, f.up, speed); r.prog.frame = fi; r.cam.snap();
    if (pilot) { r.setControls(null); r.setAutopilot(true, 99); } else { r.setAutopilot(false); r.setControls({ throttle: speed > r.bike.speed ? 0.3 : 0, brake: 0, steer: 0 }); }
    const props = O.props.map((p) => { const t = p.body.translation(); return [t.x, t.y, t.z]; });
    window.__case = { props, crashed: null, minClear: Infinity, t: 0, target: O.props.find((p) => p.spec === o), closest: 99 };
    return { frame: o.frame, x: o.x, kind: o.kind };
  }, { kind, nth, back, x, speed, wait, pilot });
  if (!setup) return { name, ok: false, why: `no ${kind}` };
  const frames = [];
  let shot = 0;
  for (let chunk = 0; chunk < Math.round(secs * 20); chunk++) {
    await page.evaluate(() => {
      const r = window.__rr, H = r.loop.hooks, C = window.__case;
      for (let k = 0; k < 3; k++) {
        H.step(1 / 60); C.t += 1 / 60;
        if (r.crash.crashed && !C.crashed) C.crashed = r.crash.reason;
        if (!r.crash.crashed) C.minClear = Math.min(C.minClear, r.obstacles.nearest);
        { const fr = r.track.frames[r.prog.frame]; if (!r.crash.crashed) C.rise = Math.max(C.rise ?? 0, r.bike.currPos.y - fr.pos.y); }
        if (C.target) { const b = r.bike.currPos; C.closest = Math.min(C.closest, Math.hypot(b.x - C.target.pos.x, b.z - C.target.pos.z)); }
      }
      H.render(1, 3 / 60);
    });
    if (shots && chunk % 6 === 0 && shot < 10) {
      const f = `${OUT}/obst_${name}_${String(shot++).padStart(2, '0')}.png`;
      await page.screenshot({ path: f }); frames.push(f);
    }
  }
  const res = await page.evaluate(() => {
    const r = window.__rr, O = r.obstacles, C = window.__case;
    let moved = 0, maxMove = 0;
    O.props.forEach((p, i) => {
      const t = p.body.translation(), a = C.props[i];
      const d = Math.hypot(t.x - a[0], t.y - a[1], t.z - a[2]);
      if (d > 0.3) moved++;
      maxMove = Math.max(maxMove, d);
    });
    return { rise: +(C.rise ?? 0).toFixed(2), closest: C.target ? +C.closest.toFixed(2) : undefined, hit: C.target?.hit, crashed: C.crashed, moved, maxMove: +maxMove.toFixed(2), minClear: +C.minClear.toFixed(2), events: window.__ev.map((e) => e.n + (e.clearance !== undefined ? ' ' + e.clearance.toFixed(2) : '')) };
  });
  return { name, ...setup, ...res, frames: frames.length };
}

const results = [];
const check = (r, ok, why) => { r.ok = ok; r.why = why; results.push(r); console.log(`${ok ? 'PASS' : 'FAIL'} ${r.name.padEnd(14)} ${why}  ${JSON.stringify({ at: r.frame, x: r.x, closest: r.closest, hit: r.hit, crashed: r.crashed, moved: r.moved, maxMove: r.maxMove, minClear: r.minClear, events: r.events })}`); };

// ---- level 1 (tutorial): barriers, cones
await load(1);
let r = await ride('barrier', { kind: 'barrier', speed: 18, secs: 3 });
check(r, r.crashed === 'obstacle', 'head-on into a concrete barrier at 65 km/h is an obstacle crash');
r = await ride('cone', { kind: 'cone', speed: 14, secs: 2.5 });
check(r, !r.crashed && r.moved >= 1, 'a cone is knocked away, no crash');
r = await ride('hammer_line', { kind: 'hammer', back: 90, pilot: true, secs: 6 });
check(r, !r.crashed, 'the planned clean line passes the hammer');

// hammer hit: sweep the arrival phase until the head connects (it must, for some phase)
let hit = null;
for (let k = 0; k < 8 && !hit; k++) {
  const rr = await ride('hammer_hit', { kind: 'hammer', speed: 18, wait: k * 0.45, x: 0, secs: 2.6, shots: false });
  if (rr.crashed === 'obstacle') hit = { ...rr, wait: k * 0.45 };
}
if (hit) r = await ride('hammer_hit', { kind: 'hammer', speed: 18, wait: hit.wait, x: 0, secs: 2.6 });
check(r = hit ? r : { name: 'hammer_hit', crashed: null }, !!hit && r.crashed === 'obstacle', `the swinging hammer knocks the rider off (phase sweep, hit at wait ${hit?.wait ?? '-'} s)`);

// ---- level 2: pusher, spinner
await load(2);
for (const kind of ['pusher', 'spinner']) {
  r = await ride(`${kind}_line`, { kind, back: 90, pilot: true, secs: 6 });
  check(r, !r.crashed, `the planned clean line passes the ${kind}`);
}
// ---- barrels: the first level with a barrel on a straight approach outside a jump-over row
for (let lv = 3; lv <= 10; lv++) { await load(lv); r = await ride('barrel', { kind: 'barrel', speed: 14, secs: 2.5 }); if (r.kind) break; }
check(r, !r.crashed && r.moved >= 1, 'a barrel is knocked away, no crash');
// ---- crate stacks: the first level from 4 (where they are introduced) with one on a straight approach
for (let lv = 4; lv <= 10; lv++) { await load(lv); r = await ride('crate', { kind: 'crate', speed: 14, secs: 2.5 }); if (r.kind) break; }
check(r, !r.crashed && r.moved >= 1, 'a crate stack topples, no crash');
// ---- level 5: crusher walls (road pass)
await load(5);
r = await ride('crusher_line', { kind: 'crusher', back: 90, pilot: true, secs: 6 });
check(r, !r.crashed, 'the planned clean line passes the crusher');
let ch = null;
for (let k = 0; k < 10 && !ch; k++) {
  const rr = await ride('crusher_hit', { kind: 'crusher', speed: 14, wait: k * 0.45, x: 0, secs: 2.6, shots: false });
  if (rr.crashed === 'obstacle') ch = { ...rr, wait: k * 0.45 };
}
if (ch) r = await ride('crusher_hit', { kind: 'crusher', speed: 14, wait: ch.wait, x: 0, secs: 2.6 });
check(r = ch ? r : { name: 'crusher_hit', crashed: null }, !!ch && r.crashed === 'obstacle' && r.rise < 1.5, `closing crusher walls are a clean obstacle crash, the bike is not launched (hit at wait ${ch?.wait ?? '-'} s, rise ${r.rise} m)`);

const nm = results.flatMap((x) => x.events ?? []).filter((e) => e.startsWith('nearMiss')).length;
console.log(`near-miss events over the clean-line runs: ${nm}`);
results.push({ name: 'nearMiss_total', count: nm });

writeFileSync('../docs/reports/m4/obstacles.json', JSON.stringify(results, null, 1));
console.log('errors', errs);
await browser.close();
