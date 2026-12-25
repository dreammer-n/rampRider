// Stunt / landing / combo test (M4): rides level 1's mega ramp from its deck checkpoint with scripted inputs and checks
// what the stunt system reports (tricks, landing grade, combo text, crash). Deterministic fixed steps. Saves a frame
// sequence per scenario (portrait) to docs/reports/m4/frames/<scenario>_NN.png.
// usage: node scripts/stunt_test.mjs [baseUrl] [scenario,...]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
const OUT = '../docs/reports/m4/frames';
mkdirSync(OUT, { recursive: true });

// air plan per scenario: phases of [until-condition, controls]; conditions are evaluated in the page
const SCEN = {
  clean: { expect: { grade: ['perfect', 'good'], text: /PERFECT|GOOD/ }, plan: [] },
  // like a player: let go once the rotation will carry the bike round (pitch in degrees; the pilot then catches it)
  backflip: { expect: { grade: ['perfect', 'good'], text: /BACKFLIP/ }, plan: [{ pitch: 210, c: { brake: 1 } }] },
  frontflip: { expect: { grade: ['perfect', 'good'], text: /FRONTFLIP/ }, plan: [{ pitch: 290, c: { throttle: 1 } }] },
  spin360: { expect: { grade: ['perfect', 'good'], text: /360/ }, plan: [{ until: '360', c: { steer: 1 } }] },
  superman: { expect: { grade: ['perfect', 'good'], text: /SUPERMAN/ }, plan: [{ air: 0.35, c: {} }, { hold: 0.7, stunt: 'up' }] },
  nohander: { expect: { grade: ['perfect', 'good'], text: /NO-HANDER/ }, plan: [{ air: 0.35, c: {} }, { hold: 0.6, stunt: 'none' }] },
  // flip input is muted while posing, but the rotation already built up carries on: start the flip, pose, finish it
  combo: { expect: { grade: ['perfect', 'good'], text: /NO-HANDER \+ BACKFLIP ×3|BACKFLIP \+ NO-HANDER ×3/ }, plan: [{ pitch: 120, c: { brake: 1 } }, { hold: 0.5, stunt: 'none' }] },
  // a wheel landing always rides on: a pose held into the ground just earns nothing, a nose-first landing swings level
  pose_held: { expect: { grade: ['perfect', 'good'], text: /^(?!.*SUPERMAN)/ }, plan: [{ air: 0.35, c: {} }, { hold: 99, stunt: 'up' }] },
  nose_first: { expect: { grade: ['perfect', 'good'], text: /GOOD|PERFECT/ }, plan: [{ air: 0.5, c: { throttle: 1 }, noAuto: true }, { air: 99, c: {}, noAuto: true }] },
  wheelie: { expect: { text: /WHEELIE/ }, ground: true },
};

const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`${BASE}?debug&level=1`);
await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
await page.evaluate(() => {
  const r = window.__rr; r.loop.stop();
  window.__ev = [];
  for (const n of ['combo', 'landing', 'nearMiss', 'ring', 'boost']) r.events.on(n, (e) => window.__ev.push({ n, ...e, t: r.race.time }));
});

const results = [];
for (const [name, sc] of Object.entries(SCEN)) {
  if (ONLY && !ONLY.includes(name)) continue;
  await page.evaluate(({ sc }) => {
    const r = window.__rr;
    r.restart(); r.skipCountdown();
    window.__ev.length = 0;
    r.setStunt(false); r.setControls(null);
    if (sc.ground) {
      // flat start straight: get up to speed, then GAS + BRAKE for 1.4 s (a wheelie keeps accelerating: done before the first kicker)
      r.setControls({ throttle: 1, brake: 0, steer: 0 });
      for (let i = 0; i < 60; i++) r.loop.hooks.step(1 / 60);
      window.__st = { phase: 0, t: 0, ground: true };
      return;
    }
    const cp = r.track.checkpoints.findIndex((c) => /_deck$/.test(c.name));
    r.respawnAt(r.track.checkpoints[cp].name);
    r.setAutopilot(true, 99);
    window.__st = { phase: -1, t: 0, airT: 0, crashed: null };
  }, { sc });
  let shot = 0;
  const frames = [];
  for (let chunk = 0; chunk < 400; chunk++) {
    const st = await page.evaluate(({ sc }) => {
      const r = window.__rr, H = r.loop.hooks, S = window.__st;
      for (let k = 0; k < 3; k++) {
        H.step(1 / 60);
        S.t += 1 / 60;
        if (r.crash.crashed && !S.crashed) S.crashed = r.crash.reason;
        if (S.ground) {
          if (S.t > 1.4 && S.phase === 0) { r.setControls({ throttle: 1, brake: 0, steer: 0 }); S.phase = 1; }
          else if (S.phase === 0) r.setControls({ throttle: 1, brake: 1, steer: 0 });
          continue;
        }
        const air = r.bike.mode === 'air';
        // the plan starts on the real take-off (> 0.25 s of air), not on a hop over the deck crest
        if (air && (S.phase >= 0 || r.bike.airTime > 0.25)) S.airT = r.bike.airTime;
        if (S.phase === -1 && S.airT > 0.25) S.phase = 0;
        const p = sc.plan[S.phase];
        if (S.phase >= 0 && p) {
          if (p.stunt !== undefined) {
            r.setAutopilot(false); r.setControls({ throttle: 0, brake: 0, steer: 0 });
            r.setStunt(true, p.stunt);
            S.hold = (S.hold ?? 0) + 1 / 60;
            if (S.hold >= p.hold || !air) { r.setStunt(false); S.phase++; S.hold = 0; r.setControls(null); r.setAutopilot(true, 99); }
          } else {
            r.setAutopilot(false);
            r.setControls({ throttle: 0, brake: 0, steer: 0, ...p.c });
            const done = p.until ? r.stunts.comboText().includes(p.until) : p.pitch ? Math.abs(r.stunts.pitch) * 180 / Math.PI >= p.pitch : S.airT >= p.air;
            if (done || !air) { S.phase++; if (!p.noAuto) { r.setControls(null); r.setAutopilot(true, 99); } }
          }
        }
      }
      H.render(1, 3 / 60);
      return { air: r.bike.mode === 'air', airT: S.airT, phase: S.phase, crashed: S.crashed, t: S.t, landed: window.__ev.some((e) => e.n === 'landing') || window.__ev.some((e) => e.n === 'combo' && /WHEELIE/.test(e.text)) };
    }, { sc });
    // frame sequence: from shortly before take-off to ~1 s after landing / crash
    const inWindow = sc.ground ? st.t > 0.3 : (st.air || st.airT > 0) && st.phase > -2;
    if (inWindow && chunk % 4 === 0 && shot < 16) { const f = `${OUT}/${name}_${String(shot++).padStart(2, '0')}.png`; await page.screenshot({ path: f }); frames.push(f); }
    if ((st.landed || st.crashed) && (st.t > 3 || sc.ground)) {
      // a few frames after the outcome (result text on screen)
      for (let k = 0; k < 3; k++) {
        await page.evaluate(() => { const r = window.__rr; for (let i = 0; i < 12; i++) r.loop.hooks.step(1 / 60); r.loop.hooks.render(1, 0.2); });
        const f = `${OUT}/${name}_${String(shot++).padStart(2, '0')}.png`; await page.screenshot({ path: f }); frames.push(f);
      }
      break;
    }
  }
  const ev = await page.evaluate(() => window.__ev.slice());
  const st = await page.evaluate(() => ({ crashed: window.__st.crashed, score: window.__rr.stunts.score, coins: window.__rr.stunts.coins }));
  const landing = ev.find((e) => e.n === 'landing');
  const combo = ev.filter((e) => e.n === 'combo').map((e) => `${e.text} (+${e.points}, ${e.coins} coins${e.banked ? '' : ', lost'})`);
  let ok = true;
  if (sc.expect.crash) ok = sc.expect.crash instanceof RegExp ? sc.expect.crash.test(st.crashed ?? '') : st.crashed === sc.expect.crash;
  else {
    if (st.crashed) ok = false;
    if (sc.expect.grade && !(landing && sc.expect.grade.includes(landing.grade))) ok = false;
    if (sc.expect.text && !combo.some((c) => sc.expect.text.test(c))) ok = false;
  }
  const res = { name, ok, crashed: st.crashed, landing: landing ? `${landing.grade} ${landing.angle.toFixed(1)}° ${landing.impact.toFixed(1)} m/s` : null, combo, score: st.score, coins: st.coins, frames: frames.length };
  results.push(res);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name.padEnd(10)} landing ${res.landing ?? '-'}  crash ${res.crashed ?? '-'}  ${combo.join(' | ')}`);
}
writeFileSync('../docs/reports/m4/stunts.json', JSON.stringify(results, null, 1));
console.log('errors', errs);
await browser.close();
