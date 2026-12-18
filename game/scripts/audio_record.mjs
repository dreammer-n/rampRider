// M6 audio recording: plays real game situations in real time in headless Edge and captures the game's master output
// (after the limiter) to WAV, plus a page video and a timeline of what happened (gear shifts, rings, checkpoints,
// landings, obstacle sounds, UI sounds). Segments:
//   1 ride      – level 3 from the countdown: idle → full throttle through the gears → jumps (free rev) → landings,
//                 rings and the first checkpoint
//   2 obstacles – knocking each obstacle type, one material sound each (bike placed in front of each one, real physics)
//   3 ui        – every UI sound in turn
// usage: node scripts/audio_record.mjs [baseUrl] [outDir] [segments e.g. ride,obstacles,ui]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4176/';
const OUT = resolve(process.argv[3] ?? '../docs/reports/m6/recordings');
const ONLY = (process.argv[4] ?? 'ride,obstacles,ui').split(',');
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.RR_BROWSER || 'chrome', headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
});
const W = 540, H = 960;

async function open(level) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(`${BASE}?debug&audiorec&level=${level}`);
  await page.waitForFunction(() => window.__rr?.obstacles, null, { timeout: 90000 });
  await page.evaluate(() => { localStorage.removeItem('rr_save'); document.getElementById('debug').hidden = true; });
  await page.mouse.click(W / 2, 40); // first user gesture: starts the AudioContext
  await page.waitForFunction(() => window.__rr.audio.sys.ctx?.state === 'running' && window.__rr.audio.engine?.node, null, { timeout: 10000 });
  // recorder on the master tap + timeline
  const tRec = await page.evaluate(() => {
    const r = window.__rr, a = r.audio, ctx = a.sys.ctx;
    const sp = ctx.createScriptProcessor(4096, 2, 2), z = ctx.createGain();
    z.gain.value = 0; a.sys.tap.connect(sp); sp.connect(z).connect(ctx.destination);
    const R = window.__rec = { L: [], R: [], t0: ctx.currentTime, marks: [] };
    sp.onaudioprocess = (e) => { R.L.push(new Float32Array(e.inputBuffer.getChannelData(0))); R.R.push(new Float32Array(e.inputBuffer.getChannelData(1))); };
    const t = () => +(ctx.currentTime - R.t0).toFixed(2);
    window.__mark = (s) => window.__quiet || R.marks.push(`${t().toFixed(2).padStart(6)}  ${s}`);
    for (const n of ['ring', 'checkpoint', 'land', 'crash', 'go', 'countdown', 'finish', 'boost', 'respawn', 'celebrate', 'nearMiss']) {
      r.events.on(n, (e) => window.__mark(`${n}${n === 'land' ? ` impact ${e.impact?.toFixed(1)}` : n === 'crash' ? ` (${e.reason})` : n === 'checkpoint' ? ` #${e.index}` : ''}`));
    }
    const O = r.obstacles, prev = O.onSound;
    O.onSound = (e) => { window.__mark(`obstacle ${e.kind} ${e.type} ${e.speed.toFixed(1)} m/s`); prev?.(e); };
    let gear = -1;
    const poll = () => { const m = a.engine.model; if (m.gear !== gear && r.flow.screen === 'none') { if (gear > 0) window.__mark(`gear ${gear} → ${m.gear} (${Math.round(m.rpm)} rpm, ${(r.bike.speed * 3.6).toFixed(0)} km/h)`); gear = m.gear; } requestAnimationFrame(poll); };
    poll();
    return Date.now();
  });
  // page frames through the DevTools screencast: each frame carries its wall-clock time, so it can be placed at the exact
  // audio time (Playwright's own video drops frames under WebGL load and drifts)
  const cdp = await ctx.newCDPSession(page), frames = [];
  cdp.on('Page.screencastFrame', (e) => {
    frames.push({ t: e.metadata.timestamp - tRec / 1000, data: e.data });
    cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  return { ctx, page, errs, cdp, frames, offset: 0 };
}

async function finish(name, s) {
  const { wav, marks, secs } = await s.page.evaluate(() => {
    const R = window.__rec, n = R.L.reduce((a, b) => a + b.length, 0);
    const buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
    const str = (o, x) => { for (let i = 0; i < x.length; i++) v.setUint8(o + i, x.charCodeAt(i)); };
    const sr = window.__rr.audio.sys.ctx.sampleRate;
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true);
    v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
    let o = 44;
    for (let c = 0; c < R.L.length; c++) {
      const l = R.L[c], r = R.R[c];
      for (let i = 0; i < l.length; i++) {
        v.setInt16(o, Math.max(-1, Math.min(1, l[i])) * 32767, true); v.setInt16(o + 2, Math.max(-1, Math.min(1, r[i])) * 32767, true); o += 4;
      }
    }
    const u = new Uint8Array(buf); let bin = '';
    for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return { wav: btoa(bin), marks: R.marks, secs: n / sr };
  });
  writeFileSync(`${OUT}/${name}.wav`, Buffer.from(wav, 'base64'));
  writeFileSync(`${OUT}/${name}_timeline.txt`, `${name}.wav / .mp4  (${secs.toFixed(1)} s)\n\n  time  event\n${marks.join('\n')}\n`);
  await s.cdp.send('Page.stopScreencast').catch(() => {});
  await s.ctx.close();
  const dir = `${OUT}/${name}_frames`;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const list = [];
  s.frames.filter((f) => f.t >= -0.5 && f.t <= secs + 0.5).forEach((f, i) => {
    const fn = `f${String(i).padStart(4, '0')}.jpg`;
    writeFileSync(`${dir}/${fn}`, Buffer.from(f.data, 'base64')); list.push([fn, +f.t.toFixed(3)]);
  });
  writeFileSync(`${dir}/frames.json`, JSON.stringify({ secs, frames: list }));
  console.log(`${name}: ${secs.toFixed(1)} s, ${marks.length} events, ${list.length} frames${s.errs.length ? ', ERRORS: ' + s.errs.join(' | ') : ''}`);
  return { name, secs, frames: list.length, errs: s.errs };
}

const mark = (page, s) => page.evaluate((s) => window.__mark(s), s);
const results = [];

// ---------------------------------------------------------------- 1: ride
if (ONLY.includes('ride')) {
  const s = await open(3);
  const p = s.page;
  await mark(p, '--- level 3: countdown (idle), then full throttle (test driver)');
  await p.evaluate(() => { const r = window.__rr; r.setAutopilot(false); r.setControls({ throttle: 0, brake: 0, steer: 0 }); r.restart(); });
  await p.waitForFunction(() => window.__rr.race.state === 'running', null, { timeout: 15000 });
  await p.evaluate(() => { const r = window.__rr; r.setControls(null); r.setAutopilot(true, 99); });
  // ride until the first mid-track checkpoint has passed (+3 s), at most 45 s
  await p.waitForFunction(() => window.__rr.prog.checkpoint >= 1, null, { timeout: 45000, polling: 250 }).catch(() => {});
  await p.waitForTimeout(3000);
  await mark(p, '--- end');
  results.push(await finish('m6_ride_engine_rings_checkpoint', s));
}

// ---------------------------------------------------------------- 2: obstacles
/**
 * Park, run the level clock `waitSim` s (deterministic), teleport `back` frames before the `nth` `kind` obstacle,
 * `x` m right of the centreline, at `speed`; then ride `secs` in real time. `stop`: brake hard on the first contact so
 * only that obstacle is heard (no second obstacle behind it).
 */
async function knock(p, label, { kind, nth = 0, back = 40, x, speed = 14, secs = 3.2, waitSim = 0, stop = false }) {
  await p.evaluate(() => { const a = window.__rr.audio; a.sys.master.gain.setTargetAtTime(0, a.sys.ctx.currentTime, 0.02); });
  const ok = await p.evaluate(({ kind, nth, back, x, speed, waitSim, stop }) => {
    const r = window.__rr, T = r.track, O = r.obstacles, Hk = r.loop.hooks;
    const o = O.specs.filter((q) => q.kind === kind)[nth];
    if (!o) return false;
    r.loop.stop();
    r.restart(); r.skipCountdown(); r.setStunt(false);
    r.setControls({ throttle: 0, brake: 1, steer: 0 });
    for (let i = 0; i < Math.round(waitSim * 60); i++) Hk.step(1 / 60);
    const fi = Math.max(0, o.frame - back), f = T.frames[fi];
    const pos = f.pos.clone().addScaledVector(f.right, x ?? o.x);
    r.bike.teleport(pos, f.fwd, f.up, speed); r.prog.frame = fi; r.cam.snap();
    r.setAutopilot(false); r.setControls({ throttle: 0.3, brake: 0, steer: 0 });
    window.__stopOn = stop ? kind : null;
    r.loop.start();
    return true;
  }, { kind, nth, back, x, speed, waitSim, stop });
  await p.waitForTimeout(700); // restart cues happen under the mute
  await p.evaluate(() => { const a = window.__rr.audio; a.sys.master.gain.setTargetAtTime(1, a.sys.ctx.currentTime, 0.02); });
  await mark(p, `--- ${label}${ok ? '' : ' (not in this level)'}`);
  if (!ok) return { label, ok };
  const t0 = Date.now();
  let crashed = null;
  while (Date.now() - t0 < secs * 1000) {
    await p.waitForTimeout(100);
    crashed = await p.evaluate(() => window.__rr.crash.crashed ? window.__rr.crash.reason : null);
  }
  return { label, ok, crashed };
}

/** Deterministic phase sweep (muted, loop stopped, fixed steps): a level-clock wait at which the bike meets `kind`. */
async function findHit(p, kind, back, speed) {
  await p.evaluate(() => { const a = window.__rr.audio; a.sys.master.gain.setTargetAtTime(0, a.sys.ctx.currentTime, 0.01); window.__quiet = true; });
  await p.waitForTimeout(100);
  let found = null;
  for (let k = 0; k < 14 && found === null; k++) {
    const w = k * 0.3;
    const hit = await p.evaluate(({ w, kind, back, speed }) => {
      const r = window.__rr, T = r.track, O = r.obstacles, Hk = r.loop.hooks;
      r.loop.stop(); r.restart(); r.skipCountdown(); r.setStunt(false);
      r.setControls({ throttle: 0, brake: 1, steer: 0 });
      for (let i = 0; i < Math.round(w * 60); i++) Hk.step(1 / 60);
      const o = O.specs.filter((q) => q.kind === kind)[0], fi = Math.max(0, o.frame - back), f = T.frames[fi];
      r.bike.teleport(f.pos.clone(), f.fwd, f.up, speed); r.prog.frame = fi;
      r.setAutopilot(false); r.setControls({ throttle: 0.3, brake: 0, steer: 0 });
      for (let i = 0; i < 300; i++) { Hk.step(1 / 60); if (r.crash.crashed) return r.crash.reason === 'obstacle'; }
      return false;
    }, { w, kind, back, speed });
    if (hit) found = w;
  }
  await p.evaluate(() => { window.__quiet = false; });
  return found;
}

/** Muted deterministic search: the lateral offset at which a straight run at `speed` knocks the `nth` `kind` prop. */
async function findLane(p, kind, nth, back, speed, xs) {
  await p.evaluate(() => { const a = window.__rr.audio; a.sys.master.gain.setTargetAtTime(0, a.sys.ctx.currentTime, 0.01); window.__quiet = true; });
  await p.waitForTimeout(100);
  let found = null;
  for (const x of xs) {
    const hit = await p.evaluate(({ kind, nth, back, speed, x }) => {
      const r = window.__rr, T = r.track, O = r.obstacles, Hk = r.loop.hooks;
      r.loop.stop(); r.restart(); r.skipCountdown(); r.setStunt(false);
      const o = O.specs.filter((q) => q.kind === kind)[nth], fi = Math.max(0, o.frame - back), f = T.frames[fi];
      r.bike.teleport(f.pos.clone().addScaledVector(f.right, x), f.fwd, f.up, speed); r.prog.frame = fi;
      r.setAutopilot(false); r.setControls({ throttle: 0.3, brake: 0, steer: 0 });
      let got = 0; const prev = O.onSound;
      O.onSound = (e) => { if (e.kind === kind) got = Math.max(got, e.speed); };
      for (let i = 0; i < 360 && !r.crash.crashed; i++) Hk.step(1 / 60);
      O.onSound = prev;
      return r.crash.crashed ? 0 : got;
    }, { kind, nth, back, speed, x });
    if (hit > (found?.v ?? 0)) found = { x, v: hit };
  }
  await p.evaluate(() => { window.__quiet = false; });
  return found && found.v > 4 ? found.x : null;
}

if (ONLY.includes('obstacles')) {
  const s = await open(3);
  const p = s.page;
  const out = [];
  // brake on the first contact with the obstacle being shown
  await p.evaluate(() => {
    const r = window.__rr, O = r.obstacles, prev = O.onSound;
    O.onSound = (e) => { prev?.(e); if (window.__stopOn && e.kind === window.__stopOn) { window.__stopOn = null; r.setControls({ throttle: 0, brake: 1, steer: 0 }); } };
  });
  out.push(await knock(p, 'cone (provided cone.mp3)', { kind: 'cone', nth: 3, x: -0.6, speed: 9, stop: true }));
  out.push(await knock(p, 'barrel (provided barrel.mp3)', { kind: 'barrel', speed: 12, secs: 3.5, stop: true }));
  out.push(await knock(p, 'concrete barrier (heavy low thud, crash)', { kind: 'barrier', speed: 17, secs: 3.5 }));
  const w = await findHit(p, 'hammer', 40, 18);
  out.push(w === null ? { label: 'hammer hit', ok: false } : await knock(p, `hammer hits the bike (provided metal_impact.mp3) – phase ${w} s`, { kind: 'hammer', speed: 18, x: 0, waitSim: w, secs: 3.5 }));
  results.push({ ...(await finish('m6_obstacles_a', s)), cases: out });
  for (const c of out) console.log(`   ${c.ok ? 'ok ' : 'n/a'} ${c.label}${c.crashed ? `  crash: ${c.crashed}` : ''}`);

  const s2 = await open(2);
  const p2 = s2.page;
  const out2 = [];
  await p2.evaluate(() => {
    const r = window.__rr, O = r.obstacles, prev = O.onSound;
    O.onSound = (e) => { prev?.(e); if (window.__stopOn && e.kind === window.__stopOn) { window.__stopOn = null; r.setControls({ throttle: 0, brake: 1, steer: 0 }); } };
  });
  out2.push(await knock(p2, 'crate stack (wooden knock)', { kind: 'crate', speed: 12, secs: 3.5, stop: true }));
  const w2 = await findHit(p2, 'roller', 40, 16);
  out2.push(w2 === null ? { label: 'roller hit', ok: false } : await knock(p2, `rolling cylinder hits the bike (deep boom) – phase ${w2} s`, { kind: 'roller', speed: 16, x: 0, waitSim: w2, secs: 3.5 }));
  const w3 = await findHit(p2, 'spinner', 40, 16);
  out2.push(w3 === null ? { label: 'spinner hit', ok: false } : await knock(p2, `spinner hits the bike (provided metal_clank.mp3) – phase ${w3} s`, { kind: 'spinner', speed: 16, x: 0, waitSim: w3, secs: 3.5 }));
  results.push({ ...(await finish('m6_obstacles_b', s2)), cases: out2 });
  for (const c of out2) console.log(`   ${c.ok ? 'ok ' : 'n/a'} ${c.label}${c.crashed ? `  crash: ${c.crashed}` : ''}`);
}

// ---------------------------------------------------------------- 3: ui
if (ONLY.includes('ui')) {
  const s = await open(1);
  const p = s.page;
  await p.evaluate(() => { { const a = window.__rr.audio; a.sys.music.gain.setTargetAtTime(0, a.sys.ctx.currentTime, 0.02); } window.__rr.screen('garage'); });
  await p.waitForTimeout(1200);
  const seq = [['click', 'primary button click'], ['click', 'click again (random variation)'], ['back', 'back'], ['tab', 'tab / toggle'], ['tab', 'tab'],
    ['tick', 'slider ticks'], ['tick', ''], ['tick', ''], ['tick', ''], ['tick', ''], ['purchase', 'purchase'], ['unlock', 'unlock'], ['error', 'error (not enough coins)'],
    ['medal1', 'medal reveal: bronze (1 hit)'], ['medal2', 'medal reveal: silver (2 hits)'], ['medal3', 'medal reveal: gold (3 hits)'],
    ['ring:0', 'race cue demo: 4 rings in one jump (pitch climbs)'], ['ring:1', ''], ['ring:2', ''], ['ring:3', ''], ['checkpoint', 'race cue demo: checkpoint (same every time)'], ['checkpoint', '']];
  for (const [n, label] of seq) {
    if (n.startsWith('medal') && label.includes('bronze')) { await p.evaluate(() => window.__rr.screen('results', { medal: 'gold' })); await p.waitForTimeout(800); }
    if (label) await mark(p, `${n.includes(':') || n === 'checkpoint' ? '' : 'ui '}${n}${label !== n ? ` – ${label}` : ''}`);
    await p.evaluate((n) => window.__rr.audio.test(n.startsWith('ring') || n === 'checkpoint' ? n : 'ui:' + n, window.__rr.cam.camera), n);
    await p.waitForTimeout(n === 'tick' ? 110 : n.startsWith('ring') ? 420 : n.startsWith('medal') || n === 'unlock' || n === 'purchase' || n === 'checkpoint' ? 1500 : 800);
  }
  await p.waitForTimeout(600);
  results.push(await finish('m6_ui_sounds', s));
}

await browser.close();
writeFileSync(`${OUT}/recordings.json`, JSON.stringify(results, null, 1));
