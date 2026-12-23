import * as THREE from 'three';
import { buildTubes } from './tube';
import { useVariantDepth } from '../scene/depthMaterials';
import { OBST, type ObstacleSpec } from '../obstacles/kinds';
import type { Frame, Segment } from './path';
import { crossParts, LIP_H, LIP_TOP, LIP_W, splitVoid, type Track } from './TrackBuilder';
import type { LevelElements } from './elements';

/**
 * Danger dressing of a level (road & level design pass), all code-made and bright: the danger comes from the road's
 * shape and its exposed edges, the dressing makes them readable.
 * - Red / white curbs on the lips of bends, bridges and split paths (straights stay plain).
 * - Yellow / black hazard bands on exposed deck edges: both sides of narrow bridges, the inner edges of a split, across
 *   every jump's take-off edge and landing knuckle.
 * - Selective safety barriers: only on the outside of hard bends, a low wall of red chevron boards pointing the way
 *   (with a collider: it keeps you on the road). `gentle` levels (1–4) have them on every bend. Everywhere else the edge is open.
 * - Warning signs (yellow diamonds) ~60 m before every trap, formation, bridge, split, jump and hard bend.
 * - Painted arrows: the two lanes of a split, the line through a hard bend.
 * - Crumbling edges: crack decals where a bridge's lip has broken away; broken-road gaps get cracks at both edges.
 * - Trap danger zones: hazard outlines on the deck where a hammer swings, a bar spins or walls close.
 * - Recovery stretches: a dashed white centre line (calm, wide road).
 * Two draws: decals (polygon offset, no shadows) and upright parts (signs, posts, barrier boards; cast shadows), one
 * shared 1024×512 canvas atlas. Built once per level, merged.
 */
const AW = 1024, AH = 512;
type Rect = readonly [number, number, number, number];
const RECT = {
  white: [4, 4, 28, 28] as Rect,
  hazard: [32, 0, 288, 64] as Rect,
  chevron: [288, 0, 544, 64] as Rect,
  crack: [544, 0, 800, 128] as Rect,
  arrow: [800, 0, 928, 128] as Rect,
};
const ICONS = ['warn', 'cones', 'narrow', 'jump', 'split', 'hammer', 'spinner', 'crusher', 'turn', 'pusher', 'bridge', 'barrier', 'back'] as const;
export type SignIcon = typeof ICONS[number];
const iconRect = (k: SignIcon): Rect => { const i = ICONS.indexOf(k), x = (i % 8) * 128, y = 128 + Math.floor(i / 8) * 128; return [x, y, x + 128, y + 128]; };

const lin = (hex: number) => new THREE.Color(hex).convertSRGBToLinear();
const C = { white: lin(0xf6f6f2), red: lin(0xe0353d), grey: lin(0x8a9098), dark: lin(0x2f343b), paint: lin(0xffffff), line: lin(0xf2f2ee) };

// ---------------------------------------------------------------------------------------------------------------- atlas
function drawAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = AW; c.height = AH;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, AW, AH);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 32);
  // hazard stripes
  g.save(); g.beginPath(); g.rect(32, 0, 256, 64); g.clip();
  g.fillStyle = '#f5b800'; g.fillRect(32, 0, 256, 64);
  g.fillStyle = '#16181c';
  for (let x = 32 - 64; x < 288 + 64; x += 64) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 32, 64); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.fill(); }
  g.restore();
  // chevron board: red with white chevrons pointing right (+u)
  g.fillStyle = '#d92f38'; g.fillRect(288, 0, 256, 64);
  g.fillStyle = '#ffffff';
  for (let k = 0; k < 3; k++) {
    const x = 288 + 30 + k * 80;
    g.beginPath(); g.moveTo(x, 8); g.lineTo(x + 22, 8); g.lineTo(x + 46, 32); g.lineTo(x + 22, 56); g.lineTo(x, 56); g.lineTo(x + 24, 32); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(288, 60, 256, 4);
  // cracks (dark lines on transparent; alpha tested)
  g.strokeStyle = '#3a3a38'; g.lineCap = 'round'; g.lineJoin = 'round';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 7; k++) {
    let x = 548 + rnd() * 30, y = 10 + rnd() * 108, a = (rnd() - 0.5) * 0.8;
    g.lineWidth = 3 + rnd() * 3; g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 14; s++) { a += (rnd() - 0.5) * 1.1; x += Math.cos(a) * 16; y += Math.sin(a) * 9; y = Math.max(4, Math.min(124, y)); g.lineTo(Math.min(796, x), y); }
    g.stroke();
  }
  // painted arrow (points to −v = forward when mapped with t = 0 at the tip)
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(864, 6); g.lineTo(920, 60); g.lineTo(888, 60); g.lineTo(888, 122); g.lineTo(840, 122); g.lineTo(840, 60); g.lineTo(808, 60); g.closePath(); g.fill();
  // sign faces: yellow diamonds with a black border and a black glyph
  for (const k of ICONS) {
    const [x0, y0] = iconRect(k), cx = x0 + 64, cy = y0 + 64;
    g.save();
    g.beginPath(); g.moveTo(cx, y0 + 3); g.lineTo(x0 + 125, cy); g.lineTo(cx, y0 + 125); g.lineTo(x0 + 3, cy); g.closePath();
    g.fillStyle = k === 'back' ? '#9aa0a8' : '#16181c'; g.fill();
    if (k !== 'back') {
      g.beginPath(); g.moveTo(cx, y0 + 12); g.lineTo(x0 + 116, cy); g.lineTo(cx, y0 + 116); g.lineTo(x0 + 12, cy); g.closePath();
      g.fillStyle = '#ffc21a'; g.fill();
      g.fillStyle = '#16181c'; g.strokeStyle = '#16181c'; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
      glyph(g, k, cx, cy);
    }
    g.restore();
  }
  return c;
}

function glyph(g: CanvasRenderingContext2D, k: SignIcon, cx: number, cy: number): void {
  const P = (pts: number[][], fill = true) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(cx + x, cy + y) : g.moveTo(cx + x, cy + y))); if (fill) { g.closePath(); g.fill(); } else g.stroke(); };
  switch (k) {
    case 'warn': g.fillRect(cx - 5, cy - 30, 10, 38); g.beginPath(); g.arc(cx, cy + 22, 6, 0, 7); g.fill(); break;
    case 'cones': for (const dx of [-16, 16]) P([[dx - 11, 22], [dx + 11, 22], [dx + 2, -20], [dx - 2, -20]]); break;
    case 'narrow': P([[-22, 30], [-8, -4], [-8, -30]], false); P([[22, 30], [8, -4], [8, -30]], false); break;
    case 'jump': P([[-30, 24], [6, 24], [6, 6]]); P([[10, -4], [20, -18], [32, -10]], false); g.beginPath(); g.arc(cx - 2, cy - 14, 6, 0, 7); g.fill(); break;
    case 'split': P([[0, 30], [0, 2], [-18, -18]], false); P([[0, 2], [18, -18]], false); P([[-26, -14], [-14, -28], [-10, -12]]); P([[26, -14], [14, -28], [10, -12]]); break;
    case 'hammer': P([[0, -30], [14, 4]], false); g.beginPath(); g.arc(cx + 17, cy + 12, 12, 0, 7); g.fill(); P([[-20, -30], [20, -30]], false); break;
    case 'spinner': g.save(); g.translate(cx, cy); g.rotate(-0.5); g.fillRect(-30, -4, 60, 8); g.restore(); g.beginPath(); g.arc(cx, cy, 6, 0, 7); g.fill(); g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, 24, 0.6, 2.2); g.stroke(); break;
    case 'crusher': g.fillRect(cx - 32, cy - 20, 12, 40); g.fillRect(cx + 20, cy - 20, 12, 40); P([[-16, 0], [-6, -8], [-6, 8]]); P([[16, 0], [6, -8], [6, 8]]); break;
    case 'turn': P([[-14, -26], [6, 0], [-14, 26]], false); P([[4, -26], [24, 0], [4, 26]], false); break;
    case 'pusher': g.fillRect(cx - 30, cy - 18, 12, 36); P([[-12, 0], [10, -12], [10, 12]]); break;
    case 'bridge': P([[-30, 6], [30, 6]], false); P([[-30, 6], [-30, 24]], false); P([[30, 6], [30, 24]], false); P([[-18, -14], [-8, 0]], false); P([[18, -14], [8, 0]], false); break;
    case 'barrier': g.fillRect(cx - 26, cy - 6, 52, 18); g.fillStyle = '#ffc21a'; g.fillRect(cx - 14, cy - 6, 8, 18); g.fillRect(cx + 6, cy - 6, 8, 18); break;
    default: break;
  }
}

let atlasTex: THREE.CanvasTexture | null = null;
function atlas(): THREE.CanvasTexture {
  if (!atlasTex) {
    atlasTex = new THREE.CanvasTexture(drawAtlas());
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.anisotropy = 4;
  }
  return atlasTex;
}

// --------------------------------------------------------------------------------------------------------- mesh builder
const uvOf = (r: Rect, s: number, t: number): [number, number] => [(r[0] + (r[2] - r[0]) * s) / AW, 1 - (r[1] + (r[3] - r[1]) * t) / AH];

class Mesh {
  pos: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  /** Quad p0 p1 p2 p3 (around), uv corners per point (s, t in the rect), facing `n` (winding fixed to face it). */
  quad(p: THREE.Vector3[], r: Rect, st: [number, number][], c: THREE.Color, n: THREE.Vector3): void {
    const e1 = _a.subVectors(p[1], p[0]), e2 = _b.subVectors(p[2], p[0]);
    if (_c.crossVectors(e1, e2).lengthSq() < 1e-8) return;
    const flip = _c.dot(n) < 0;
    const base = this.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      this.pos.push(p[i].x, p[i].y, p[i].z);
      const [u, v] = uvOf(r, st[i][0], st[i][1]); this.uv.push(u, v);
      this.col.push(c.r, c.g, c.b);
    }
    if (flip) this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const at = (f: Frame, x: number, y: number) => f.pos.clone().addScaledVector(f.right, x).addScaledVector(f.up, y);
const FULL: [number, number][] = [[0, 1], [1, 1], [1, 0], [0, 0]];

/** Which side of the slab a lip point list belongs to. */
type P2 = [number, number];

export interface Decor { group: THREE.Group; triangles: number; signs: number; barriers: number; }

export function buildDecor(track: Track, el: LevelElements | null, gentle = false): Decor {
  const F = track.frames, segs = track.segments;
  const flat = new Mesh(), up = new Mesh();
  const colPos: number[] = [], colIdx: number[] = [];
  let signs = 0, barriers = 0;
  // frame ranges per segment
  const f0 = new Int32Array(segs.length).fill(-1), f1 = new Int32Array(segs.length).fill(-1);
  for (let i = 0; i < F.length; i++) { const s = F[i].seg; if (f0[s] < 0) f0[s] = i; f1[s] = i; }
  const segOf = (i: number) => segs[F[i].seg];
  const gapAt = (i: number) => track.gapFrames.has(i);

  /** Outer lip polylines (deck edge → lip top) for both sides at frame i. */
  const lips = (i: number): [P2[], P2[]] => {
    const seg = segOf(i), parts = crossParts(seg, F[i]);
    const n = 7; // LIP_N + 2
    const l = parts[0].slice(0, n).reverse();
    const last = parts[parts.length - 1];
    const r = last.slice(last.length - n);
    return [l, r];
  };

  // ---- curbs (red / white, 2 m) on the lips of bends, bridges, split paths and the sky ribbon
  const curbed = (s: Segment) => s.section !== 'none' && s.section !== 'halfpipe' && (Math.abs(s.turn ?? 0) > 0.2 || s.style === 'bridge' || s.style === 'split' || s.style === 'ribbon');
  for (let si = 0; si < segs.length; si++) {
    if (!curbed(segs[si]) || f0[si] < 0) continue;
    for (let i = Math.max(1, f0[si]); i < f1[si]; i++) {
      if (gapAt(i) || gapAt(i + 1)) continue;
      const A = F[i], B = F[i + 1], la = lips(i), lb = lips(i + 1);
      const col = Math.floor((A.s + B.s) / 4) % 2 ? C.white : C.red;
      for (let side = 0; side < 2; side++) {
        const pa = la[side], pb = lb[side];
        for (let c = 0; c < pa.length - 1; c++) {
          flat.quad([at(A, pa[c][0], pa[c][1]), at(B, pb[c][0], pb[c][1]), at(B, pb[c + 1][0], pb[c + 1][1]), at(A, pa[c + 1][0], pa[c + 1][1])],
            RECT.white, FULL, col, A.up);
        }
      }
    }
  }

  // ---- hazard bands along exposed deck edges (bridges, split inner edges), 1 m tiles, 0.4 m wide
  const band = (i0: number, i1: number, x: (f: Frame) => number, w: number) => {
    for (let i = i0; i + 2 <= i1; i += 2) {
      if (gapAt(i) || gapAt(i + 2)) continue;
      const A = F[i], B = F[i + 2], xa = x(A), xb = x(B);
      if (!isFinite(xa) || !isFinite(xb)) continue;
      flat.quad([at(A, xa, 0), at(B, xb, 0), at(B, xb + w, 0), at(A, xa + w, 0)], RECT.hazard, [[0, 1], [1, 1], [1, 0], [0, 0]], C.paint, A.up);
    }
  };
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    if (f0[si] < 0) continue;
    if (s.style === 'bridge') {
      band(f0[si], f1[si], (f) => f.width / 2 - 0.42, 0.4);
      band(f0[si], f1[si], (f) => -f.width / 2 + 0.02, 0.4);
    }
    if (s.split) {
      band(f0[si], f1[si], (f) => { const v = splitVoid(s, f.u) / 2; return v > 0.15 ? v + 0.02 : NaN; }, 0.4);
      band(f0[si], f1[si], (f) => { const v = splitVoid(s, f.u) / 2; return v > 0.15 ? -v - 0.42 : NaN; }, 0.4);
    }
  }

  // ---- take-off edges and landing knuckles: a hazard band across the deck; broken-road gaps also get cracks
  const across = (i: number, dir: 1 | -1, broken: boolean) => {
    const A = F[i], B = F[Math.max(0, Math.min(F.length - 1, i + dir))];
    const W = A.width / 2;
    for (let x = -W; x < W - 0.01; x += 1.4) {
      const x2 = Math.min(W, x + 1.4);
      flat.quad([at(A, x, 0), at(A, x2, 0), at(B, x2, 0), at(B, x, 0)], RECT.hazard, [[0, 1], [(x2 - x) / 1.4, 1], [(x2 - x) / 1.4, 0], [0, 0]], C.paint, A.up);
    }
    if (broken) {
      const C2 = F[Math.max(0, Math.min(F.length - 1, i + dir * 5))];
      for (let x = -W; x < W - 1; x += 2.6) {
        flat.quad([at(B, x, 0), at(B, x + 2.6, 0), at(C2, x + 2.6, 0), at(C2, x, 0)], RECT.crack, FULL, C.paint, A.up);
      }
    }
  };
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    if (s.section !== 'none' || f0[si] < 0) continue;
    const lip = segs[si - 1], land = segs[si + 1];
    if (lip && f0[si - 1] >= 0) across(f1[si - 1] - 1, -1, lip.style === 'broken');
    if (land && f0[si + 1] >= 0) across(f0[si + 1] + 1, 1, land.style === 'broken');
  }

  // ---- crumbling edges: crack decals where the lip has broken away
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    if (!s.crumble || f0[si] < 0) continue;
    for (let i = f0[si] + 2; i + 4 < f1[si]; i += 5) {
      const [l, r] = lips(i);
      for (const [pts, sd] of [[l, -1], [r, 1]] as [P2[], number][]) {
        const top = pts[pts.length - 1];
        if (Math.abs(top[1]) > 0.05) continue;          // lip still there
        const A = F[i], B = F[i + 4], W = A.width / 2;
        const xi = sd * (W - 1.3), xo = sd * W;
        flat.quad([at(A, Math.min(xi, xo), 0), at(A, Math.max(xi, xo), 0), at(B, Math.max(xi, xo), 0), at(B, Math.min(xi, xo), 0)], RECT.crack, FULL, C.paint, A.up);
      }
    }
  }

  // ---- recovery stretches: dashed centre line
  for (let si = 0; si < segs.length; si++) {
    if (segs[si].style !== 'recovery' || f0[si] < 0) continue;
    for (let i = f0[si] + 20; i + 4 < f1[si] - 10; i += 10) {
      const A = F[i], B = F[i + 4];
      flat.quad([at(A, -0.09, 0), at(B, -0.09, 0), at(B, 0.09, 0), at(A, 0.09, 0)], RECT.white, FULL, C.line, A.up);
    }
  }

  // ---- hard bends: chevron barrier boards on the outside (collider), painted arrows on the way in
  const hardBend = (s: Segment) => {
    const t = Math.abs(s.turn ?? 0);
    if (!t || s.section === 'none' || s.section === 'halfpipe') return false;
    const R = s.len / t;
    return (t >= 0.8 && R < 85) || (!!s.bank && t >= 0.7);
  };
  const arrow = (i: number, x: number, yaw: number, len = 2.6, wid = 1.7) => {
    const A = F[i];
    const fx = _a.copy(A.fwd).multiplyScalar(Math.cos(yaw)).addScaledVector(A.right, Math.sin(yaw)).clone();
    const rx = _b.copy(A.right).multiplyScalar(Math.cos(yaw)).addScaledVector(A.fwd, -Math.sin(yaw)).clone();
    const c = at(A, x, 0);
    const p = (a: number, b: number) => c.clone().addScaledVector(fx, a).addScaledVector(rx, b);
    flat.quad([p(-len / 2, -wid / 2), p(-len / 2, wid / 2), p(len / 2, wid / 2), p(len / 2, -wid / 2)], RECT.arrow, [[0, 1], [1, 1], [1, 0], [0, 0]], C.paint, A.up);
  };
  const softBend = (s: Segment) => gentle && Math.abs(s.turn ?? 0) >= 0.2 && !s.style && !s.split && s.section !== 'none' && s.section !== 'halfpipe';
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si], hard = hardBend(s);
    if (!(hard || softBend(s)) || f0[si] < 0) continue;
    barriers++;
    const outer = -Math.sign(s.turn!);
    const i0 = f0[si] + Math.round((f1[si] - f0[si]) * 0.06), i1 = f1[si] - Math.round((f1[si] - f0[si]) * 0.06);
    const yb = LIP_H + 0.12, yt = LIP_H + 1.0;
    const xOf = (f: Frame) => outer * (f.width / 2 + LIP_W + LIP_TOP * 0.5);
    for (let i = i0; i + 5 <= i1; i += 5) {
      const A = F[i], B = F[i + 5];
      const pa = [at(A, xOf(A), yb), at(B, xOf(B), yb), at(B, xOf(B), yt), at(A, xOf(A), yt)];
      const inward = _c.copy(A.right).multiplyScalar(-outer).clone();
      up.quad(pa, RECT.chevron, [[0, 1], [1, 1], [1, 0], [0, 0]], C.paint, inward);
      up.quad([pa[1], pa[0], pa[3], pa[2]], RECT.white, FULL, C.grey, inward.clone().negate());
      // collider: the board from the lip top up to its top edge
      const b0 = colPos.length / 3;
      for (const q of [at(A, xOf(A), LIP_H - 0.1), at(B, xOf(B), LIP_H - 0.1), at(B, xOf(B), yt), at(A, xOf(A), yt)]) colPos.push(q.x, q.y, q.z);
      colIdx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      // post
      post(up, A, xOf(A), LIP_H, yt + 0.06, 0.07);
    }
    if (!hard) continue;
    // painted arrows on the way in, pointing into the bend
    const ia = f0[si] - 24;
    if (ia > 0 && !gapAt(ia)) for (const x of [-2.2, 0, 2.2]) arrow(ia, x, Math.sign(s.turn!) * 0.45);
  }

  // ---- split paths: an arrow to each lane before the divider
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    if (!s.split || f0[si] < 0) continue;
    const ia = Math.max(f0[si] - 14, 1);
    arrow(ia, -1.8, -0.35); arrow(ia, 1.8, 0.35);
  }

  // ---- warning signs ~60 m before hazards
  const signAt = (i: number, icon: SignIcon, both = false) => {
    i = Math.max(2, Math.min(F.length - 3, i));
    while (i > 2 && (gapAt(i) || segOf(i).style === 'bridge' || segOf(i).style === 'ribbon' || segOf(i).style === 'tube' || segOf(i).split)) i -= 4;
    for (const sd of both ? [-1, 1] : [1]) { sign(up, F[i], sd, icon); signs++; }
  };
  const iconFor = (s: Segment): SignIcon | null => {
    const t = s.trap?.split('+')[0];
    if (t === 'hammer' || t === 'spinner' || t === 'crusher' || t === 'pusher') return t;
    if (s.split) return 'split';
    if (s.style === 'bridge' && /_in$/.test(s.name)) return 'bridge';
    if (s.style === 'ribbon' && /_in$/.test(s.name)) return 'narrow';
    if (s.style === 'drop' && /_s1_ramp$/.test(s.name)) return 'jump';
    switch (s.formation) {
      case 'slalom': case 'curveCones': return 'cones';
      case 'narrow': return 'narrow';
      case 'blocked': case 'chicane': case 'alternating': case 'wall': case 'crates': return 'barrier';
      case 'jumpOver': case 'ringKicker': return 'jump';
      default: break;
    }
    return null;
  };
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    if (f0[si] < 0) continue;
    const icon = iconFor(s);
    if (icon) { signAt(f0[si] - 120, icon, !!s.trap); continue; }
    if (/_run$/.test(s.name) && segs[si + 2]?.section === 'none') signAt(f1[si] + 10 - 120, 'jump');
    else if (hardBend(s)) signAt(f0[si] - 110, 'turn');
  }

  // ---- trap danger zones: hazard outlines on the deck
  const outline = (A: Frame, x0: number, x1: number, z0: number, z1: number, w = 0.28) => {
    const p = (x: number, z: number) => at(A, x, 0).addScaledVector(A.fwd, z);
    const bandQ = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, len: number) =>
      flat.quad([a, b, c, d], RECT.hazard, [[0, 1], [len / 1.2, 1], [len / 1.2, 0], [0, 0]], C.paint, A.up);
    bandQ(p(x0, z0), p(x1, z0), p(x1, z0 + w), p(x0, z0 + w), x1 - x0);
    bandQ(p(x0, z1 - w), p(x1, z1 - w), p(x1, z1), p(x0, z1), x1 - x0);
    bandQ(p(x0, z0 + w), p(x0 + w, z0 + w), p(x0 + w, z1 - w), p(x0, z1 - w), z1 - z0);
    bandQ(p(x1 - w, z0 + w), p(x1, z0 + w), p(x1, z1 - w), p(x1 - w, z1 - w), z1 - z0);
  };
  const ring = (A: Frame, cx: number, R: number, w = 0.28) => {
    const n = 28;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      const p = (a: number, r: number) => at(A, cx + Math.cos(a) * r, 0).addScaledVector(A.fwd, Math.sin(a) * r);
      flat.quad([p(a0, R - w), p(a1, R - w), p(a1, R), p(a0, R)], RECT.hazard, [[0, 1], [1, 1], [1, 0], [0, 0]], C.paint, A.up);
    }
  };
  const done = new Set<string>();
  for (const o of el?.obstacles ?? []) {
    const A = F[o.frame];
    if (!A) continue;
    const W = o.width / 2 - 0.05;
    switch (o.kind) {
      case 'hammer': outline(A, -W, W, -OBST.hammer.headHalf - 0.5, OBST.hammer.headHalf + 0.5); break;
      case 'spinner': ring(A, o.x, o.width / 2 - OBST.spinner.edge + 0.2); break;
      case 'crusher': {
        const key = o.frame + 'c';
        if (done.has(key)) break;
        done.add(key);
        const hz = OBST.crusher.depth / 2 + 0.3, h = W - OBST.crusher.housing;
        outline(A, -h, h, -hz, hz);
        break;
      }
      case 'pusher': {
        const P = OBST.pusher, a = W - P.housing - P.plate, b = a - P.stroke * o.width - 0.2, hz = P.depth / 2 + 0.3;
        outline(A, o.side > 0 ? b : -a, o.side > 0 ? a : -b, -hz, hz);
        break;
      }
      default: break;
    }
  }

  // ---- meshes + barrier collider
  const group = new THREE.Group();
  group.name = 'decor';
  let triangles = 0;
  const gFlat = flat.geometry(), gUp = up.geometry();
  if (gFlat) {
    const m = new THREE.Mesh(gFlat, decalMaterial());
    m.name = 'decor_decals'; m.receiveShadow = true; m.renderOrder = 1;
    group.add(m); triangles += gFlat.index!.count / 3;
  }
  if (gUp) {
    const m = new THREE.Mesh(gUp, propMaterial());
    m.name = 'decor_props'; m.castShadow = true; m.receiveShadow = true;
    useVariantDepth(m);
    group.add(m); triangles += gUp.index!.count / 3;
  }
  const tb = buildTubes(track);
  if (tb) { group.add(tb.group); triangles += tb.triangles; }
  if (colIdx.length) track.addCollider(new Float32Array(colPos), new Uint32Array(colIdx), 0.35);
  track.group.add(group);
  return { group, triangles, signs, barriers };
}

/** A post (square, dark) from y0 to y1 at lateral x on frame f. */
function post(m: Mesh, f: Frame, x: number, y0: number, y1: number, r: number): void {
  const c0 = at(f, x, y0), c1 = at(f, x, y1);
  const ax = [f.right, f.fwd, f.right.clone().negate(), f.fwd.clone().negate()];
  for (let k = 0; k < 4; k++) {
    const a = ax[k], b = ax[(k + 1) % 4];
    const p = (c: THREE.Vector3, s: number) => c.clone().addScaledVector(a, r).addScaledVector(b, s * r);
    m.quad([p(c0, -1), p(c0, 1), p(c1, 1), p(c1, -1)], RECT.white, FULL, C.dark, a);
  }
}

/** A warning sign standing on the lip top on side `sd`, facing oncoming riders (turned a little toward the road). */
function sign(m: Mesh, f: Frame, sd: number, icon: SignIcon): void {
  const x = sd * (f.width / 2 + LIP_W + LIP_TOP * 0.3), y0 = LIP_H, h = 1.85, S = 1.05;
  post(m, f, x, y0, y0 + h, 0.05);
  const face = f.fwd.clone().negate().addScaledVector(f.right, -sd * 0.3).normalize();   // toward the rider, toed in
  const across = new THREE.Vector3().crossVectors(f.up, face).normalize();
  const c = at(f, x, y0 + h).addScaledVector(face, 0.07);
  const p = (a: number, b: number) => c.clone().addScaledVector(across, a).addScaledVector(f.up, b);
  const q = [p(-S / 2, -S / 2), p(S / 2, -S / 2), p(S / 2, S / 2), p(-S / 2, S / 2)];
  m.quad(q, iconRect(icon), [[1, 1], [0, 1], [0, 0], [1, 0]], C.paint, face);
  const back = c.clone().addScaledVector(face, -0.04);
  const pb = (a: number, b: number) => back.clone().addScaledVector(across, a).addScaledVector(f.up, b);
  m.quad([pb(-S / 2, -S / 2), pb(S / 2, -S / 2), pb(S / 2, S / 2), pb(-S / 2, S / 2)], iconRect('back'), [[1, 1], [0, 1], [0, 0], [1, 0]], C.paint, face.clone().negate());
}

let decalMat: THREE.MeshStandardMaterial | null = null, propMat: THREE.MeshStandardMaterial | null = null;
function decalMaterial(): THREE.MeshStandardMaterial {
  if (!decalMat) {
    decalMat = new THREE.MeshStandardMaterial({
      map: atlas(), vertexColors: true, roughness: 0.75, metalness: 0, alphaTest: 0.5,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    decalMat.name = 'decor_decals';
  }
  return decalMat;
}
function propMaterial(): THREE.MeshStandardMaterial {
  if (!propMat) {
    propMat = new THREE.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: 0.6, metalness: 0.05, alphaTest: 0.5, side: THREE.FrontSide });
    propMat.name = 'decor_props';
  }
  return propMat;
}

export type { ObstacleSpec };
