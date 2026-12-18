// Respawn at a checkpoint, autopilot, and grab frames once the bike passes a distance. Prints state per frame.
// usage: node scripts/shots.mjs <checkpoint> <fromDistance> <count> <intervalMs> <outPrefix> [w h]
import { chromium } from 'playwright-core';
const [cp, from, count, every, prefix, w = '1280', h = '720'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
await page.goto('http://localhost:5173/?debug&level=test');
await page.waitForFunction(() => window.__rr, null, { timeout: 60000 });
await page.evaluate((cp) => { window.__rr.respawnAt(cp); window.__rr.setAutopilot(true); }, cp);
await page.waitForFunction((d) => window.__rr.prog.distance >= d, +from, { timeout: 60000, polling: 16 });
for (let i = 0; i < +count; i++) {
  const s = await page.evaluate(() => { const r = window.__rr, b = r.bike; const f = { x: 0, y: 0, z: 1 };
    const q = b.currQuat; const fy = 2 * (q.y * q.z - q.w * q.x); // forward.y from quaternion
    const w = b.body.angvel(), lv = b.body.linvel();
    return `d=${r.prog.distance.toFixed(1)} ${b.mode} v=${(b.speed * 3.6).toFixed(0)} y=${b.currPos.y.toFixed(2)} pitch=${(Math.asin(Math.max(-1, Math.min(1, fy))) * 57.3).toFixed(0)} velPitch=${(Math.atan2(lv.y, Math.hypot(lv.x, lv.z)) * 57.3).toFixed(0)} w=(${w.x.toFixed(1)},${w.y.toFixed(1)},${w.z.toFixed(1)}) wF=${b.wheels[0].contact} wR=${b.wheels[1].contact}`; });
  await page.screenshot({ path: `${prefix}_${String(i).padStart(2, '0')}.png` });
  console.log(i, s);
  await page.waitForTimeout(+every);
}
console.log(await page.evaluate(() => window.__rr.log.join('\n')));
await browser.close();
