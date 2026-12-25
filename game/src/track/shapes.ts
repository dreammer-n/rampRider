import { loopShape, slopeProfile, smooth, type Segment } from './path';
import { A_LAT, G } from './rideModel';

/**
 * Road shapes of the short levels (2026-12-24). Each is a short list of path segments, sized for the speed `v` (m/s) the
 * bike is predicted to arrive with, so the wheels stay down wherever they should. Widths are final (no later scaling).
 * One U-dip and one helix serve every place that needs one. Jumps come from pieces.ts (compose.ts fits their landings).
 */
/** Long bends are sized for at most this speed (m/s): faster arrivals brake into them, and the shapes stay compact. */
const HOLD = 36;
const deg = Math.PI / 180, TAU = Math.PI * 2;
const seg = (name: string, len: number, width: number, extra: Partial<Segment> = {}): Segment => ({ name, len, width, ...extra });

/** Radius a bend needs at speed v with `bank` degrees, asking for `use` of the grip. Peak curvature is 1/((1 − ease) R). */
export function bendRadius(v: number, bankDeg = 0, use = 0.8, ease = 0.15): number {
  const b = bankDeg * deg;
  return (v * v) / (use * (A_LAT / Math.cos(b) + G * Math.tan(b)) * (1 - ease));
}

/** One bend; R is raised to what the speed needs. */
export function bend(name: string, turnDeg: number, R: number, width: number, bankDeg: number, v: number, extra: Partial<Segment> = {}): Segment {
  const e = extra.ease ?? 0.15, r = Math.max(R, bendRadius(v, bankDeg, 0.8, e));
  return seg(name, r * Math.abs(turnDeg) * deg, width, { turn: turnDeg * deg, bank: bankDeg * deg, berm: 2, ...extra });
}

/** Rolling waves: `n` humps `amp` m high. `light` = how weightless the crests feel (g; above 1 the wheels leave the road). */
export function waves(name: string, amp: number, n: number, v: number, width: number, light = 0.7): Segment[] {
  const vv = Math.max(18, v), L = TAU * Math.sqrt(((amp / 2) * vv * vv) / (light * G));
  return [seg(name, L * n, width, { berm: 1.6, height: (u) => (amp / 2) * (1 - Math.cos(TAU * u * n)) })];
}

/** Two opposite bends with a short straight between. */
export function sCurve(name: string, turnDeg: number, R: number, v: number, width: number, bankDeg = 10): Segment[] {
  return [bend(name + '_a', turnDeg, R, width, bankDeg, v), seg(name + '_m', 10, width), bend(name + '_b', -turnDeg, R, width, bankDeg, v)];
}

/** U-dip: the road drops over a planted crest into a round bottom and comes straight back up (roads 3 and 8 of the sheet). */
export function uDip(name: string, depth: number, v: number, width: number): Segment[] {
  const vv = Math.max(18, v), vb = Math.sqrt(vv * vv + 2 * G * depth);
  const kT = (0.85 * G) / (vv * vv), kB = Math.min(0.045, (2.6 * G) / (vb * vb));
  const slope = Math.min(0.75, 0.97 * Math.sqrt((2 * depth) / (1 / kT + 1 / kB)));
  const P = slopeProfile(depth, slope, kT, kB);
  // the way out is rounder at the top than the way in: riders who come out fast stay on the road
  const kO = kT * 0.62, U = slopeProfile(depth, Math.min(0.75, 0.97 * Math.sqrt((2 * depth) / (1 / kO + 1 / kB))), kO, kB);
  return [
    seg(name + '_down', P.len, width, { berm: 3, height: P.height }),
    seg(name + '_up', U.len, width, { berm: 3, height: (u) => U.height(1 - u) + depth }),
  ];
}

/** Vertical loop. Way in and way out pass each other near the bottom, after 16 % and 84 % of the loop: there they lie one road,
 * two rows of edge blocks and a gap apart (`side` = where the exit goes). */
export function loop(name: string, side: 1 | -1, width: number, rTop = 7.5, rBottom = 25): Segment[] {
  const L = loopShape(rBottom, rTop, (side * (width + 4)) / 0.68);
  return [
    seg(name + '_in', 14, width, { taper: 10 }),
    seg(name, L.len, width, { loop: L, camFollow: 1, stick: 9 }),
    seg(name + '_out', 14, width),
  ];
}

/** Banked zigzag: `n` round corners of `turnDeg`, alternating, with short straights between. */
export function zigzag(name: string, n: number, turnDeg: number, v: number, width: number, bankDeg = 24, straightLen = 16, dir = 1): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) {
    // half a corner at both ends, so the road leaves in the direction it came
    const t = (i === 0 || i === n - 1 ? 0.5 : 1) * turnDeg * dir * (i % 2 ? -1 : 1);
    out.push(bend(`${name}_${i + 1}`, t, 24, width, bankDeg, Math.min(v, HOLD), { ease: 0.25 }));
    if (i < n - 1) out.push(seg(`${name}_s${i + 1}`, straightLen, width));
  }
  return out;
}

/** Angular road: long straights and tight, strongly banked round corners (the sheet's sharp corners, made rideable). */
export const angular = (name: string, n: number, turnDeg: number, v: number, width: number, bankDeg = 22, dir = 1): Segment[] => zigzag(name, n, turnDeg, Math.min(v, HOLD), width, bankDeg, 40, dir);

/** Helix: `turns` full turns, `rise` m per turn (− = down). Shared by the helix down, the spiral climb and the corkscrew. */
export function helix(name: string, turns: number, rise: number, dir: 1 | -1, v: number, width: number, bankDeg = 34, R = 26): Segment[] {
  const total = turns * 360, r = Math.max(R, bendRadius(Math.min(HOLD, rise > 0 ? v * 0.85 : v), bankDeg, 0.85, 0.08)), len = r * total * deg, H = rise * turns;
  // level at both ends, an even slope between
  const e = 0.12, h = (u: number) => { const x = Math.min(Math.max(u, 0), 1), a = 1 / (1 - e); return x < e ? (a * x * x) / (2 * e) : x > 1 - e ? 1 - (a * (1 - x) ** 2) / (2 * e) : a * (x - e / 2); };
  return [seg(name, len, width, { turn: total * dir * deg, bank: bankDeg * deg, ease: 0.08, height: (u) => H * h(u), fallBelow: Math.min(7, Math.abs(rise) * 0.55), camFollow: 0.25, stick: 5, berm: 2 })];
}

/** Wall ride: the bend tips over until the road is a wall (`bankDeg` at the middle); speed holds you on it. */
export function wallRide(name: string, turnDeg: number, bankDeg: number, v: number, width: number, R = 34): Segment[] {
  const e = 0.35, k = Math.tan(bankDeg * deg) * G * 1.0, r = Math.max(R, (v * v) / (k * (1 - e)));
  return [seg(name, r * Math.abs(turnDeg) * deg, width, { turn: turnDeg * deg, bank: bankDeg * deg, ease: e, camFollow: 0.55, stick: 8, fallBelow: 14, berm: 2 })];
}

/** Twisted bridge: a narrow straight road that rolls left and right as it goes. */
export function twisted(name: string, len: number, rollDeg: number, waves: number, width: number, approach: number): Segment[] {
  return [
    seg(name + '_in', 18, width, { taper: 16 }),
    seg(name, len, width, { roll: (u) => rollDeg * deg * Math.sin(TAU * waves * u) * smooth(u / 0.12) * smooth((1 - u) / 0.12), camFollow: 0.35, hazard: false, fallBelow: 14 }),
    seg(name + '_out', 18, approach, { taper: 16 }),
  ];
}

/** Roller-coaster: a big climb, a big drop, then smaller and smaller humps. Every crest is planted at the speed up there. */
export function coaster(name: string, humps: number[], v: number, width: number): Segment[] {
  const out: Segment[] = [];
  let vv = Math.max(20, v);
  humps.forEach((h, i) => {
    const top = Math.sqrt(Math.max(150, vv * vv - 2 * G * h * 0.8));   // the engine makes up part of the climb
    const L = TAU * Math.sqrt(((h / 2) * top * top) / (0.8 * G));
    out.push(seg(`${name}_${i + 1}`, Math.max(L, h * 4.2), width, { berm: 1.6, height: (u) => (h / 2) * (1 - Math.cos(TAU * u)) }));
    vv = Math.min(38, vv + 1);
  });
  return out;
}

/** Extreme descent: `n` steep falls of `drop` m with a short shelf between: down, breathe, down. */
export function descent(name: string, n: number, drop: number, v: number, width: number, slope = 0.62): Segment[] {
  const out: Segment[] = [];
  let vv = Math.max(18, v);
  for (let i = 0; i < n; i++) {
    const vb = Math.sqrt(vv * vv + 2 * G * drop * 0.7), kT = (0.9 * G) / (vv * vv), kB = Math.min(0.03, (2.2 * G) / (vb * vb));
    const s = Math.min(slope, 0.97 * Math.sqrt((2 * drop) / (1 / kT + 1 / kB)));
    const P = slopeProfile(drop, s, kT, kB);
    out.push(seg(`${name}_${i + 1}`, P.len, width, { berm: 1.6, height: P.height }));
    if (i < n - 1) out.push(seg(`${name}_shelf${i + 1}`, 14, width));
    vv = Math.min(50, vb * 1.04);
  }
  return out;
}

/** Split road: two lanes of `lane` m around an open middle of `gap` m. */
export function split(name: string, lane: number, gap: number, len: number, width: number): Segment[] {
  const W = 2 * lane + gap;
  return [seg(name + '_in', 34, W, { taper: 24, fork: true }), seg(name, len, W, { split: gap, style: 'split' }), seg(name + '_out', 28, width, { taper: 24 })];
}

/** Intertwined road: a big turn that dives under itself, then the opposite one: the two rings cross like a pretzel. */
export function intertwined(name: string, drop: number, v: number, width: number, bankDeg = 34): Segment[] {
  const T = 300, r = Math.max(30, bendRadius(Math.min(v, HOLD), bankDeg, 0.85, 0.12)), L = r * T * deg;
  const ring = (n: string, d: number): Segment => seg(n, L, width, { turn: d * T * deg, bank: bankDeg * deg, ease: 0.12, height: (u) => -drop * smooth(u), fallBelow: Math.min(7, drop * 0.55), camFollow: 0.25, stick: 5, berm: 2 });
  return [ring(name + '_a', 1), seg(name + '_m', 30, width), ring(name + '_b', -1)];
}

/** Closed pipe: a flat road strip `floor` m wide with round walls (TrackBuilder), straight or bent, optionally dipping. */
export function pipe(name: string, len: number, turnDeg: number, dip: number, floor: number, width: number): Segment[] {
  const T = (n: string, l: number, extra: Partial<Segment> = {}): Segment => seg(n, l, floor, { section: 'halfpipe', style: 'pipe', fallBelow: 14, ...extra });
  const h = (d: number) => (d ? { height: (u: number) => -d * smooth(u) } : {});
  const body = turnDeg
    ? [T(name, len / 2, { turn: turnDeg * deg, ease: 0.25, ...h(dip) }), T(name + '_2', len / 2, { turn: -turnDeg * deg, ease: 0.25, ...h(-dip) })]
    : [T(name, len)];
  return [seg(name + '_in', 24, floor, { taper: 18 }), ...body, seg(name + '_out', 24, width, { taper: 18 })];
}

/** Floating platforms: `n` separate decks with gaps; each lies `step` m lower, so any normal speed carries across. */
export function platforms(name: string, n: number, len: number, gap: number, step: number, width: number): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) {
    out.push(seg(`${name}_gap${i + 1}`, gap, width, { section: 'none' }));
    out.push(seg(`${name}_${i + 1}`, len, width, { startDrop: step, fallBelow: 10 }));
  }
  return out;
}

/** Moving decks: `n` stretches of `len` m carried by machines ('rocker', 'tilter' decks or 'tile' fields), `gap` m apart. */
export function movingDecks(name: string, n: number, len: number, gap: number, step: number, width: number): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) {
    if (gap > 0) out.push(seg(`${name}_gap${i + 1}`, gap, width, { section: 'none' }));
    out.push(seg(`${name}_${i + 1}`, len, width, { section: 'none', deck: true, startDrop: step, fallBelow: 9, camFollow: 0 }));
  }
  if (gap > 0) out.push(seg(`${name}_gapEnd`, gap, width, { section: 'none' }));
  return out;
}
