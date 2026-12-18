// Environment check (sky image, cloud sea, puffs): gameplay views portrait + landscape, a mid-air view over the sea,
// the sky seam (camera aimed at u = 0), and the sun (camera aimed along the light: the drawn sun must sit at the centre).
// usage: node scripts/env_shots.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = process.argv[3] ?? '../docs/reports/env';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
async function open(w, h, level = '1') {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /warn/i.test(m.type())) errs.push(m.text()); });
  await page.goto(`${BASE}?debug&level=${level}`);
  await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
  await page.waitForTimeout(1500);   // textures in, fade done
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks;
    r.loop.stop();
    document.getElementById('debug').hidden = true;
    window.__adv = (sec, until) => { for (let i = 0; i < Math.round(sec * 60); i++) { H.step(1 / 60); H.render(1, 1 / 60); if (until && until()) return true; } H.render(1, 1 / 60); return false; };
    r.restart();
    window.__adv(6, () => r.race.state === 'running');
  });
  return { page, errs };
}
const { page, errs } = await open(390, 844);
await page.screenshot({ path: `${OUT}/ride_start_portrait.png` });
await page.evaluate(() => { const r = window.__rr; r.setAutopilot(true, 99); window.__adv(60, () => r.bike.mode === 'air' && r.bike.airTime > 1.0); });
await page.screenshot({ path: `${OUT}/ride_air_portrait.png` });
await page.evaluate(() => { const r = window.__rr; window.__adv(8); });
await page.screenshot({ path: `${OUT}/ride_later_portrait.png` });
// sun + seam checks with a fixed camera
const aim = async (name, dir) => {
  const v = await page.evaluate((d) => {
    const r = window.__rr, T = r.THREE, c = r.cam.camera;
    r.setCamOverride((cam) => { cam.position.copy(r.bike.currPos).add(new T.Vector3(0, 3, 0)); cam.lookAt(cam.position.clone().add(new T.Vector3(...d))); });
    window.__adv(0.05);
    // brightest pixel in the frame
    const gl = r.renderer.getContext(); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    r.renderer.render(r.scene, c);
    const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let best = -1, bx = 0, by = 0, n = 0, sx = 0, sy = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, l = px[i] + px[i + 1] + px[i + 2]; if (l > best) best = l; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, l = px[i] + px[i + 1] + px[i + 2]; if (l >= best - 3) { sx += x; sy += y; n++; } }
    return { w, h, cx: sx / n, cy: h - sy / n, n, best };
  }, dir);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  return v;
};
const sunDir = await page.evaluate(() => window.__rr.env.sunDir.toArray());
const sun = await aim('check_sun_centre', sunDir);
console.log('sun dir', sunDir.map((x) => x.toFixed(3)).join(','), '→ brightest blob centre', sun.cx.toFixed(0), sun.cy.toFixed(0), 'of', sun.w, 'x', sun.h, `(${sun.n} px)`);
await aim('check_sky_seam', [-1, 0.25, 0]);
await aim('check_down_sea', [0.3, -1, 0.2]);
await page.evaluate(() => window.__rr.setCamOverride(null));
const info = await page.evaluate(() => { window.__adv(0.1); return window.__rr.info(); });
console.log('draw calls', info.calls, 'tris', info.triangles);
await page.evaluate(() => { window.__rr.screen('title'); window.__adv(2); });
await page.screenshot({ path: `${OUT}/title.png` });
await page.evaluate(() => { window.__rr.screen('garage'); window.__adv(2); });
await page.screenshot({ path: `${OUT}/garage.png` });
console.log('errors portrait', errs);
await page.close();
const L = await open(844, 390, '3');
await L.page.evaluate(() => { const r = window.__rr; r.setAutopilot(true, 99); window.__adv(14); });
await L.page.screenshot({ path: `${OUT}/ride_landscape_l3.png` });
console.log('errors landscape', L.errs);
await browser.close();
