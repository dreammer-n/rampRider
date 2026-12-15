// Generates the UI "paint kit" textures (M5): static SVG masks used with CSS mask-image, so the browser rasterises them
// once (no live SVG filters). White = paint. Seeded, so re-running gives the same files.
// Writes src/ui/paint/tex/*.svg. usage: node scripts/gen_ui_paint.mjs
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'src/ui/paint/tex';
mkdirSync(OUT, { recursive: true });

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Smooth 1D value noise in [-1, 1]. */
function noise1(r, n = 64) {
  const v = Array.from({ length: n + 1 }, () => r() * 2 - 1);
  return (x) => { const f = ((x % 1) + 1) % 1 * n, i = Math.floor(f), t = f - i, s = t * t * (3 - 2 * t); return v[i] * (1 - s) + v[i + 1] * s; };
}
const f1 = (x) => x.toFixed(1);
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${body}</svg>\n`;
const write = (name, s) => { writeFileSync(`${OUT}/${name}.svg`, s); console.log(name, s.length, 'bytes'); };

/** Band polygon from x0 to x1 between top(x) and bottom(x). */
function band(x0, x1, top, bot, step = 14) {
  const pts = [];
  for (let x = x0; x < x1; x += step) pts.push(`${f1(x)},${f1(top(x))}`);
  pts.push(`${f1(x1)},${f1(top(x1))}`);
  for (let x = x1; x > x0; x -= step) pts.push(`${f1(x)},${f1(bot(x))}`);
  pts.push(`${f1(x0)},${f1(bot(x0))}`);
  return pts.join(' ');
}

/** Overspray dots around a shape: `near(x, y)` returns the distance outside the paint (0 inside). */
function overspray(r, w, h, n, inside) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, d = inside(x, y);
    if (d <= 0 || d > 30) continue;
    const a = 0.55 * Math.exp(-d / 9) * (0.4 + r() * 0.6);
    if (a < 0.04) continue;
    s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(0.6 + r() * 1.8)}" fill-opacity="${a.toFixed(2)}"/>`;
  }
  return s;
}

/**
 * Spray-paint brush stroke (primary action). Built from overlapping horizontal bristle bands: each band starts and ends
 * at its own jittered x, so the left end is a rounded dab and the right end frays into dry-brush fingers; a few bands
 * break up near the end (dry streaks). Feathered top/bottom bands + overspray dots give the soft edge.
 */
function brushStroke(seed) {
  const r = rng(seed), W = 1000, H = 240, cy = 120, half = 74, N = 30;
  const topN = noise1(r), botN = noise1(r), lenN = noise1(r, 16);
  const thick = (x) => {
    const u = x / W;
    const taperL = Math.min(1, (u - 0.02) / 0.06), taperR = Math.min(1, (0.99 - u) / 0.12);
    const load = 1.08 - 0.16 * u;                            // loaded brush at the start, thinner toward the dry end
    return half * load * Math.max(0.35, Math.min(taperL, taperR, 1)) * (1 + 0.05 * Math.sin(u * 9 + seed));
  };
  const top = (x) => cy - thick(x) + topN(x / W) * 5 + (x / W - 0.5) * -10;
  const bot = (x) => cy + thick(x) + botN(x / W) * 5 + (x / W - 0.5) * -10;
  let s = '<g fill="#fff">';
  const ends = [];
  for (let b = 0; b < N; b++) {
    const v0 = b / N, v1 = (b + 1.25) / N;
    const t = (x) => top(x) + (bot(x) - top(x)) * v0, u = (x) => top(x) + (bot(x) - top(x)) * v1;
    const edge = Math.abs(v0 + 0.6 / N - 0.5) * 2;           // 0 centre … 1 edge
    const x0 = 26 + r() * 22 + edge * edge * 30;
    let x1 = W - 40 - Math.abs(lenN(b / N)) * 90 - r() * 50 - edge * 40;
    if (r() < 0.25) x1 += 30 + r() * 25;                    // a few long dry fingers
    const op = (r() < 0.22 ? 0.62 + r() * 0.15 : 0.9 + r() * 0.1).toFixed(2); // some thin bristles carry less paint
    // dry streak: a gap in the last third of some bands
    if (r() < 0.3) {
      const g0 = x1 - 120 - r() * 150, g1 = g0 + 20 + r() * 60;
      s += `<polygon fill-opacity="${op}" points="${band(x0, g0, t, u)}"/><polygon fill-opacity="${(op * 0.8).toFixed(2)}" points="${band(g1, x1, t, u)}"/>`;
    } else s += `<polygon fill-opacity="${op}" points="${band(x0, x1, t, u)}"/>`;
    ends.push(x1);
  }
  // feather: soft bands just outside the top and bottom edges
  for (const [k, a] of [[5, 0.35], [10, 0.14]]) {
    s += `<polygon fill-opacity="${a}" points="${band(40, W - 140, (x) => top(x) - k, (x) => top(x) + 2)}"/>`;
    s += `<polygon fill-opacity="${a}" points="${band(40, W - 140, (x) => bot(x) - 2, (x) => bot(x) + k)}"/>`;
  }
  const inside = (x, y) => {
    if (x < 20 || x > W - 30) return 99;
    const tt = top(x), bb = bot(x);
    return y < tt ? tt - y : y > bb ? y - bb : 0;
  };
  s += overspray(r, W, H, 1500, inside) + '</g>';
  return svg(W, H, s);
}

/** Thin hand-painted underline: a short tapered brush flick, slightly curved. */
function underline(seed) {
  const r = rng(seed), W = 400, H = 40, N = 7, n = noise1(r);
  const curve = (x) => 22 - Math.sin((x / W) * Math.PI) * 5 + n(x / W) * 1.5;
  const thick = (x) => { const u = x / W; return 6 * Math.min(1, u / 0.15, (1 - u) / 0.3) + 0.6; };
  let s = '<g fill="#fff">';
  for (let b = 0; b < N; b++) {
    const v0 = b / N, v1 = (b + 1.3) / N;
    const t = (x) => curve(x) - thick(x) + 2 * thick(x) * v0, u = (x) => curve(x) - thick(x) + 2 * thick(x) * v1;
    const x0 = 6 + r() * 16, x1 = W - 10 - r() * 60;
    s += `<polygon fill-opacity="${(0.85 + r() * 0.15).toFixed(2)}" points="${band(x0, x1, t, u, 6)}"/>`;
  }
  return svg(W, H, s + '</g>');
}

/** Tape strip with torn ends (zigzag) and slightly uneven long edges. */
function tape(seed) {
  const r = rng(seed), W = 600, H = 80, n1 = noise1(r), n2 = noise1(r);
  const pts = [];
  const torn = (x0, dir) => { const out = []; for (let y = 4; y <= H - 4; y += 3 + r() * 6) out.push([x0 + dir * (r() * 16), y]); return out; };
  const L = torn(10, -1), R = torn(W - 10, 1);
  for (let x = 12; x <= W - 12; x += 20) pts.push([x, 4 + n1(x / W) * 1.2]);
  for (const p of R) pts.push(p);
  for (let x = W - 12; x >= 12; x -= 20) pts.push([x, H - 4 + n2(x / W) * 1.2]);
  for (const p of L.reverse()) pts.push(p);
  return svg(W, H, `<polygon fill="#fff" points="${pts.map((p) => f1(p[0]) + ',' + f1(p[1])).join(' ')}"/>`);
}

/** Rough spray-painted disc (icon backdrop): noisy edge, two feather rings, scattered dots. */
function sprayCircle(seed) {
  const r = rng(seed), S = 200, c = 100, R0 = 66, n = noise1(r, 24);
  const ring = (rad, a) => {
    const pts = [];
    for (let i = 0; i < 96; i++) { const t = (i / 96) * Math.PI * 2, rr = rad + n(i / 96) * 5; pts.push(`${f1(c + Math.cos(t) * rr)},${f1(c + Math.sin(t) * rr)}`); }
    return `<polygon fill-opacity="${a}" points="${pts.join(' ')}"/>`;
  };
  let s = '<g fill="#fff">' + ring(R0 + 13, 0.12) + ring(R0 + 6, 0.3) + ring(R0, 0.92) + ring(R0 - 10, 0.08);
  s += overspray(r, S, S, 1300, (x, y) => { const d = Math.hypot(x - c, y - c) - (R0 + 4); return d <= 0 ? 0 : d; });
  return svg(S, S, s + '</g>');
}

/** Motion-streak lines behind big numbers, right-aligned, fading out to the left. */
function streaks(seed) {
  const r = rng(seed), W = 320, H = 100;
  let s = '<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient></defs><g fill="url(#g)">';
  const rows = [14, 30, 44, 58, 70, 86];
  for (const y of rows) {
    const len = 80 + r() * 220, h = 2 + r() * 4, x1 = W - r() * 40;
    s += `<rect x="${f1(x1 - len)}" y="${f1(y + (r() - 0.5) * 6)}" width="${f1(len)}" height="${f1(h)}" rx="${f1(h / 2)}"/>`;
  }
  return svg(W, H, s + '</g>');
}

/** Spray grain: an opaque tile with small holes (even-odd), for stencil/spray text texture. */
function grain(seed) {
  const r = rng(seed), S = 96;
  let d = `M0 0H${S}V${S}H0Z`;
  for (let i = 0; i < 140; i++) {
    const x = r() * S, y = r() * S, rr = 0.35 + r() * 0.9;
    d += `M${f1(x - rr)} ${f1(y)}a${f1(rr)} ${f1(rr)} 0 1 0 ${f1(2 * rr)} 0a${f1(rr)} ${f1(rr)} 0 1 0 ${f1(-2 * rr)} 0Z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}"><path fill="#fff" fill-rule="evenodd" d="${d}"/></svg>\n`;
}

/** Painted medal dash (one slanted brush dab). */
function dab(seed) {
  const r = rng(seed), W = 60, H = 120, n = noise1(r);
  const pts = [];
  for (let i = 0; i <= 12; i++) { const y = 6 + (i / 12) * (H - 12); pts.push([22 + n(i / 12) * 3 + (1 - i / 12) * 18, y]); }
  for (let i = 12; i >= 0; i--) { const y = 6 + (i / 12) * (H - 12); pts.push([46 + n(0.5 + i / 24) * 3 + (1 - i / 12) * 18 - 6, y]); }
  let s = `<polygon fill="#fff" fill-opacity="0.95" points="${pts.map((p) => f1(p[0] - 6) + ',' + f1(p[1])).join(' ')}"/>`;
  s = '<g fill="#fff">' + s + overspray(r, W, H, 500, (x, y) => { const cx = 28 + (1 - y / H) * 18 - 4; const d = Math.abs(x - cx) - 12; return d <= 0 ? 0 : d; }) + '</g>';
  return svg(W, H, s);
}

/** Rough outline: subdivides each edge of `pts` and jitters it sideways (painted edge). */
function roughen(r, pts, step, amp) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / step)), nx = -(by - ay) / len, ny = (bx - ax) / len;
    for (let k = 0; k < n; k++) { const t = k / n, j = k === 0 ? 0 : (r() - 0.5) * 2 * amp; out.push([ax + (bx - ax) * t + nx * j, ay + (by - ay) * t + ny * j]); }
  }
  return out.map((p) => f1(p[0]) + ',' + f1(p[1])).join(' ');
}

/** Worn road paint: the shape (even-odd) minus scattered worn patches; `inside(x,y)` limits the holes to the shape. */
function worn(r, W, H, polys, holes, inside) {
  let d = polys.map((p) => 'M' + p.replace(/ /g, 'L') + 'Z').join('');
  for (let i = 0; i < holes; i++) {
    const x = r() * W, y = r() * H;
    if (!inside(x, y)) continue;
    const rr = 0.8 + r() * (r() < 0.12 ? 5 : 2.2), k = 0.6 + r() * 0.7;
    d += `M${f1(x - rr)} ${f1(y)}a${f1(rr)} ${f1(rr * k)} 0 1 0 ${f1(2 * rr)} 0a${f1(rr)} ${f1(rr * k)} 0 1 0 ${f1(-2 * rr)} 0Z`;
  }
  return `<path fill="#fff" fill-rule="evenodd" d="${d}"/>`;
}

/** Road-marking arrow pointing left (touch steer; mirrored in CSS for right). */
function markArrow(seed) {
  const r = rng(seed), W = 200, H = 200;
  const pts = [[18, 100], [104, 22], [104, 70], [184, 70], [184, 130], [104, 130], [104, 178]];
  const inside = (x, y) => (x > 104 ? y > 72 && y < 128 && x < 182 : Math.abs(y - 100) < (x - 20) * 0.88);
  return svg(W, H, worn(r, W, H, [roughen(r, pts, 9, 1.8)], 260, inside));
}

/** Road-marking block: a slanted, worn paint box (GAS / BRAKE / STUNT). */
function markBlock(seed) {
  const r = rng(seed), W = 300, H = 200, sk = 34;
  const pts = [[8 + sk, 8], [W - 8, 8], [W - 8 - sk, H - 8], [8, H - 8]];
  const inside = (x, y) => { const xl = 8 + sk * (1 - (y - 8) / (H - 16)); return y > 10 && y < H - 10 && x > xl + 2 && x < xl + W - 16 - sk - 2; };
  return svg(W, H, worn(r, W, H, [roughen(r, pts, 10, 2)], 420, inside));
}

/** Knobby dirt-tyre print tile (loading bar): two offset rows of slanted blocks. Repeats horizontally. */
function tread() {
  const W = 40, H = 40;
  const blk = (x, y, w, h) => `<polygon points="${f1(x + 3)},${f1(y)} ${f1(x + w + 3)},${f1(y)} ${f1(x + w)},${f1(y + h)} ${f1(x)},${f1(y + h)}"/>`;
  return svg(W, H, '<g fill="#fff">' + blk(2, 3, 14, 15) + blk(22, 3, 14, 15) + blk(12, 22, 14, 15) + blk(-8, 22, 14, 15) + blk(32, 22, 14, 15) + '</g>');
}

/** Paint dab (slider knob): a round blob with a soft rim and overspray. */
function knob(seed) {
  const r = rng(seed), S = 100, c = 50, n = noise1(r, 16);
  const pts = [];
  for (let i = 0; i < 48; i++) { const t = (i / 48) * Math.PI * 2, rr = 34 + n(i / 48) * 4; pts.push(`${f1(c + Math.cos(t) * rr)},${f1(c + Math.sin(t) * rr * 0.92)}`); }
  let s = `<g fill="#fff"><polygon points="${pts.join(' ')}"/>`;
  s += overspray(r, S, S, 500, (x, y) => { const d = Math.hypot(x - c, y - c) - 36; return d <= 0 ? 0 : d; });
  return svg(S, S, s + '</g>');
}

write('mark_arrow', markArrow(1101));
write('mark_block', markBlock(1201));
write('tread', tread());
write('knob', knob(1301));
for (let i = 1; i <= 3; i++) write(`stroke${i}`, brushStroke(100 + i * 17));
for (let i = 1; i <= 2; i++) write(`underline${i}`, underline(300 + i * 11));
for (let i = 1; i <= 2; i++) write(`tape${i}`, tape(500 + i * 7));
write('spray', sprayCircle(701));
write('streaks', streaks(801));
write('grain', grain(901));
for (let i = 1; i <= 3; i++) write(`dab${i}`, dab(950 + i * 5));
