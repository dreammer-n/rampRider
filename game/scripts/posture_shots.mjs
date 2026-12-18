// Rider posture screenshots: ride_sit, ride_lean_forward (pose forced, bike rolling slowly on the start straight) and a
// real corner (autopilot through curve_flat, frozen at peak lean). Views: the game's chase camera, close behind, side,
// 3/4 rear, 3/4 front. Run on one or two builds; with two, also writes side-by-side sheets with the reference image.
// usage: node scripts/posture_shots.mjs <outDir> <label=url> [<label=url>] [--ref <png>]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const out = args.shift();
const ri = args.indexOf('--ref');
const ref = ri >= 0 ? args.splice(ri, 2)[1] : null;
const builds = args.map((a) => { const i = a.indexOf('='); return { label: a.slice(0, i), url: a.slice(i + 1) }; });
mkdirSync(out, { recursive: true });

const W = 600, H = 750;
const VIEWS = ['chase', 'back', 'side', 'rear34', 'front34'];
const STATES = ['ride_sit', 'ride_lean_forward', 'corner'];

const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const shots = {}; // label -> state -> view -> dataURL
for (const b of builds) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(b.url + '?debug&level=test');
  await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const r = window.__rr, Hk = r.loop.hooks;
    r.loop.stop();
    document.querySelectorAll('#hud,#icons,#touch,#debug').forEach((e) => { e.style.display = 'none'; });
    const X = (window.__x = {});
    X.adv = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) { Hk.step(dt); Hk.render(1, dt); } };
    X.view = (v) => {
      if (v === 'chase') { r.setCamOverride(null); Hk.render(1, 0); return; }
      r.setCamOverride((c) => {
        const root = r.visual.root, p = root.position, V = p.constructor;
        const f = new V(0, 0, 1).applyQuaternion(root.quaternion), u = new V(0, 1, 0).applyQuaternion(root.quaternion);
        const s = new V().crossVectors(u, f).normalize();
        const at = p.clone().addScaledVector(u, 0.95).addScaledVector(f, -0.05);
        const o = { back: [-2.3, 0, 0.45], side: [0, 2.7, 0.1], rear34: [-1.9, 1.7, 0.45], front34: [1.9, 1.7, 0.3] }[v];
        c.position.copy(at).addScaledVector(f, o[0]).addScaledVector(s, o[1]).addScaledVector(u, o[2]);
        c.up.set(0, 1, 0); c.lookAt(at); c.fov = 40; c.updateProjectionMatrix();
      });
      Hk.render(1, 0);
    };
    X.shot = () => r.renderer.domElement.toDataURL('image/png');
  });
  shots[b.label] = {};
  for (const st of STATES) {
    const info = await page.evaluate((st) => {
      const r = window.__rr, X = window.__x;
      r.setCamOverride(null);
      r.prog.respawn('manual', 0); X.adv(1);
      if (st === 'corner') {
        r.setPose(null); r.setControls(null); r.setAutopilot(true, 13);
        const tr = r.track, names = ['start', 'curve_flat'];
        const fr = tr.frames.filter((f) => f.seg === 1);
        const i0 = tr.frames.indexOf(fr[0]) - 20, f = tr.frames[Math.max(0, i0)];
        r.prog.frame = Math.max(0, i0); r.bike.teleport(f.pos.clone().addScaledVector(f.up, 0.05), f.fwd.clone(), f.up.clone(), 13); r.cam.snap();
        // ride in and freeze at the deepest lean (in the first 6 s)
        let best = 0, n = 0;
        for (let i = 0; i < 360; i++) { X.adv(1); const l = Math.abs(r.visual.lean); if (l > best) { best = l; n = i; } else if (best > 0.3 && l < best * 0.97) break; }
        r.setAutopilot(false); r.setControls({ throttle: 0, brake: 0, steer: 0 });
        return { lean: +(best * 57.3).toFixed(1), frame: n, speed: +(r.bike.speed * 3.6).toFixed(0) };
      }
      // forced pose, bike rolling straight at 4 m/s on the start straight (no lean, no braking)
      const f = r.track.frames[40];
      r.prog.frame = 40; r.bike.teleport(f.pos.clone().addScaledVector(f.up, 0.05), f.fwd.clone(), f.up.clone(), 4); r.cam.snap();
      const w = r.POSES.map((p) => (p === st ? 1 : 0));
      r.setAutopilot(false); r.setControls({ throttle: 0.08, brake: 0, steer: 0 }); r.setPose(w);
      X.adv(150);
      return { speed: +(r.bike.speed * 3.6).toFixed(0), mode: r.bike.mode };
    }, st);
    console.log(b.label, st, JSON.stringify(info));
    shots[b.label][st] = {};
    for (const v of VIEWS) {
      const d = await page.evaluate((v) => { window.__x.view(v); return window.__x.shot(); }, v);
      shots[b.label][st][v] = d;
      writeFileSync(`${out}/${b.label}_${st}_${v}.png`, Buffer.from(d.split(',')[1], 'base64'));
    }
    await page.evaluate(() => { window.__rr.setPose(null); window.__rr.setCamOverride(null); });
  }
  if (errs.length) console.log('page errors', b.label, errs);
  await page.close();
}

// comparison sheets: one per state, rows = builds, columns = views, plus the reference image
if (builds.length) {
  const refUrl = ref ? 'data:image/png;base64,' + readFileSync(ref).toString('base64') : null;
  const page = await browser.newPage({ viewport: { width: 2000, height: 900 } });
  for (const st of STATES) {
    const tw = 240, th = 300;
    const rows = builds.map((b) => `<div class=row><div class=lab>${b.label}</div>${VIEWS.map((v) => `<figure><img src="${shots[b.label][st][v]}" width=${tw} height=${th}><figcaption>${v}</figcaption></figure>`).join('')}</div>`).join('');
    const html = `<style>body{margin:0;background:#15181d;color:#dde;font:14px system-ui}.wrap{display:flex;gap:10px;padding:10px}
      .row{display:flex;gap:4px;align-items:center;margin-bottom:6px}.lab{width:60px;writing-mode:vertical-rl;transform:rotate(180deg);text-align:center;font-weight:600}
      figure{margin:0}figcaption{text-align:center;font-size:12px;color:#9ab}h2{margin:4px 0 8px;font-size:16px}</style>
      <div class=wrap><div><h2>${st}</h2>${rows}</div>${refUrl ? `<div><h2>reference (posture only)</h2><img src="${refUrl}" style="max-height:${builds.length * (th + 24)}px;max-width:520px"></div>` : ''}</div>`;
    await page.setContent(html);
    await page.waitForTimeout(150);
    const el = await page.$('.wrap');
    await el.screenshot({ path: `${out}/compare_${st}.png` });
  }
}
await browser.close();
