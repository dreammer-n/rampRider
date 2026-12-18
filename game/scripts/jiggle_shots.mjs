// Soft-tissue visibility check: 1 m drop onto the start straight, full-rider frames around the moment the glutes hit the
// seat (sim at 1/120 s), with the soft-tissue springs off vs on, from the side and from behind / 3/4 rear.
// Also records a 4x slow-motion clip (springs on). usage: node scripts/jiggle_shots.mjs <url> <outDir> [dropM]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const [url, out, drop = '1'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
await page.goto(url + '?debug&level=test');
await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
await page.waitForTimeout(500);
await page.evaluate(() => {
  const r = window.__rr, H = r.loop.hooks; r.loop.stop();
  document.querySelectorAll('#hud,#icons,#touch,#debug').forEach((e) => { e.style.display = 'none'; });
  const X = (window.__x = { acc: 0 });
  X.adv = (dt) => { X.acc += dt; while (X.acc >= 1 / 60 - 1e-9) { H.step(1 / 60); X.acc -= 1 / 60; } H.render(X.acc * 60, dt); };
  X.view = (v) => r.setCamOverride((c) => {
    const root = r.visual.root, V = root.position.constructor;
    const f = new V(0, 0, 1).applyQuaternion(root.quaternion), u = new V(0, 1, 0).applyQuaternion(root.quaternion);
    const s = new V().crossVectors(u, f).normalize();
    const at = new V(); r.rider.bones.pelvis.getWorldPosition(at); at.addScaledVector(u, 0.05);
    const o = { side: [-0.1, 2.6, 0.25], rear: [-2.1, 1.3, 0.55] }[v];   // whole rider + bike in frame, normal viewing distance
    c.position.copy(at).addScaledVector(f, o[0]).addScaledVector(s, o[1]).addScaledVector(u, o[2]);
    c.up.set(0, 1, 0); c.lookAt(at); c.fov = 42; c.updateProjectionMatrix();
  });
  X.grab = () => { const cv = r.renderer.domElement; return cv.toDataURL('image/jpeg', 0.9); };
});
const OFFS = [-0.04, 0, 0.04, 0.08, 0.12, 0.17, 0.24, 0.34];
const sheets = {};
for (const mode of ['off', 'on']) for (const view of ['side', 'rear']) {
  const res = await page.evaluate(({ mode, view, h, OFFS }) => {
    const r = window.__rr, X = window.__x;
    const keep = window.__keep ??= { g: r.RIDER.glute.maxCm, c: r.RIDER.chest.maxCm };
    r.RIDER.glute.maxCm = mode === 'on' ? keep.g : 0.001; r.RIDER.chest.maxCm = mode === 'on' ? keep.c : 0.001;
    X.view(view);
    // pass 1: find the seat-contact time; pass 2: grab frames relative to it (deterministic replay)
    const run = (grabAt) => {
      r.dropTest(h); X.acc = 0; let t = 0, contact = -1, land = -1; const shots = []; let k = 0, peak = 0;
      for (let i = 0; i < 120 * 3; i++) {
        X.adv(1 / 120); t += 1 / 120;
        if (land < 0 && r.bike.mode === 'ground') land = t;
        if (land >= 0 && contact < 0 && r.rider.absorb.y < 0) contact = t;
        if (contact >= 0 && t - contact < 0.5) peak = Math.max(peak, ...r.rider.springs.list.filter((s) => s.group !== 'hair').map((s) => s.offset * 100));
        if (grabAt && k < grabAt.length && t >= grabAt[k] - 1e-6) { shots.push(X.grab()); k++; }
      }
      return { contact, land, shots, peak };
    };
    const a = run(null);
    const b = run(OFFS.map((o) => a.contact + o));
    return { shots: b.shots, contactAfterTouchdown: +(a.contact - a.land).toFixed(3), peakCm: +b.peak.toFixed(2) };
  }, { mode, view, h: +drop, OFFS });
  console.log(mode, view, 'seat contact', res.contactAfterTouchdown, 's after touchdown, soft peak', res.peakCm, 'cm');
  sheets[`${mode}_${view}`] = res.shots;
}
// slow-motion clip, springs on, rear 3/4 then side
const clip = await page.evaluate(async (h) => {
  const r = window.__rr, X = window.__x, cv = r.renderer.domElement;
  r.RIDER.glute.maxCm = window.__keep.g; r.RIDER.chest.maxCm = window.__keep.c;
  const st = cv.captureStream(0), tr = st.getVideoTracks()[0];
  const rec = new MediaRecorder(st, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 4e6 }); const ch = []; rec.ondataavailable = (e) => ch.push(e.data); rec.start();
  for (const v of ['rear', 'side']) {
    X.view(v); r.dropTest(h); X.acc = 0; const t0 = performance.now();
    for (let i = 0; i < 120 * 1.6; i++) { X.adv(1 / 120); tr.requestFrame(); const due = t0 + (i + 1) * (1000 / 30), w = due - performance.now(); if (w > 0) await new Promise((s) => setTimeout(s, w)); }
  }
  rec.stop(); await new Promise((s) => { rec.onstop = s; });
  const b = new Blob(ch, { type: 'video/webm' });
  return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
}, +drop);
writeFileSync(`${out}/jiggle_${drop}m_slowmo4x.webm`, Buffer.from(clip.split(',')[1], 'base64'));
// sheet: rows off/on per view, columns = time since seat contact
const html = `<style>body{margin:0;background:#15181d;color:#dde;font:13px system-ui}.r{display:flex;gap:3px;align-items:center;margin:3px}
 .l{width:120px}img{width:200px;height:200px}.t{display:flex;gap:3px;margin-left:126px}.t div{width:200px;text-align:center;color:#9ab}</style>
 <div id=w style="padding:8px;display:inline-block"><div style="font-weight:600;margin:4px">${drop} m drop: glutes hit the seat at 0 s (soft-tissue springs off vs on)</div>
 <div class=t>${OFFS.map((o) => `<div>${o >= 0 ? '+' : ''}${o.toFixed(2)} s</div>`).join('')}</div>
 ${Object.entries(sheets).map(([k, s]) => `<div class=r><div class=l>${k.replace('_', ' / ')}</div>${s.map((d) => `<img src="${d}">`).join('')}</div>`).join('')}</div>`;
const p2 = await browser.newPage({ viewport: { width: 1900, height: 1000 } });
await p2.setContent(html); await p2.waitForTimeout(200);
await (await p2.$('#w')).screenshot({ path: `${out}/jiggle_${drop}m_strip.png` });
await browser.close();
