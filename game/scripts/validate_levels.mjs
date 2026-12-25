// Level validator (TECH_PLAN "Level generation"): rides every level with the real game physics (deterministic fixed
// steps, autopilot at full throttle from GO) and reports finish time, crashes, falls, and per jump the measured vs the
// predicted lip speed and the landing. Medal times are set from these runs (gold ≈ the autopilot's clean run).
// usage: node scripts/validate_levels.mjs [baseUrl] [levels=1,2,3] [outJson]
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const IDS = (process.argv[3] ?? '1,2,3').split(',');
const OUT = process.argv[4] ?? '../docs/reports/m4/validation.json';
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const results = [];
for (const id of IDS) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${BASE}?debug&level=${id}`);
  await page.waitForFunction(() => window.__rr && (window.__rr.machines || !window.__rr.gen?.elements.obstacles.some((o) => o.kind !== 'cone')), null, { timeout: 90000 });
  const res = await page.evaluate(() => {
    const r = window.__rr, H = r.loop.hooks; r.loop.stop();
    r.restart(); r.skipCountdown(); r.setAutopilot(true, 99); r.log.length = 0;
    const T = r.track, segs = T.segments, jumps = [];
    let prevMode = r.bike.mode, cur = null, steps = 0, wasCrashed = false; const crashAt = [];
    // time lost to crashes / falls: from the last time progress advanced until the bike is past that point again
    let maxD = 0, stallT = 0, behind = false, lost = 0;
    const segName = () => segs[T.frames[r.prog.frame].seg]?.name ?? '?';
    while (r.race.state !== 'finished' && steps < 60 * 300) {
      H.step(1 / 60); steps++;
      if (steps % 6 === 0) H.render(1, 0.1); // keeps the rider / crash visuals stepping (cheap)
      const m = r.bike.mode;
      if (prevMode === 'ground' && m === 'air') cur = { from: segName(), v: +r.bike.velocity.length().toFixed(1), t: +r.race.time.toFixed(2), t0: r.race.time };
      if (prevMode === 'air' && m !== 'air' && cur) {
        cur.air = +(r.race.time - cur.t0).toFixed(2); delete cur.t0; cur.to = segName(); cur.impact = +r.bike.lastLandingImpact.toFixed(1);
        cur.upDot = +r.bike.lastLandingUpDot.toFixed(2); cur.crashed = m === 'crashed' || r.crash.crashed;
        if (cur.air > 0.25) jumps.push(cur); cur = null;
      }
      if (r.crash.crashed && !wasCrashed) crashAt.push(segName() + ' @' + r.race.time.toFixed(1) + 's ' + r.crash.reason);
      wasCrashed = r.crash.crashed;
      prevMode = m;
      const d = r.prog.distance;
      if (d > maxD) { if (behind) { lost += r.race.time - stallT; behind = false; } maxD = d; stallT = r.race.time; }
      else if (d < maxD - 15) behind = true;
    }
    const log = r.log.slice();
    return {
      finished: r.race.state === 'finished', time: +r.race.time.toFixed(2), lost: +lost.toFixed(2), cleanTime: +(r.race.time - lost).toFixed(2), length: +T.length.toFixed(0),
      predicted: r.gen ? +r.gen.predictedSec.toFixed(1) : null, planned: r.gen?.jumps ?? [],
      crashAt, crashes: log.filter((l) => / crash /.test(l)), falls: log.filter((l) => /respawn fell/.test(l)), jumps,
      sections: r.checkSections(), cash: r.trackCash ? `${r.trackCash.taken}/${r.trackCash.total}` : '', ringTotal: r.gen?.elements.rings.length ?? 0,
      cps: r.track.checkpoints.map((c) => [c.name, c.speed]),
      coins: r.stunts.coins, rings: r.pickups ? r.pickups.ringsPassed : 0, stunts: r.stunts.score,
    };
  });
  res.id = id; res.errors = errs;
  results.push(res);
  console.log(`\n== level ${id}: ${res.finished ? 'FINISHED' : 'NOT FINISHED'} in ${res.time}s (predicted ${res.predicted}s, ${res.length} m), crashes ${res.crashes.length}, falls ${res.falls.length}, errors ${errs.length}${res.lost ? `, lost ${res.lost}s → clean ≈ ${res.cleanTime}s` : ''}`);
  for (const c of [...res.crashAt, ...res.falls]) console.log('    crash/fall:', c);
  console.log(`   stunt score ${res.stunts}, coins ${res.coins}, rings ${res.rings}/${res.ringTotal}, bills ${res.cash}`);
  for (const s of res.sections) console.log(`   section ${s.name.padEnd(12)} ${s.kinds.padEnd(18)} clean line ${s.check.passed}/${s.check.phases} phases (worst speed ×${s.check.worstK})${s.removed ? ', removed ' + s.removed : ''}`);
  for (const j of res.jumps) {
    const base = j.from.replace(/_(lip|run|drop|deck|climb|approach)$/, '');
    const plan = res.planned.find((p) => p.name === base);
    console.log(`   ${j.from.padEnd(16)} → ${j.to.padEnd(16)} v ${String(j.v).padStart(5)}${plan ? ` (plan ${plan.vLip})` : '          '} air ${j.air}s impact ${j.impact} upDot ${j.upDot}${j.crashed ? ' CRASH' : ''}`);
  }
  await page.close();
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(results, null, 1));
await browser.close();
