// Level plan probe (road & level design pass): per level, the encounter pieces in order with their role / formation /
// trap, each obstacle section's clean-line result, jumps that could not be fitted, predicted time.
// usage: node scripts/gen_probe.mjs [baseUrl] [levels]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:5173/';
const IDS = (process.argv[3] ?? '1,2,3,4,5,6,7,8,9,10').split(',');
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
await page.goto(`${BASE}?debug&level=1`);
await page.waitForFunction(() => window.__rr, null, { timeout: 120000 });
for (const id of IDS) {
  const r = await page.evaluate(async (id) => {
    const R = window.__rr; R.loop.stop();
    await R.loadLevel(id);
    const g = R.gen, segs = g.segments;
    const pieces = []; let prev = '';
    for (const s of segs) {
      const base = s.name.replace(/_(in|out|a|m|b|run|lip|gap|land|approach|climb|deck|drop)$/, '');
      if (base === prev) continue; prev = base;
      pieces.push(`${s.name}${s.role ? '[' + s.role[0] + ']' : ''}${s.formation ? ' f=' + s.formation : ''}${s.trap ? ' t=' + s.trap : ''}${s.style ? ' ' + s.style : ''}${s.width ? ' w' + s.width.toFixed(1) : ''}`);
    }
    return {
      id, pred: g.predictedSec.toFixed(1), len: R.track.length.toFixed(0), pieces,
      sections: g.elements.sections.map((s) => `${s.name}:${s.kinds} ${s.check.passed}/${s.check.phases} k${s.check.worstK}${s.removed ? ' -' + s.removed : ''}`),
      badJumps: g.jumps.filter((j) => !j.ok).map((j) => j.name + ' v' + j.vLip),
      obstacles: g.elements.obstacles.length, rings: g.elements.rings.length, boosts: g.elements.boosts.length,
    };
  }, id);
  console.log(`\n== L${r.id}: predicted ${r.pred}s, ${r.len} m, ${r.obstacles} obstacles, ${r.rings} rings, ${r.boosts} pads`);
  console.log('  ' + r.pieces.join('\n  '));
  console.log('  sections: ' + r.sections.join(' | '));
  if (r.badJumps.length) console.log('  BAD JUMPS: ' + r.badJumps.join(', '));
}
console.log(errs.length ? 'ERRORS:\n' + [...new Set(errs)].join('\n') : 'no errors');
await browser.close();
