// Physics pass recordings (bike handling + rider springs/landing). Deterministic: the game loop is stopped and the
// fixed steps + render are driven from here; clips are paced in real time for MediaRecorder (WebM, 30 fps).
//   A) drop tests 1 / 3 / 10 m (current build): side view, normal speed + 4x slow motion clip, frame strip,
//      telemetry graphs (pelvis drop, suspension, soft tissue, ponytail) and a 30/60/120 fps consistency check.
//   B) before/after scenarios on both builds: hill launch (kicker), crest, mega ramp flip, hard landing, cornering,
//      steep climb (mega drop ridden uphill), crash onto the side. Clips + before/after frame strips + telemetry.
// usage: node scripts/physics_pass.mjs <afterUrl> <beforeUrl> <outDir>
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const AFTER = process.argv[2] ?? 'http://localhost:4173/';
const BEFORE = process.argv[3] ?? 'http://localhost:4174/';
const OUT = process.argv[4] ?? '../docs/reports/physics_pass';
const ONLY = process.argv[5] ?? 'AB';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });

const save64 = (name, data) => {
  const buf = Buffer.from(data.split(',')[1], 'base64');
  try { writeFileSync(`${OUT}/${name}`, buf); } catch (e) { const alt = name.replace(/(\.\w+)$/, '_new$1'); writeFileSync(`${OUT}/${alt}`, buf); console.log('locked, wrote', alt); }
};

async function open(url, w = 960, h = 540) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(url + '?debug&level=test');
  await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
  await page.waitForTimeout(800);
  // in-page helpers: deterministic stepping, recorder, frame grabs, side camera
  await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks, canvas = r.renderer.domElement;
    r.loop.stop();
    document.querySelectorAll('#hud,#icons,#touch,#debug').forEach((e) => { e.style.display = 'none'; });
    const X = (window.__x = { acc: 0, rec: null, chunks: [], track: null, label: '' });
    X.advance = (dt) => { X.acc += dt; while (X.acc >= 1 / 60 - 1e-9) { H.step(1 / 60); X.acc -= 1 / 60; } H.render(X.acc * 60, dt); };
    X.start = () => {
      const s = canvas.captureStream(0); X.track = s.getVideoTracks()[0];
      X.rec = new MediaRecorder(s, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 5e6 }); X.chunks = [];
      X.rec.ondataavailable = (e) => X.chunks.push(e.data); X.rec.start();
    };
    X.frame = () => X.track && X.track.requestFrame();
    X.stop = async () => {
      X.rec.stop(); await new Promise((res) => { X.rec.onstop = res; });
      const b = new Blob(X.chunks, { type: 'video/webm' });
      return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    };
    X.grab = (w = 320) => { const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * canvas.height / canvas.width); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.85); };
    // side camera (drop tests): fixed beside the drop point, looking at the bike
    X.side = (on) => {
      if (!X.origUpdate) X.origUpdate = r.cam.update.bind(r.cam);
      if (!on) { r.cam.update = X.origUpdate; return; }
      r.cam.update = (bike, pos) => {
        const c = r.cam.camera, f = r.track.frames[X.dropFrame];
        c.position.copy(f.pos).addScaledVector(f.right, 4.2).addScaledVector(f.up, 1.0);
        c.lookAt(f.pos.x, pos.y + 0.75, f.pos.z);
        c.fov = 50; c.updateProjectionMatrix();
      };
    };
    X.dropFrame = r.track.frames.findIndex((fr) => fr.s >= 25);
    // side camera following the bike at `dist` metres (scenario clips); 0 = the game's own camera
    X.follow = (dist) => {
      if (!X.origUpdate) X.origUpdate = r.cam.update.bind(r.cam);
      if (!dist) { r.cam.update = X.origUpdate; return; }
      r.cam.update = (bike, pos) => {
        const c = r.cam.camera, f = r.track.frames[r.prog.frame];
        c.position.copy(pos).addScaledVector(f.right, dist).addScaledVector(f.up, dist * 0.18 + 0.6);
        c.lookAt(pos.x, pos.y + 0.8, pos.z);
        c.fov = 50; c.updateProjectionMatrix();
      };
    };
  });
  return { page, errs };
}

/** Run `frames` output frames, advancing `simDt` per frame; optional per-frame hook (string fn body with r, X, i). */
async function run(page, { frames, simDt, record = false, grabs = [], hook = '' }) {
  const res = await page.evaluate(async ({ frames, simDt, record, grabs, hook }) => {
    const r = window.__rr, X = window.__x;
    const fn = hook ? new Function('r', 'X', 'i', 't', hook) : null;
    const shots = [];
    if (record) X.start();
    let t = 0;
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      if (fn) fn(r, X, i, t);
      X.advance(simDt); t += simDt;
      if (record) X.frame();
      if (grabs.includes(i)) shots.push(X.grab());
      if (record) { const due = t0 + (i + 1) * (1000 / 30); const wait = due - performance.now(); if (wait > 0) await new Promise((s) => setTimeout(s, wait)); }
    }
    const video = record ? await X.stop() : null;
    return { shots, video };
  }, { frames, simDt, record, grabs, hook });
  return res;
}

// ------------------------------------------------------------------------------------------ A) drop tests
async function dropTests() {
  const { page, errs } = await open(AFTER, 960, 540);
  const report = [];
  const graphData = {};
  for (const h of [1, 3, 10]) {
    // telemetry at 120 fps (also 30 / 60 for the frame-rate check)
    const tele = {};
    for (const fps of [30, 60, 120]) {
      tele[fps] = await page.evaluate(([h, fps]) => {
        const r = window.__rr, X = window.__x;
        r.dropTest(h); X.acc = 0;
        const g0 = r.track.frames[X.dropFrame].pos.y, rows = []; let land = -1, t = 0;
        const pelRest = (() => { return null; })();
        for (let i = 0; i < Math.round(fps * (Math.sqrt(2 * h / (9.81 * r.BIKE.gravityScale)) + 1.6)); i++) {
          X.advance(1 / fps); t += 1 / fps;
          if (land < 0 && r.bike.mode === 'ground') land = t;
          const sp = r.rider.springs;
          rows.push([t, r.rider.bones.pelvis.matrixWorld.elements[13] - g0, r.rider.absorb.shown * 100, r.bike.wheels[0].compression * 100, r.bike.wheels[1].compression * 100,
            sp.softCm, sp.list.filter((s) => s.group === 'chest').reduce((m, s) => Math.max(m, s.offset * 100), 0), sp.list.filter((s) => s.group === 'glute').reduce((m, s) => Math.max(m, s.offset * 100), 0), sp.hairCm, r.crash.crashed ? 1 : 0, r.rider.absorb.y * 100, r.rider.absorb.seatComp * 100, r.rider.absorb.seatHit]);
        }
        return { rows: rows.map((x) => [x[0] - land, ...x.slice(1)]), impact: r.bike.lastLandingImpact };
      }, [h, fps]);
    }
    graphData[h] = tele;
    const R = tele[120].rows.filter((x) => x[0] >= 0);
    const pk = (k) => Math.max(...R.map((x) => x[k]));
    const settle = (k, thr) => { const last = R.filter((x) => Math.abs(x[k] - R[R.length - 1][k]) > thr).pop(); return last ? last[0] : 0; };
    let overs = 0; const ch = R.map((x) => x[6]); for (let i = 1; i < ch.length - 1; i++) if (ch[i] > ch[i - 1] && ch[i] >= ch[i + 1] && ch[i] > 0.05) overs++;
    report.push({
      drop: h + ' m', impact: tele[120].impact.toFixed(1) + ' m/s', crashed: R.some((x) => x[9]),
      pelvisDropCm: pk(2).toFixed(1), suspPeakCm: `${pk(3).toFixed(0)}/${pk(4).toFixed(0)}`, suspSettleS: settle(3, 0.5).toFixed(2),
      chestPeakCm: pk(6).toFixed(2), glutePeakCm: pk(7).toFixed(2), chestPeaks: overs, softSettleS: settle(5, 0.1).toFixed(2),
      seatHitMs: pk(12).toFixed(2), seatCompCm: pk(11).toFixed(1),
      hairPeakCm: pk(8).toFixed(1), hairSettleS: settle(8, 1.0).toFixed(2),
      softPeak30_60_120: [30, 60, 120].map((f) => Math.max(...tele[f].rows.filter((x) => x[0] >= 0).map((x) => x[5])).toFixed(2)).join('/'),
    });

    // clips: normal speed (whole drop + 1.2 s) and 4x slow motion around the touchdown, side view
    const fall = Math.sqrt(2 * h / (9.81 * 1.6));
    await page.evaluate((h) => { const r = window.__rr, X = window.__x; X.side(true); r.dropTest(h); X.acc = 0; }, h);
    const normalFrames = Math.round((fall + 1.4) * 30);
    const n = await run(page, { frames: normalFrames, simDt: 1 / 30, record: true });
    save64(`drop_${h}m_normal.webm`, n.video);
    // slow motion: start 0.25 s before touchdown, 1.0 s of sim at 1/120 per frame (4x)
    await page.evaluate((h) => { const r = window.__rr, X = window.__x; r.dropTest(h); X.acc = 0; }, h);
    const pre = Math.max(0, fall - 0.25);
    await run(page, { frames: Math.round(pre * 120), simDt: 1 / 120 });
    const stripAt = [0, 30, 36, 42, 48, 60, 78, 102]; // frames at 1/120: -0.25, 0, +0.05, +0.1, +0.15, +0.25, +0.4, +0.6 s
    const s = await run(page, { frames: 150, simDt: 1 / 120, record: true, grabs: stripAt });
    save64(`drop_${h}m_slowmo4x.webm`, s.video);
    graphData[h].strip = s.shots;
    await page.evaluate(() => window.__x.side(false));
  }
  writeFileSync(`${OUT}/drop_data.json`, JSON.stringify(Object.fromEntries(Object.entries(graphData).map(([k, v]) => [k, { 30: v[30], 60: v[60], 120: v[120] }]))));
  console.table(report);
  writeFileSync(`${OUT}/drop_report.json`, JSON.stringify(report, null, 1));
  if (errs.length) console.log('page errors', errs);
  await page.close();
  return graphData;
}

// ------------------------------------------------------------------------------------------ graphs (static SVG → PNG)
const C1 = '#257de0', C2 = '#f47230', C3 = '#00b894', INK = '#191919', INK2 = '#666666', GRID = '#e6e6e6';
function panel(x0, y0, w, h, title, unit, series, tMin, tMax) {
  let yMin = 0, yMax = 0;
  for (const s of series) for (const [, y] of s.pts) { yMin = Math.min(yMin, y); yMax = Math.max(yMax, y); }
  if (yMax - yMin < 1e-6) yMax = yMin + 1;
  const pad = (yMax - yMin) * 0.08; yMax += pad;
  const X = (t) => x0 + ((t - tMin) / (tMax - tMin)) * w, Y = (v) => y0 + h - ((v - yMin) / (yMax - yMin)) * h;
  let g = `<text x="${x0}" y="${y0 - 10}" font-size="14" font-weight="600" fill="${INK}">${title}</text>`;
  g += `<text x="${x0 + w}" y="${y0 - 10}" font-size="12" fill="${INK2}" text-anchor="end">${unit}</text>`;
  const step = niceStep(yMax - yMin);
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) {
    g += `<line x1="${x0}" x2="${x0 + w}" y1="${Y(v)}" y2="${Y(v)}" stroke="${GRID}" stroke-width="1"/>`;
    g += `<text x="${x0 - 6}" y="${Y(v) + 4}" font-size="11" fill="${INK2}" text-anchor="end">${+v.toFixed(2)}</text>`;
  }
  for (let t = Math.ceil(tMin * 4) / 4; t <= tMax + 1e-6; t += 0.25) {
    g += `<line x1="${X(t)}" x2="${X(t)}" y1="${y0 + h}" y2="${y0 + h + 4}" stroke="${INK2}"/>`;
    if (Math.abs(t * 2 - Math.round(t * 2)) < 1e-6) g += `<text x="${X(t)}" y="${y0 + h + 17}" font-size="11" fill="${INK2}" text-anchor="middle">${t.toFixed(1)}</text>`;
  }
  g += `<line x1="${X(0)}" x2="${X(0)}" y1="${y0}" y2="${y0 + h}" stroke="${INK2}" stroke-dasharray="3 3"/>`;
  g += `<text x="${X(0) + 4}" y="${y0 + 12}" font-size="11" fill="${INK2}">touchdown</text>`;
  for (const s of series) {
    const d = s.pts.filter(([t]) => t >= tMin && t <= tMax).map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
  }
  // legend (≥ 2 series)
  if (series.length > 1) series.forEach((s, i) => {
    const lx = x0 + w - 150 * (series.length - i), ly = y0 + h + 34;
    g += `<rect x="${lx}" y="${ly - 9}" width="14" height="4" rx="2" fill="${s.color}"/><text x="${lx + 20}" y="${ly - 3}" font-size="12" fill="${INK}">${s.name}</text>`;
  });
  return g;
}
function niceStep(range) { const r = range / 4, p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }

async function graphs(data) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  for (const h of [1, 3, 10]) {
    const rows = data[h][120].rows, tMin = -0.3, tMax = 1.5;
    const col = (k) => rows.map((x) => [x[0], x[k]]);
    const W = 500, Hh = 170, L = 70, T = 70, GX = 600, GY = 270;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="860" font-family="system-ui,Segoe UI,sans-serif"><rect width="1200" height="860" fill="#fff"/>`;
    svg += `<text x="${L}" y="34" font-size="20" font-weight="700" fill="${INK}">Drop test ${h} m — impact ${data[h].impact?.toFixed?.(1) ?? ''}${(data[h][120].impact).toFixed(1)} m/s (120 fps render, 60 Hz physics)</text>`;
    const rest = rows[rows.length - 1][1];
    svg += panel(L, T, W, Hh, 'Pelvis height vs its resting height (from 0.1 s before touchdown)', 'cm', [{ name: 'pelvis', color: C1, pts: rows.filter((x) => x[0] >= -0.1).map((x) => [x[0], Math.min(40, (x[1] - rest) * 100)]) }], tMin, tMax);
    svg += panel(L + GX, T, W, Hh, 'Pelvis above seat contact (< 0 = foam compressed) and legs drop', 'cm', [{ name: 'above seat', color: C1, pts: col(10) }, { name: 'legs drop', color: C2, pts: col(2) }], tMin, tMax);
    svg += panel(L, T + GY, W, Hh, 'Suspension compression', 'cm', [{ name: 'front fork', color: C1, pts: col(3) }, { name: 'rear shock', color: C2, pts: col(4) }], tMin, tMax);
    svg += panel(L + GX, T + GY, W, Hh, 'Soft-tissue offset (max of L/R)', 'cm', [{ name: 'chest', color: C1, pts: col(6) }, { name: 'glutes', color: C2, pts: col(7) }], tMin, tMax);
    svg += panel(L, T + 2 * GY, W, Hh, 'Ponytail tip offset', 'cm', [{ name: 'hair', color: C1, pts: col(8) }], tMin, tMax);
    const f = (fps) => data[h][fps].rows.map((x) => [x[0], x[6]]);
    svg += panel(L + GX, T + 2 * GY, W, Hh, 'Chest offset at 30 / 60 / 120 fps (frame-rate check)', 'cm', [{ name: '30 fps', color: C1, pts: f(30) }, { name: '60 fps', color: C2, pts: f(60) }, { name: '120 fps', color: C3, pts: f(120) }], tMin, tMax);
    svg += `<text x="${L}" y="850" font-size="12" fill="${INK2}">time since touchdown (s)</text></svg>`;
    await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    await page.screenshot({ path: `${OUT}/drop_${h}m_graphs.png`, clip: { x: 0, y: 0, width: 1200, height: 860 } });
    // strip
    const labels = ['-0.25 s', 'touchdown', '+0.05', '+0.10', '+0.15', '+0.25', '+0.40', '+0.60'];
    const html = `<div style="display:inline-flex;gap:4px;background:#111;padding:6px;font:13px system-ui;color:#eee">${data[h].strip.map((s, i) => `<div><img src="${s}" width="240"><div>${labels[i]}</div></div>`).join('')}</div>`;
    await page.setViewportSize({ width: 2200, height: 900 });
    await page.setContent(`<html><body style="margin:0;background:#111">${html}</body></html>`);
    await page.waitForTimeout(200);
    const box = await page.locator('div').first().boundingBox();
    await page.setViewportSize({ width: Math.max(1200, Math.ceil(box.width)), height: 900 });
    await page.screenshot({ path: `${OUT}/drop_${h}m_strip_slowmo.png`, clip: { x: 0, y: 0, width: Math.ceil(box.width), height: Math.ceil(box.height) } });
    await page.setViewportSize({ width: 1200, height: 900 });
  }
  await page.close();
}

// ------------------------------------------------------------------------------------------ B) before / after scenarios
// setup: run once (r = __rr). hook: per output frame (30 Hz) before advancing. Both builds share the debug API used here.
const tp = (seg, s, h, speed, back = false, roll = 0) => `
  const tr = r.track, si = tr.frames.findIndex((f) => tr.frames[0] && f.seg === tr.segments?.findIndex?.((x) => x.name === '${seg}'));
  let i0 = -1; { let segIdx = -1; const names = ${JSON.stringify(['start', 'curve_flat', 'straight_2', 'curve_banked', 'kicker', 'approach', 'mega_climb', 'mega_deck', 'mega_drop', 'mega_lip', 'mega_gap', 'mega_landing', 'runout', 'halfpipe', 'finish'])}; segIdx = names.indexOf('${seg}');
    const fr = tr.frames.filter((f) => f.seg === segIdx); const sMin = fr[0].s; i0 = tr.frames.indexOf(fr.find((f) => f.s >= sMin + ${s}) ?? fr[fr.length - 1]); }
  const f = tr.frames[i0], P = f.pos.clone().addScaledVector(f.up, ${h}), F = f.fwd.clone().multiplyScalar(${back ? -1 : 1}), U = f.up.clone().applyAxisAngle(F, ${roll});
  if (r.crash?.crashed) r.prog.respawn('manual', 0);
  r.prog.frame = i0; r.bike.teleport(P, F, U, ${speed}); r.cam.snap(); if (r.crash?.clearGhost) r.crash.clearGhost();`;

const FLIP_HOOK = `const b = r.bike; const V = b.currPos.constructor;
  if (b.mode === 'air' && b.airTime > 0.15 && X.flip === 0) { X.flip = 1; r.setAutopilot(false); r.setControls({ throttle: 0, brake: 1, steer: 0 }); }
  if (X.flip === 1) { const w = b.body.angvel(), R = new V(1, 0, 0).applyQuaternion(b.currQuat); X.rot += (w.x * R.x + w.y * R.y + w.z * R.z) / 30;
    if (Math.abs(X.rot) > 2.6) { X.flip = 2; r.setControls({ throttle: 0, brake: 0, steer: 0 }); } }
  if (X.flip === 2 && b.mode !== 'air') { X.flip = 3; r.setControls(null); r.setAutopilot(true, 99); }`;
const ROLL_HOOK = `if (i === 15) { const b = r.bike, q = b.currQuat.clone(), Q = q.constructor, V = b.currPos.constructor;
  q.multiply(new Q().setFromAxisAngle(new V(0, 0, 1), 1.05)); b.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true); }`;
const SCENARIOS = [
  { name: 'hill_launch_kicker', dur: 4.5, cam: 9, setup: `r.respawnAt('kicker'); r.setAutopilot(true, 99);` + tp('kicker', 2, 0, 26), hook: '' },
  { name: 'hill_launch_crest', dur: 3.5, cam: 9, setup: tp('mega_climb', 62, 0, 28) + `r.setAutopilot(true, 99);`, hook: '' },
  { name: 'mega_flip', dur: 8.0, cam: 16, setup: `r.respawnAt('mega_deck'); r.setAutopilot(true, 99); X.rot = 0; X.flip = 0;`, hook: FLIP_HOOK },
  { name: 'hard_landing', dur: 3.0, cam: 8, setup: tp('runout', 4, 4.5, 14) + `r.setControls({ throttle: 0, brake: 0, steer: 0 });`, hook: '' },
  { name: 'cornering', dur: 5.0, cam: 0, setup: tp('start', 22, 0, 22) + `r.setAutopilot(true, 22);`, hook: '' },
  { name: 'steep_climb', dur: 5.0, cam: 9, setup: tp('mega_drop', 58, 0, 14, true) + `r.setControls({ throttle: 1, brake: 0, steer: 0 });`, hook: '' },
  { name: 'side_crash', dur: 4.0, cam: 0, setup: tp('start', 18, 0, 16) + `r.setControls({ throttle: 0, brake: 0, steer: 0 });`, hook: ROLL_HOOK },
];

async function scenarios() {
  const out = {};
  for (const [tag, url] of [['before', BEFORE], ['after', AFTER]]) {
    const { page, errs } = await open(url, 960, 540);
    for (const sc of SCENARIOS) {
      await page.evaluate(({ setup, cam }) => { const r = window.__rr, X = window.__x; r.setControls(null); r.setAutopilot(false); r.prog.respawn('manual', 0); X.advance(1 / 60); X.acc = 0; r.log.length = 0; new Function('r', 'X', setup)(r, X); X.follow(cam); }, { setup: sc.setup, cam: sc.cam });
      const frames = Math.round(sc.dur * 30);
      const grabs = [0, 1, 2, 3, 4, 5].map((k) => Math.min(frames - 1, Math.round((k / 5) * (frames - 1))));
      const tele = `const b = r.bike; X.tel = X.tel || { maxY: -1e9, minY: 1e9, air: 0, maxV: 0, minV: 1e9, maxLean: 0, crashed: '', y0: b.currPos.y };
        const T = X.tel; T.maxY = Math.max(T.maxY, b.currPos.y); T.air = Math.max(T.air, b.airTime); T.maxV = Math.max(T.maxV, Math.abs(b.speed)); T.minV = Math.min(T.minV, Math.abs(b.speed)); T.maxLean = Math.max(T.maxLean, Math.abs(r.visual.lean)); if (r.crash?.crashed && !T.crashed) T.crashed = r.crash.reason + '@' + t.toFixed(1) + 's';`;
      await page.evaluate(() => { window.__x.tel = null; });
      const res = await run(page, { frames, simDt: 1 / 30, record: true, grabs, hook: '{' + sc.hook + '}\n{' + tele + '}' });
      save64(`${sc.name}_${tag}.webm`, res.video);
      const t = await page.evaluate(() => ({ ...window.__x.tel, log: window.__rr.log.slice() }));
      (out[sc.name] ??= {})[tag] = { shots: res.shots, tel: t };
      await page.evaluate(() => { window.__rr.setControls(null); window.__rr.setAutopilot(false); });
    }
    if (errs.length) console.log(tag, 'page errors', errs);
    await page.close();
  }
  // strips: before (top) / after (bottom)
  const page = await browser.newPage({ viewport: { width: 2000, height: 600 } });
  const table = [];
  for (const sc of SCENARIOS) {
    const o = out[sc.name];
    const row = (tag) => `<div style="display:flex;gap:4px;align-items:center"><div style="width:70px;color:#fff;font-weight:700">${tag}</div>${o[tag].shots.map((s) => `<img src="${s}" width="300">`).join('')}</div>`;
    const html = `<div id="w" style="background:#111;padding:8px;font:14px system-ui;color:#ddd;display:inline-flex;flex-direction:column;gap:4px"><div style="font-size:16px;color:#fff">${sc.name.replace(/_/g, ' ')} — ${sc.dur}s, 6 frames evenly spaced</div>${row('before')}${row('after')}</div>`;
    await page.setViewportSize({ width: 2200, height: 900 });
    await page.setContent(`<html><body style="margin:0;background:#111">${html}</body></html>`);
    await page.waitForTimeout(200);
    const box = await page.locator('#w').boundingBox();
    await page.screenshot({ path: `${OUT}/${sc.name}_before_after.png`, clip: { x: 0, y: 0, width: Math.ceil(box.width), height: Math.ceil(box.height) } });
    for (const tag of ['before', 'after']) {
      const T = o[tag].tel;
      table.push({ scenario: sc.name, build: tag, rise: (T.maxY - T.y0).toFixed(1) + ' m', maxAir: T.air.toFixed(2) + ' s', vMax: (T.maxV * 3.6).toFixed(0), vMin: (T.minV * 3.6).toFixed(0), maxLeanDeg: (T.maxLean * 57.3).toFixed(0), crash: T.crashed || '-', lands: T.log.filter((l) => /land/.test(l)).map((l) => l.replace(/^.*land /, '')).join(' | ') });
    }
  }
  await page.close();
  console.table(table);
  writeFileSync(`${OUT}/scenarios.json`, JSON.stringify(table, null, 1));
}

if (ONLY.includes('A')) await graphs(await dropTests());
if (ONLY.includes('B')) await scenarios();
await browser.close();
