// Landing rule test: a wheel on the road first always rides on, at any angle; the rider first is a crash.
// Drops the bike on level 1's start straight at every attitude and compares the result with the geometry (what is lowest).
// usage: node scripts/landing_test.mjs [baseUrl] [stepDeg]
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:4175/', STEP = +(process.argv[3] ?? 15);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 200, height: 300 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`${BASE}?web&debug&level=1`);
await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
const rows = await page.evaluate((STEP) => {
  const r = window.__rr, H = r.loop.hooks, T = r.THREE, F = r.track.frames, B = r.bike;
  r.loop.stop(); r.renderer.render = (s) => s.updateMatrixWorld();
  const f = F.find((x, i) => i > 12), out = [];
  const pos = new T.Vector3(), q0 = new T.Quaternion(), q = new T.Quaternion(), m = new T.Matrix4(), p = new T.Vector3(), up = new T.Vector3();
  const fwd = (f.t ?? f.tan ?? f.fwd ?? f.dir).clone(), left = new T.Vector3();
  const cases = [];
  for (let pitch = -180; pitch < 180; pitch += STEP) for (const roll of [0, 30, 60, 90]) for (const yaw of [0, 60]) for (const v of [8, 20]) cases.push([pitch, roll, yaw, v]);
  for (const [pitch, roll, yaw, v] of cases) {
    r.restart(); r.skipCountdown(); r.setControls({ throttle: 0, brake: 0, steer: 0 });
    for (let i = 0; i < 4; i++) { H.step(1 / 60); H.render(1, 1 / 60); }
    const n = new T.Vector3(0, 1, 0);
    left.crossVectors(n, fwd).normalize();
    q0.setFromRotationMatrix(m.makeBasis(left, n, new T.Vector3().crossVectors(left, n)));
    q.setFromEuler(new T.Euler(pitch * Math.PI / 180, yaw * Math.PI / 180, roll * Math.PI / 180, 'YXZ')).premultiply(q0);
    // what is lowest: wheels (balls of the wheel radius) or the rider's head / chest
    let wheel = 9, rider = 9;
    for (const w of r.BIKE.wheels) wheel = Math.min(wheel, p.set(0, w.restY, w.z).applyQuaternion(q).y - w.radius);
    for (const [y, z, rad] of [[1.75, 0.2, 0.12], [1.5, 0.03, 0.13]]) rider = Math.min(rider, p.set(0, y, z).applyQuaternion(q).y - rad);
    pos.copy(f.p ?? f.pos); pos.y += 1.2 - Math.min(wheel, rider);
    B.dropAt(pos, fwd, n, 0, v);
    B.body.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
    B.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    B.body.setLinvel({ x: fwd.x * v, y: -6, z: fwd.z * v }, true);
    B.readPose(); B.prevPos.copy(B.currPos); B.prevQuat.copy(B.currQuat);
    r.crash.ghost = 0; r.crash.softLand = 0;
    let why = '', t = 0, level = -1, maxUp = 0;
    H.render(1, 1 / 60);
    for (let i = 0; i < 100 && !why; i++) {
      H.step(1 / 60); H.render(1, 1 / 60);
      if (r.crash.crashed) why = r.crash.reason;
      up.set(0, 1, 0).applyQuaternion(B.currQuat);
      if (level < 0 && B.mode === 'ground' && !B.isRighting && up.y > 0.95) level = i / 60;
    }
    out.push({ pitch, roll, yaw, v, lead: +(rider - wheel).toFixed(2), why, level, v1: +B.velocity.length().toFixed(1), mode: B.mode, up: +up.y.toFixed(2) });
  }
  return out;
}, STEP);
await browser.close();
let bad = 0, rode = 0, crashed = 0, close = 0;
for (const x of rows) {
  const wheelFirst = x.lead > 0, ok = wheelFirst ? !x.why && x.level >= 0 : !!x.why;
  if (Math.abs(x.lead) < 0.15) { close++; continue; }                // too close to call (the road isn't quite level): either is fair
  if (x.why) crashed++; else rode++;
  if (!ok) { bad++; console.log('FAIL', JSON.stringify(x)); }
}
console.log(`${rows.length} landings: ${rode} rode on, ${crashed} crashed, ${close} too close to call, ${bad} wrong; page errors ${errs.length}`);
process.exit(bad || errs.length ? 1 : 0);
