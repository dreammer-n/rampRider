// Level maps (M4 report): for each level, a top-down overview of the whole track plus the track "unrolled" into
// 400 m strips (distance → right, lateral offset ↕, the rider's right = down) with every obstacle, boost pad, stunt ring,
// jump, checkpoint and obstacle section. Drawn from the live game data. Saves docs/reports/m4/maps/level<N>.png.
// usage: node scripts/level_maps.mjs [baseUrl] [levels]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4175/';
const LEVELS = (process.argv[3] ?? '1,2,3').split(',');
const OUT = process.argv[4] ?? '../docs/reports/m4/maps';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });

for (const id of LEVELS) {
  await page.goto(`${BASE}?debug&level=${id}`);
  await page.waitForFunction(() => window.__rr, null, { timeout: 90000 });
  const png = await page.evaluate(() => {
    const r = window.__rr, T = r.track, E = r.gen.elements, F = T.frames;
    r.loop.stop();
    const segName = (f) => T.segments?.[f.seg]?.name ?? r.gen.segments[f.seg]?.name ?? '';
    const nearestFrame = (p) => { let b = 0, bd = Infinity; for (let i = 0; i < F.length; i += 1) { const d = (F[i].pos.x - p[0]) ** 2 + (F[i].pos.z - p[2]) ** 2; if (d < bd) { bd = d; b = i; } } return b; };
    const lat = (fi, p) => { const f = F[fi]; return (p[0] - f.pos.x) * f.right.x + (p[1] - f.pos.y) * f.right.y + (p[2] - f.pos.z) * f.right.z; };
    const total = F[F.length - 1].s;

    const STRIP = 400, PXM = 4, LATPX = 6, HALF = 11, W = STRIP * PXM + 120;
    const rows = Math.ceil(total / STRIP), rowH = HALF * 2 * LATPX + 46;
    const OVH = 640, LEG = 70;
    const c = document.createElement('canvas');
    c.width = W; c.height = 60 + OVH + LEG + rows * rowH + 20;
    const g = c.getContext('2d');
    g.fillStyle = '#10161d'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif';
    g.fillText(`LEVEL ${r.level?.id ?? ''} · ${r.level?.name ?? ''} · ${Math.round(total)} m · ${E.obstacles.length} obstacles · ${E.boosts.length} boost pads · ${E.rings.length} rings`, 20, 38);

    // ---- colours / symbols
    const COL = { hammer: '#ff4d4d', spinner: '#c77dff', pusher: '#ff9f1c', crusher: '#ef476f', roller: '#8d99ae', barrier: '#d9d9d9', cone: '#ff7b00', barrel: '#3a86ff', crate: '#c8a165', ring: '#ffd60a', boost: '#00e5ff', gap: '#2a6f97', ramp: '#e09f3e', cp: '#38b000', section: '#ffffff' };
    const sym = (kind, x, y, s, rot = 0) => {
      g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = COL[kind] ?? '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath();
      if (kind === 'cone') { g.moveTo(0, -s); g.lineTo(s * 0.8, s * 0.7); g.lineTo(-s * 0.8, s * 0.7); g.closePath(); }
      else if (kind === 'crate' || kind === 'barrier' || kind === 'pusher' || kind === 'crusher') { g.rect(-s, -s * 0.7, s * 2, s * 1.4); }
      else if (kind === 'spinner') { g.rect(-s * 1.4, -s * 0.25, s * 2.8, s * 0.5); }
      else g.arc(0, 0, s, 0, Math.PI * 2);
      g.fill(); g.stroke(); g.restore();
    };

    // ---- overview (top-down, north up)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const f of F) { x0 = Math.min(x0, f.pos.x); x1 = Math.max(x1, f.pos.x); z0 = Math.min(z0, f.pos.z); z1 = Math.max(z1, f.pos.z); }
    const sc = Math.min((W - 80) / (x1 - x0 + 1), (OVH - 40) / (z1 - z0 + 1));
    const ox = (W - (x1 - x0) * sc) / 2, oy = 60 + (OVH - (z1 - z0) * sc) / 2;
    const P = (x, z) => [ox + (x - x0) * sc, oy + (z1 - z) * sc];
    g.lineCap = 'round';
    for (let i = 1; i < F.length; i++) {
      const a = P(F[i - 1].pos.x, F[i - 1].pos.z), b = P(F[i].pos.x, F[i].pos.z);
      g.strokeStyle = T.gapFrames.has(i) ? COL.gap : '#9aa5b1'; g.lineWidth = Math.max(2, F[i].width * sc);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    for (const s of E.sections) { const f = F[(s.f0 + s.f1) >> 1], p = P(f.pos.x, f.pos.z); g.fillStyle = '#fff'; g.font = 'bold 13px sans-serif'; g.fillText(s.kinds, p[0] + 8, p[1] - 6); g.fillStyle = '#ff4d4d'; g.beginPath(); g.arc(p[0], p[1], 4, 0, 7); g.fill(); }
    T.checkpoints.forEach((cp) => { const f = F[cp.frame], p = P(f.pos.x, f.pos.z); g.fillStyle = COL.cp; g.fillRect(p[0] - 4, p[1] - 4, 8, 8); });
    { const a = P(F[0].pos.x, F[0].pos.z); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText('START', a[0] + 8, a[1] + 4); }
    { const f = F[F.length - 1], a = P(f.pos.x, f.pos.z); g.fillStyle = '#fff'; g.fillText('FINISH', a[0] + 8, a[1] + 4); }

    // ---- legend
    let lx = 20; const ly = 60 + OVH + 30;
    g.font = '15px sans-serif';
    for (const [k, label] of [['hammer', 'hammer'], ['spinner', 'spinning bar'], ['pusher', 'pusher wall'], ['roller', 'rolling drum'], ['barrier', 'barrier'], ['cone', 'cone'], ['barrel', 'barrel'], ['crate', 'crate'], ['ring', 'stunt ring'], ['boost', 'boost pad']]) {
      sym(k, lx + 8, ly, 7); g.fillStyle = '#ddd'; g.fillText(label, lx + 20, ly + 5); lx += g.measureText(label).width + 44;
    }
    g.fillStyle = COL.gap; g.fillRect(lx, ly - 7, 22, 14); g.fillStyle = '#ddd'; g.fillText('gap (air)', lx + 28, ly + 5); lx += 110;
    g.fillStyle = COL.ramp; g.fillRect(lx, ly - 7, 22, 14); g.fillStyle = '#ddd'; g.fillText('ramp lip', lx + 28, ly + 5); lx += 110;
    g.fillStyle = COL.cp; g.fillRect(lx, ly - 7, 4, 14); g.fillStyle = '#ddd'; g.fillText('checkpoint', lx + 10, ly + 5);

    // ---- strips
    const top = 60 + OVH + LEG;
    const SX = (s) => 60 + (s % STRIP) * PXM, row = (s) => Math.min(rows - 1, Math.floor(s / STRIP));
    const SY = (s, x) => top + row(s) * rowH + 30 + (HALF + x) * LATPX; // right (+x) = down
    for (let k = 0; k < rows; k++) {
      g.fillStyle = '#aaa'; g.font = '13px sans-serif'; g.fillText(`${k * STRIP} m`, 6, top + k * rowH + 30 + HALF * LATPX + 4);
    }
    // road band per frame (width), gaps, ramp lips
    for (let i = 1; i < F.length; i++) {
      const f = F[i], s = f.s, name = segName(f);
      if (row(F[i - 1].s) !== row(s)) continue;
      const xa = SX(F[i - 1].s), xb = SX(s), w = f.width / 2;
      const sg = T.segments[f.seg];
      g.fillStyle = T.gapFrames.has(i) ? COL.gap : /_lip$|^kicker/.test(name) ? COL.ramp : /halfpipe/.test(name) ? '#5c677d' : sg?.style === 'bridge' ? '#5d6f86' : sg?.style === 'recovery' ? '#46564a' : '#3d4651';
      g.fillRect(xa, SY(s, -w), xb - xa + 0.6, w * 2 * LATPX);
      if (sg?.split) {   // the open middle of a split path
        const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)), x = f.u * sg.len, rp = Math.min(16, sg.len / 3);
        const v = sg.split * sm(x / rp) * sm((sg.len - x) / rp) / 2;
        if (v > 0.05) { g.fillStyle = '#101820'; g.fillRect(xa, SY(s, -v), xb - xa + 0.6, v * 2 * LATPX); }
      }
      // encounter role strip above the road
      const RC = { approach: '#9aa5b1', warning: '#ffd166', escalation: '#ff9f1c', danger: '#ef476f', payoff: '#06d6a0', recovery: '#38b000' };
      if (sg?.role && RC[sg.role]) { g.fillStyle = RC[sg.role]; g.fillRect(xa, SY(s, -HALF) - 12, xb - xa + 0.6, 4); }
    }
    // sections
    for (const s of E.sections) {
      const a = F[s.f0].s, b = F[s.f1].s;
      g.strokeStyle = '#ffffff88'; g.setLineDash([5, 4]); g.lineWidth = 1;
      // a section crossing a row boundary gets a box on each row
      for (let s0 = a; s0 < b; s0 = (row(s0) + 1) * STRIP) {
        const s1 = Math.min(b, (row(s0) + 1) * STRIP - 0.01);
        g.strokeRect(SX(s0), SY(s0, -HALF) - 2, SX(s1) - SX(s0), HALF * 2 * LATPX + 4);
      }
      g.setLineDash([]);
      g.fillStyle = "#fff"; g.font = "bold 12px sans-serif"; g.textAlign = SX(a) > W - 260 ? "right" : "left"; g.fillText(`${s.kinds} · clean line ${s.check?.passed ?? '?'}/${s.check?.phases ?? "?"}`, SX(a) > W - 260 ? W - 20 : SX(a) + 2, SY(a, -HALF) - 6); g.textAlign = "left";
    }
    // checkpoints
    T.checkpoints.forEach((cp) => { const s = F[cp.frame].s; g.fillStyle = COL.cp; g.fillRect(SX(s) - 1.5, SY(s, -HALF), 3, HALF * 2 * LATPX); });
    // jump labels
    let lastName = '';
    for (let i = 0; i < F.length; i++) {
      const n = segName(F[i]);
      if (n !== lastName && /(_lip|^kicker\d+$)/.test(n)) { g.fillStyle = COL.ramp; g.font = '11px sans-serif'; g.fillText(n.replace('_lip', ''), SX(F[i].s), SY(F[i].s, HALF) + 13); }
      lastName = n;
    }
    // boosts
    for (const b of E.boosts) { const s = F[b.frame].s; g.fillStyle = COL.boost; g.fillRect(SX(s), SY(s, b.x - b.w / 2), b.len * PXM, b.w * LATPX); }
    // rings
    for (const ring of E.rings) { const fi = nearestFrame(ring.pos), s = F[fi].s; g.strokeStyle = COL.ring; g.lineWidth = 3; g.beginPath(); g.arc(SX(s), SY(s, lat(fi, ring.pos)), ring.r * LATPX * 0.6, 0, 7); g.stroke(); }
    // obstacles
    for (const o of E.obstacles) {
      if (o.kind === 'void') continue;
      const s = F[o.frame].s, x = SX(s), y = SY(s, o.x);
      if (o.kind === 'crusher') { g.strokeStyle = '#ef476f88'; g.lineWidth = 6; g.beginPath(); g.moveTo(x, SY(s, o.side * (F[o.frame].width / 2))); g.lineTo(x, SY(s, 0)); g.stroke(); }
      if (o.kind === 'hammer') { g.strokeStyle = '#ff4d4d66'; g.lineWidth = 6; g.beginPath(); g.moveTo(x, SY(s, -5.5)); g.lineTo(x, SY(s, 5.5)); g.stroke(); }
      if (o.kind === 'roller') { g.strokeStyle = '#8d99ae55'; g.lineWidth = 8; g.beginPath(); g.moveTo(x, SY(s, -6)); g.lineTo(x, SY(s, 6)); g.stroke(); }
      if (o.kind === 'pusher') { g.strokeStyle = '#ff9f1c66'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, SY(s, o.side * (F[o.frame].width / 2))); g.lineTo(x, SY(s, o.side * (F[o.frame].width / 2 - 3.5))); g.stroke(); }
      sym(o.kind, x, y, o.kind === 'cone' ? 5 : o.kind === 'barrier' ? 6 : 7, o.kind === 'spinner' ? Math.PI / 2 : 0);
    }
    return c.toDataURL('image/png');
  });
  writeFileSync(`${OUT}/level${id}.png`, Buffer.from(png.split(',')[1], 'base64'));
  console.log('map', id);
}
await browser.close();
