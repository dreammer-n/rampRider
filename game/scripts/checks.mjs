// Scenario checks: mega jump from a standstill on the deck; wheelie on the start straight; brake/reverse.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.goto((process.argv[3] ?? 'http://localhost:5173/') + '?debug&level=test');
await page.waitForFunction(() => window.__rr, null, { timeout: 60000 });
const st = () => page.evaluate(() => { const r = window.__rr, b = r.bike, q = b.currQuat; const fy = 2 * (q.y * q.z - q.w * q.x);
  return `d=${r.prog.distance.toFixed(0)} ${b.mode}${b.wheelie ? '+wheelie' : ''} v=${(b.speed * 3.6).toFixed(0)} pitch=${(Math.asin(Math.max(-1, Math.min(1, fy))) * 57.3).toFixed(0)} F=${b.wheels[0].contact} R=${b.wheels[1].contact}`; });

console.log('== mega from standstill on the deck (autopilot)');
await page.evaluate(() => { window.__rr.log.length = 0; window.__rr.respawnAt('mega_deck'); window.__rr.setAutopilot(true); });
await page.waitForTimeout(9000);
console.log(await page.evaluate(() => window.__rr.log.join('\n')));
console.log('== wheelie: full gas 2 s, then gas+brake 1.6 s (stays on the 50 m start straight), then gas');
console.log('== wheelie: full gas 4 s, then gas+brake 3 s, then gas');
await page.evaluate(() => { window.__rr.setAutopilot(false); window.__rr.respawnAt('start'); window.__rr.setControls({ throttle: 1, brake: 0, steer: 0 }); });
await page.waitForTimeout(3000);
console.log('gas   ', await st());
await page.evaluate(() => window.__rr.setControls({ throttle: 1, brake: 1, steer: 0 }));
for (let i = 0; i < 4; i++) { await page.waitForTimeout(400); console.log('wheel ', await st()); }
await page.evaluate(() => window.__rr.setControls({ throttle: 1, brake: 0, steer: 0 }));
await page.waitForTimeout(800); console.log('gas   ', await st());
await page.screenshot({ path: process.argv[2] + '_end.png' });

console.log('== brake to stop, then reverse');
await page.evaluate(() => window.__rr.setControls({ throttle: 0, brake: 1, steer: 0 }));
await page.waitForTimeout(1500); console.log('brake ', await st());
await page.waitForTimeout(2500); console.log('rev   ', await st());

console.log('== steer full right at 60 km/h on the start straight (turn radius)');
await page.evaluate(() => { window.__rr.respawnAt('start'); window.__rr.setControls({ throttle: 1, brake: 0, steer: 0 }); });
await page.waitForTimeout(1500);
await page.evaluate(() => window.__rr.setControls({ throttle: 0, brake: 0, steer: 1 }));
await page.waitForTimeout(500);
console.log('steer ', await st(), 'yawRate', await page.evaluate(() => window.__rr.bike.yawRate.toFixed(2)));
await page.screenshot({ path: process.argv[2] + '_turn.png' });
await browser.close();
