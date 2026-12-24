// Audio smoke test (M6): no AudioContext before the first interaction; one click starts it; the engine worklet loads;
// every test sound plays without errors; levels (RMS / peak on the master output) per group; platform mute / pause.
// usage: node scripts/audio_smoke.mjs [baseUrl]
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:4176/';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
const errs = [], logs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); else logs.push(m.text()); });
const ok = [], bad = [];
const check = (c, what, info = '') => { (c ? ok : bad).push(what); console.log(`${c ? 'PASS' : 'FAIL'}  ${what}${info ? '  ' + info : ''}`); };

await page.goto(BASE + '?debug&audiorec');
await page.waitForFunction(() => window.__rr?.audio, null, { timeout: 90000 });
await page.waitForTimeout(800);
check(await page.evaluate(() => window.__rr.audio.sys.ctx === null), 'no AudioContext before the first interaction');
// every game event before the first interaction (e.g. a ride started by a script or demo): silent, no errors
const pre = await page.evaluate(() => {
  const r = window.__rr, a = r.audio, E = r.events, sc = a.scene;
  try {
    a.scene = 'ride';
    for (const [n, e] of [['land', { impact: 9 }], ['crash', { reason: 'impact', speed: 14 }], ['ring', {}], ['checkpoint', { index: 1 }], ['finish', { time: 1, medal: null }],
      ['countdown', {}], ['go', {}], ['boost', {}], ['combo', { banked: true, points: 500 }], ['nearMiss', {}], ['respawn', { reason: 'crash' }]]) E.emit(n, e);
    a.ui('click'); a.results('gold', true);
    return 'ok';
  } catch (err) { return String(err); } finally { a.scene = sc; }
});
check(pre === 'ok' && await page.evaluate(() => window.__rr.audio.sys.ctx === null), 'game events before the first interaction: no sound, no error', pre);
await page.mouse.click(270, 300);
await page.waitForFunction(() => window.__rr.audio.sys.ctx?.state === 'running', null, { timeout: 5000 }).catch(() => {});
check(await page.evaluate(() => window.__rr.audio.sys.ctx?.state === 'running'), 'first click starts the AudioContext');
await page.waitForFunction(() => window.__rr.audio.engine?.node || window.__rr.audio.engine?.failed, null, { timeout: 8000 }).catch(() => {});
check(await page.evaluate(() => !!window.__rr.audio.engine?.node), 'engine AudioWorklet loaded');

// level meter on the master output (after the limiter)
await page.evaluate(() => {
  const s = window.__rr.audio.sys, ctx = s.ctx, an = ctx.createAnalyser();
  an.fftSize = 2048; s.tap.connect(an);
  const buf = new Float32Array(an.fftSize);
  window.__meter = { ss: 0, n: 0, pk: 0 };
  setInterval(() => { an.getFloatTimeDomainData(buf); const M = window.__meter; for (const x of buf) { M.ss += x * x; M.pk = Math.max(M.pk, Math.abs(x)); } M.n += buf.length; }, 40);
});
const measure = async (secs, fn) => {
  await page.evaluate(() => { const M = window.__meter; M.ss = 0; M.n = 0; M.pk = 0; });
  if (fn) await page.evaluate(fn);
  await page.waitForTimeout(secs * 1000);
  return page.evaluate(() => { const M = window.__meter; return { rms: M.n ? 10 * Math.log10(M.ss / M.n + 1e-12) : -120, peak: 20 * Math.log10(M.pk + 1e-9) }; });
};
const fmt = (m) => `rms ${m.rms.toFixed(1)} dBFS  peak ${m.peak.toFixed(1)} dBFS`;

// silence the menu music for clean engine / sfx readings (its slider at 0: the game starts the right track by itself)
const sfxVol = await page.evaluate(() => window.__rr.store.data.settings.sfx), musicVol = await page.evaluate(() => window.__rr.store.data.settings.music);
const setMusic = (v) => page.evaluate(([m, s]) => window.__rr.audio.setVolumes(m, s), [v, sfxVol]);
await setMusic(0);
await page.waitForTimeout(2500);
const levels = {};
levels.idle = await measure(2, () => { const a = window.__rr.audio; a.debugThrottle = 0; a.debugFree = true; });
levels.rev60 = await measure(2, () => { window.__rr.audio.debugThrottle = 0.6; });
levels.limiter = await measure(2, () => { window.__rr.audio.debugThrottle = 1; });
const rpm = await page.evaluate(() => { const m = window.__rr.audio.engine.model; return { rpm: Math.round(m.rpm), limiter: m.limiter }; });
await page.evaluate(() => { window.__rr.audio.debugThrottle = null; });
for (const [k, v] of Object.entries(levels)) console.log(`      engine ${k.padEnd(8)} ${fmt(v)}`);
check(levels.idle.rms > -50 && levels.idle.rms < levels.rev60.rms, 'engine: idle audible, quieter than revving', fmt(levels.idle));
check(rpm.rpm > 11000, 'free rev at full throttle reaches the limiter', JSON.stringify(rpm));
check(levels.limiter.peak < -0.3, 'engine never clips', fmt(levels.limiter));
await page.evaluate(() => { window.__rr.audio.debugEngineOff = true; });
await page.waitForTimeout(800);

// every test sound (engine silenced so each reading is the sound alone)
const tests = [
  ...['click', 'back', 'tab', 'tick', 'purchase', 'unlock', 'error', 'medal1', 'medal2', 'medal3'].map((n) => 'ui:' + n),
  'ring:0', 'ring:1', 'ring:2', 'ring:3', 'checkpoint', 'finish', 'boost', 'land:4', 'land:12', 'crash:14',
  ...['cone', 'barrel', 'crate'].flatMap((k) => [`obst:${k}:impact:2.5`, `obst:${k}:impact:8`]),
  'obst:barrier:hit:14', 'obst:roller:hit:12', 'obst:hammer:hit:12', 'obst:spinner:hit:10', 'obst:pusher:hit:10',
  ...Array.from({ length: 16 }, (_, i) => 'voice:V' + (i + 1)),
  'code:A1', 'code:A3',
];
// provided files load first (voice lines and obstacle hits play only once decoded)
const has = await page.evaluate(async () => {
  const S = window.__rr.audio.samples, out = {};
  for (const c of ['V1','V2','V3','V4','V5','V6','V7','V8','V9','V10','V11','V12','V13','V14','V15','V16','A1','A3','U1','O1','O2','O3','O4']) { out[c] = S.has(c); if (out[c]) await S.load(c); }
  return out;
});
console.log('      provided files: ' + Object.entries(has).filter(([, v]) => v).map(([k]) => k).join(' '));
check(['U1', 'O1', 'O2', 'O3', 'O4', 'V1', 'V4', 'V5', 'V6', 'V14', 'V15', 'V16'].every((c) => has[c]), 'provided obstacle and character files are found (assets/sounds)');
const peaks = {};
for (const t of tests) for (let tries = 0; tries < 4; tries++) {   // the meter can miss a very short sound on a busy PC: up to 4 tries
  const m = await measure(t.startsWith('voice') || t.startsWith('code') || t === 'finish' ? 3.0 : 0.7, `window.__rr.audio.test(${JSON.stringify(t)}, window.__rr.cam.camera)`);
  peaks[t] = m;
  if (m.rms >= -65 || ((t.startsWith('voice') || t.startsWith('code')) && !has[t.split(':')[1]])) break;
}
const loud = Object.entries(peaks).filter(([, m]) => m.peak > -0.5);
// voice lines and the crowd / clap are provided files: silent until they exist (no synthetic placeholders)
const isFile = (k) => (k.startsWith('voice') || k.startsWith('code')) && !has[k.split(':')[1]];
const silent = Object.entries(peaks).filter(([k, m]) => !isFile(k) && m.rms < -65);
const loudVoice = Object.entries(peaks).filter(([k]) => k.startsWith('voice') && has[k.split(':')[1]]).map(([k, m]) => `${k.split(':')[1]} ${m.peak.toFixed(1)}`);
console.log('      voice files, peak dBFS: ' + loudVoice.join('  '));
const noisyPh = Object.entries(peaks).filter(([k, m]) => isFile(k) && m.peak > -60);
for (const [k, m] of Object.entries(peaks)) console.log(`      ${k.padEnd(22)} ${fmt(m)}`);
check(!loud.length, 'no test sound clips the master', loud.map(([k]) => k).join(' '));
check(!silent.length, 'every sound with a file or a code recipe is audible', silent.map(([k]) => k).join(' '));
check(!noisyPh.length, 'codes without a file (other voice lines, crowd, clap) are silent (listed as placeholders only)', noisyPh.map(([k]) => k).join(' '));

// voice stealing: 20 barrel impacts at once never use more than 6 voices
const steal = await page.evaluate(() => {
  const a = window.__rr.audio; for (let i = 0; i < 20; i++) a.test('obst:barrel:impact:' + (3 + i % 5), window.__rr.cam.camera);
  return { busy: a.obst.busy(), stolen: a.obst.stolen };
});
check(steal.busy <= 6, 'a pile of 20 impacts plays at most 6 voices', JSON.stringify(steal));
await page.waitForTimeout(1500);

// music (on since 2026-12-15, AUDIO.md "Music"): the menu track plays in the menus, and its slider at 0 silences it
await page.evaluate(() => window.__rr.screen('title'));
const quiet = await measure(2.5);
check(quiet.rms < -65, 'music slider at 0: the menu is silent', fmt(quiet));
await setMusic(musicVol);
await page.waitForTimeout(1500);
const music = await measure(2.5), code = await page.evaluate(() => window.__rr.audio.music.code);
check(code === 'MU3' && music.rms > -45 && music.rms < -18, 'the menu music plays, well under the effects', `${code} ${fmt(music)}`);
const duck = await page.evaluate(async () => {
  const s = window.__rr.audio.sys; s.duckMusic(1);
  await new Promise((r) => setTimeout(r, 350));
  return s.duck.gain.value;
});
check(duck < 0.85 && duck > 0.6, 'voice duck on the music bus ≈ 3 dB', `duck gain ${duck.toFixed(2)} (${(20 * Math.log10(duck)).toFixed(1)} dB)`);

// platform: audio off and pause mute + suspend; back on resumes
const plat = await page.evaluate(async () => {
  const s = window.__rr.audio.sys, out = {};
  // the context changes state a moment later (longer on a busy PC): wait for it, up to 4 s
  const until = async (st) => { await new Promise((r) => setTimeout(r, 300)); const e = performance.now() + 4000; while ((s.ctx.state !== st) && performance.now() < e) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 100)); };
  s.setPlatformAudio(false); await until('suspended'); out.offState = s.ctx.state; out.offGain = s.master.gain.value;
  s.setPlatformAudio(true); await until('running'); out.onState = s.ctx.state;
  s.setPlatformPaused(true); await until('suspended'); out.pauseState = s.ctx.state;
  s.setPlatformPaused(false); s.setAdOpen(true); await until('suspended'); out.adState = s.ctx.state;
  s.setAdOpen(false); await until('running'); out.after = s.ctx.state;
  return out;
});
check(plat.offState === 'suspended' && plat.pauseState === 'suspended' && plat.adState === 'suspended' && plat.after === 'running', 'platform audio off / pause / ad suspend audio; resume after', JSON.stringify(plat));
const ph = await page.evaluate(() => [...window.__rr.audio.samples.placeholders].join(' '));
console.log('      placeholders used:', ph);
check(!errs.length, 'no page errors / warnings', errs.slice(0, 5).join(' | '));
console.log(`\n${ok.length}/${ok.length + bad.length} checks passed`);
await browser.close();
process.exit(bad.length ? 1 : 0);
