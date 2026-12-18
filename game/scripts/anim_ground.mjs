// Standing clips: boot soles vs the deck under them (raycast down from each ankle), per clip, at the results park.
// usage: node scripts/anim_ground.mjs [baseUrl]
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: { width: 420, height: 560 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem('rr_save', JSON.stringify({ v: 2, onboarded: true, wallet: 9000 })));
const page = await ctx.newPage();
await page.goto(BASE + '?debug&animtest');
await page.waitForFunction(() => window.__rr && window.__rr.show.anim, null, { timeout: 90000 });
const res = await page.evaluate(() => {
  const r = window.__rr, THREE = r.THREE;
  r.flow.openGarage();
  r.loop.stop();
  const H = r.loop.hooks, adv = (s) => { for (let i = 0; i < Math.round(s * 30); i++) H.render(1, 1 / 30); };
  adv(1);
  const out = {};
  const ray = new THREE.Raycaster(); const down = new THREE.Vector3(0, -1, 0);
  const under = (o, root) => { for (let q = o; q; q = q.parent) if (q === root) return true; return false; };
  const tri = []; r.scene.traverse((o) => { if (o.isMesh && o.visible && !o.isSkinnedMesh && !under(o, r.visual.root) && !/cloud|sky|sea|water|glow|halo/i.test(o.name)) tri.push(o); });
  const ground = (p) => { ray.set(p.clone().add(new THREE.Vector3(0, 1.5, 0)), down); const h = ray.intersectObjects(tri, false).find((x) => x.point.y < p.y + 1.4); return h ? h.point.y : NaN; };
  const sole = (b) => { const p = new THREE.Vector3(); b.getWorldPosition(p); return p; };
  for (const n of ['stand_idle', 'stand_confident', 'stand_thumbs_up', 'stand_dance', 'stand_dance_twerk']) {
    r.show.debugPlay(n, 1, false); adv(0.3);
    let min = Infinity, max = -Infinity;
    for (let k = 0; k < 10; k++) {
      adv(0.25);
      for (const s of ['L', 'R']) {
        const p = sole(r.rider.bones['foot_' + s]); const g = ground(p);
        const d = p.y - g; min = Math.min(min, d); max = Math.max(max, d);
      }
    }
    out[n] = { ankleAboveGround: [+min.toFixed(3), +max.toFixed(3)] };
  }
  // reference: the bike root vs ground, and the ankle height in the rest pose (rig space)
  const br = new THREE.Vector3(); r.visual.leanPivot.children[0].getWorldPosition(br);
  out.bikeRootAboveGround = +(br.y - ground(br)).toFixed(3);
  out.meshes = tri.length;
  return out;
});
console.log(JSON.stringify(res, null, 1));
await browser.close();
