// Road & level design screenshots: puts the bike a few metres before a chosen piece (matched on its name / formation /
// trap / style), rides ~1 s with the test driver, saves a portrait frame.
// usage: node scripts/road_shots.mjs [baseUrl] [outDir] [filter]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:5173/';
const OUT = process.argv[3] ?? '../docs/reports/roads/shots';
const FILTER = process.argv[4] ?? '';
mkdirSync(OUT, { recursive: true });
const SHOTS = [
  // [level, segment match, metres before, seconds to ride, label]
  [1, 'f=slalom', 30, 1.2, 'l1_slalom'],
  [1, 'f=blocked', 34, 1.4, 'l1_blocked_lane'],
  [1, 't=hammer', 40, 1.6, 'l1_hammer'],
  [1, '^kicker\\d+\\|.*f=ringKicker', 30, 1.6, 'l1_ring_kicker'],
  [2, 'hills', 10, 1.5, 'l2_hills'],
  [2, 'f=narrow', 34, 1.6, 'l2_narrow_passage'],
  [2, 't=spinner', 40, 1.6, 'l2_spinner'],
  [2, 't=pusher', 40, 1.6, 'l2_pusher'],
  [2, 'f=jumpOver', 30, 1.7, 'l2_jump_over'],
  [2, '_run\\|.*boost', 20, 2.6, 'l2_boost_jump'],
  [2, '^halfpipe', 5, 1.2, 'l2_spiked_roller'],
  [3, '^bridge\\d+_in', 25, 2.2, 'l3_bridge'],
  [3, 'f=curveCones', 20, 1.4, 'l3_curve_cones'],
  [3, 'f=alternating', 30, 1.8, 'l3_alternating'],
  [4, 'split', 30, 1.4, 'l4_split_fork'],
  [4, 'split', -20, 0.4, 'l4_split_lanes'],
  [4, 'crumble', 0, 1.8, 'l4_crumbling_bridge'],
  [4, '_lip\\|.*broken', 30, 1.2, 'l4_broken_gap'],
  [5, 't=crusher', 40, 1.4, 'l5_crusher_open'],
  [5, 't=crusher', 30, 2.4, 'l5_crusher_closing'],
  [3, 'hardbend', 40, 1.4, 'l3_hard_bend'],
  [6, 'bridge.*turn', 10, 2.0, 'l6_bridge_bend'],
  [8, 't=\\w+\\+\\w+', 40, 1.6, 'l8_two_traps'],
  [2, 't=spinner', 16, 0.5, 'l2_spinner_close'],
  [1, 't=hammer', 16, 0.5, 'l1_hammer_close'],
  [1, '^ribbon\\d+_up', -30, 1.2, 'l1_ribbon'],
  [3, '^skydrop\\d+_s1_lip', 20, 0.9, 'l3_skydrop_launch'],
  [3, '^skydrop\\d+_s1_lip', 20, 1.7, 'l3_skydrop_air'],
  [3, '^skydrop\\d+_s2_ramp', 10, 1.0, 'l3_skydrop_step2'],
  [5, '^ribbon\\d+_in', 20, 1.6, 'l5_ribbon_in'],
  [5, '^ribbon\\d+_up', -40, 2.4, 'l5_ribbon_crest'],
  [7, '^tube\\d+_in', 25, 1.6, 'l7_tube_entry'],
  [7, '^tube\\d+\\|', -25, 1.2, 'l7_tube_inside'],
].filter((s) => !FILTER || s[4].includes(FILTER));
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`${BASE}?debug&level=1`);
await page.waitForFunction(() => window.__rr, null, { timeout: 120000 });
// clean frames: only the 3D view (HUD, hints, debug text hidden)
await page.addStyleTag({ content: 'body *:not(#view):not(:has(#view)) { visibility: hidden !important; }' });
let cur = 0;
for (const [lv, match, back, secs, label] of SHOTS) {
  const res = await page.evaluate(async ({ lv, match, back, secs, cur }) => {
    const r = window.__rr, H = r.loop.hooks;
    r.loop.stop();
    if (cur !== lv) await r.loadLevel(String(lv));
    r.screen?.('none');
    r.restart(); r.skipCountdown();
    const T = r.track, segs = T.segments, F = T.frames;
    const hard = (s) => { const t = Math.abs(s.turn ?? 0); return t && ((t >= 0.8 && s.len / t < 85) || (s.bank && t >= 0.7)); };
    const desc = (s) => `${s.name}|f=${s.formation ?? ''}|t=${s.trap ?? ''}|${s.style ?? ''}${s.split ? '|split' : ''}${s.boost !== undefined ? '|boost' : ''}${s.crumble ? '|crumble' : ''}${hard(s) ? '|hardbend' : ''}${s.turn ? '|turn' : ''}`;
    const re = new RegExp(match);
    const si = segs.findIndex((s) => re.test(desc(s)));
    if (si < 0) return { ok: false, why: 'no match' };
    let i0 = F.findIndex((f) => f.seg === si);
    i0 = Math.max(2, i0 - Math.round(back / 0.5));
    const f = F[i0];
    const v = Math.max(14, (r.gen?.elements ? 0 : 0) + 22);
    r.prog.reviveAt(f.pos.clone().addScaledVector(f.up, 0.6), f.fwd, f.up, v);
    r.cam.snap?.();
    r.setAutopilot(true, 99);
    for (let k = 0; k < Math.round(secs * 60); k++) { H.step(1 / 60); if (k % 4 === 0) H.render(1, 1 / 15); }
    H.render(1, 1 / 60); H.render(1, 1 / 60);
    return { ok: true, seg: desc(segs[si]), crashed: r.crash.crashed };
  }, { lv, match, back, secs, cur });
  cur = lv;
  if (!res.ok) { console.log(label, 'SKIPPED:', res.why); continue; }
  await page.screenshot({ path: `${OUT}/${label}.png` });
  console.log(label, res.seg, res.crashed ? '(crashed)' : '');
}
console.log(errs.length ? 'ERRORS: ' + [...new Set(errs)].join(' | ') : 'no page errors');
await browser.close();
