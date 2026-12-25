// Real input events: keyboard (W, A/D, C, F3, Esc, R) on desktop; multi-touch GAS + RIGHT on a phone profile.
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let fails = 0;
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) fails++; };
/** loaded: our loader is gone, and so is Playgama Bridge's own splash, which covers the screen up to ~1 s longer (taps land on it) */
const ready = async (page) => { await page.waitForFunction(() => window.__rr && !document.getElementById('loading') && !document.getElementById('loading-overlay'), null, { timeout: 60000 }); await page.waitForTimeout(500); };
const st = (page) => page.evaluate(() => ({ v: window.__rr.bike.speed * 3.6, yaw: window.__rr.bike.yawRate, steer: window.__rr.bike.steer, cam: window.__rr.cam.modeName, paused: window.__rr.loop.paused, d: window.__rr.prog.distance, dbg: !document.getElementById('debug').hidden }));

{ // keyboard
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(base + '?debug&level=test');
  await ready(page);
  await page.waitForTimeout(500); await page.keyboard.down('KeyW'); await page.waitForTimeout(1500);
  let s = await st(page); ok(s.v > 20, `W accelerates (${s.v.toFixed(0)} km/h)`);
  await page.keyboard.down('KeyD'); await page.waitForTimeout(300);
  s = await st(page); ok(s.yaw > 0.1, `D steers right (yawRate ${s.yaw.toFixed(2)})`);
  await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyC'); await page.waitForTimeout(100); s = await st(page); ok(s.cam === 'far', `C toggles camera (${s.cam})`);
  await page.keyboard.press('KeyC'); await page.waitForTimeout(100); s = await st(page); ok(s.cam === 'close', `C again: close camera (${s.cam})`);
  await page.keyboard.press('KeyC'); await page.waitForTimeout(100); s = await st(page); ok(s.cam === 'near', `C a third time: back to near (${s.cam})`);
  await page.keyboard.press('F3'); await page.waitForTimeout(400); s = await st(page); ok(s.dbg === false, 'F3 hides the debug overlay');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100); s = await st(page); ok(s.paused, 'Esc pauses');
  const pausedD = s.d; await page.waitForTimeout(500); s = await st(page); ok(Math.abs(s.d - pausedD) < 0.01, 'simulation frozen while paused');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100); s = await st(page); ok(!s.paused, 'Esc resumes');
  await page.keyboard.press('KeyR'); await page.waitForTimeout(200); s = await st(page); ok(s.d < 10 && Math.abs(s.v) < 3, `R respawns at start (d=${s.d.toFixed(1)})`);
  await page.setViewportSize({ width: 600, height: 900 }); await page.waitForTimeout(300);
  s = await st(page); ok(s.d < 10, 'resize to portrait keeps the game state');
  await page.keyboard.press('KeyC'); await page.waitForTimeout(100); await page.keyboard.press('KeyC'); await page.waitForTimeout(1500);
  await page.reload(); await ready(page); s = await st(page); ok(s.cam === 'close', `the camera is remembered after a reload (${s.cam})`);
  await page.close();
}
{ // touch, phone portrait, two fingers at once
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(base + '?debug&level=test');
  await ready(page);
  ok(await page.evaluate(() => !document.getElementById('touch').hidden), 'touch controls shown on a touch device');
  const c = async (sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const gas = await c('[data-act="gas"]'), right = await c('[data-act="right"]');
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gas.x, y: gas.y, id: 1 }] });
  await page.waitForTimeout(1500);
  let s = await st(page); ok(s.v > 20, `GAS (touch) accelerates (${s.v.toFixed(0)} km/h)`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gas.x, y: gas.y, id: 1 }, { x: right.x, y: right.y, id: 2 }] });
  await page.waitForTimeout(300);
  s = await st(page); ok(s.yaw > 0.1 && s.v > 20, `GAS + ▶ together: still accelerating and steering right (yawRate ${s.yaw.toFixed(2)})`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(800);
  s = await st(page); ok(Math.abs(s.steer) < 0.05, `release stops steering (steer input ${s.steer.toFixed(3)})`);
  const cam = await c('[data-act="camera"]');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cam.x, y: cam.y, id: 3 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(100);
  s = await st(page); ok(s.cam === 'far', 'camera icon (touch) toggles camera');
  await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(300);
  s = await st(page); ok(s.d > 5, `rotate to landscape keeps the ride going (d=${s.d.toFixed(0)})`);
  await page.screenshot({ path: process.argv[3] ?? 'rotated.png' });
  await ctx.close();
}
await browser.close();
process.exit(fails ? 1 : 0);
