import { slopeProfile, smooth, type Segment } from './path';
import { A_LAT, G, flight, flightAt, flightDownTo, flightHits } from './rideModel';

/**
 * Track piece kit (GAME_DESIGN "Track piece kit"): each piece is a short list of path segments. Jumps come in two
 * halves: the run-up (runway + lip) and the landing, which is fitted to the predicted lip speed (fitLanding).
 * Loops, wall rides and quarter-pipes are not in the kit yet (decisions log, M3).
 */
const deg = Math.PI / 180;

export type PieceType =
  | 'straight' | 'curve' | 'banked' | 'sbend' | 'kicker' | 'climb' | 'drop'
  | 'gap' | 'stepUp' | 'stepDown' | 'mega' | 'halfpipe' | 'obstacles'
  // road & level design pass: rolling hills, a dip, narrow elevated bridges, split paths, wide recovery stretches
  | 'hills' | 'dip' | 'bridge' | 'split' | 'recovery'
  // sky ribbon (a narrow road winding over a crest) and the honeycomb tube
  | 'ribbon' | 'tube'
  // sky drop: a staircase of broken road falling through the sky (steep downhill ramp → open air → lower landing, ×2–4)
  | 'skydrop';

/** A piece request (level config `opening` / `finale`, or rolled by the generator). Unset values are rolled. */
export interface PieceSpec {
  type: PieceType;
  size?: number;      // gap: gap length (m); stepUp / stepDown / climb / drop / mega: height (m); kicker: ramp height
  turn?: number;      // curves: degrees, + = right
  radius?: number;    // curves (m)
  len?: number;       // straights (m)
  width?: number;     // road width (m)
  rails?: boolean;
  // encounter planner (sequences.ts): what this piece is for and what goes on it
  role?: string;      // approach | warning | escalation | danger | payoff | recovery
  formation?: string; // obstacle formation (elements.ts)
  trap?: string;      // moving trap(s), '+' joins two
  boost?: boolean;    // gap: a full-width boost pad near the end of a long run-up (the jump is fitted with it)
  style?: 'broken';   // gap: broken road look (jagged edges, no ramp paint)
  crumble?: number;   // bridge: share of broken-away edge lips
  taper?: number;     // m over which the width eases in
  checkpoint?: boolean; // opening pieces: a checkpoint right before this one (on top of the planned ones)
}

export const straight = (name: string, len: number, width: number, extra: Partial<Segment> = {}): Segment =>
  ({ name, len, width, ...extra });

export function curve(name: string, turnDeg: number, radius: number, width: number, bankDeg = 0): Segment {
  return { name, len: radius * Math.abs(turnDeg) * deg, turn: turnDeg * deg, bank: bankDeg * deg, width };
}

export function sbend(name: string, turnDeg: number, radius: number, width: number): Segment[] {
  return [curve(name + '_a', turnDeg, radius, width), straight(name + '_m', 12, width), curve(name + '_b', -turnDeg, radius, width)];
}

export function kicker(name: string, height: number, width: number): Segment {
  // length 7 × height: the ramp ends at 16° (steeper kickers threw the bike ~35° nose-high onto the flat road)
  return { name, len: 36, width, kicker: { at: 0.35, length: 7 * height, height, width: Math.min(width - 3, 5) } };
}

/** Smooth rise of `h` metres, steepest grade ≈ 0.2. */
export function climb(name: string, h: number, width: number): Segment {
  const len = Math.max(40, h * 7.5); // steepest grade ≈ 0.2
  return { name, len, width, height: (u) => h * smooth(u) };
}

/** Drop-in of `h` metres; the crest stays planted at the expected speed (v²·k < 0.6 g). */
export function drop(name: string, h: number, vCrest: number, width: number): Segment {
  const v = Math.max(18, vCrest);
  const P = slopeProfile(h, 0.45, (0.6 * G) / (v * v), 0.02);
  return { name, len: P.len, width, height: P.height };
}

export interface Lip { segs: Segment[]; angle: number; }

/** Runway + launch lip (quadratic, ends at `angleDeg`). */
export function lip(name: string, angleDeg: number, width: number, runway = 24): Lip {
  const g = Math.tan(angleDeg * deg), L = Math.max(8, Math.min(14, 0.6 * angleDeg));
  return {
    angle: angleDeg * deg,
    segs: [straight(name + '_run', runway, width), { name: name + '_lip', len: L, width, height: (u) => (g * L * u * u) / 2 }],
  };
}

/** Mega ramp: lip angle and how far below the lip the landing knuckle sits (≈ 2.4 s of air: room for a flip). */
// the drop-in sets the lip speed (hard to arrive slow), so the knuckle is placed for a 92 % rider, not 85 %
export const MEGA = { lipDeg: 26, lipLen: 20, landDrop: 6, slowFrac: 0.92 };

/**
 * Mega ramp run-up: climb, deck, drop-in and a steep lip (the landing is fitted afterwards, MEGA.landDrop below).
 * `vDeck` (m/s): the predicted speed over the deck. The drop's crest is shaped for it (v²·k ≤ 0.6 g: the bike stays
 * planted instead of launching off the top of the drop and landing nose-first on the slope) and so is its bottom
 * (≤ 2.5 g); the slope eases off (from 0.5) when the two gentle transitions need more of the drop height.
 */
export function megaRunup(name: string, h: number, width: number, vDeck = 0): Lip {
  const H = h + 8, v = Math.max(18, vDeck * 1.05), vBot = Math.sqrt(v * v + 2 * G * H);
  const kTop = Math.min(0.012, (0.6 * G) / (v * v)), kBot = Math.min(0.02, (2.5 * G) / (vBot * vBot));
  const slope = Math.min(0.5, 0.98 * Math.sqrt((2 * H) / (1 / kTop + 1 / kBot)));
  const DROP = slopeProfile(H, slope, kTop, kBot);
  // a long lip keeps the transition at v²·k ≈ 1.8 g at ~29 m/s
  const g = Math.tan(MEGA.lipDeg * deg), L = MEGA.lipLen;
  return {
    angle: MEGA.lipDeg * deg,
    segs: [
      straight(name + '_approach', 30, width),
      { name: name + '_climb', len: Math.max(70, h * 6.5), width, height: (u) => h * smooth(u) },
      straight(name + '_deck', 12, width, { checkpoint: true, spawnSpeed: vDeck > 0 ? vDeck * 0.95 : undefined }),
      { name: name + '_drop', len: DROP.len, width, height: DROP.height },
      { name: name + '_lip', len: L, width, height: (u) => (g * L * u * u) / 2 },
    ],
  };
}

export type JumpKind = 'gap' | 'stepUp' | 'stepDown';

export interface Landing { segs: Segment[]; gap: number; knuckle: number; landGrade: number; mismatchDeg: number; fastDeg?: number; ok: boolean; }

/**
 * Gap + landing fitted to the flight from the lip at the predicted speed vLip (gap jumps and step-downs):
 * - the knuckle (landing top, `drop` m below the lip: 0.5 for gaps, the step height for step-downs) sits where a
 *   rider at 85 % of vLip comes back down to knuckle height, so slower riders still make it;
 * - the landing face is straight (no crest: the bike stays down) at the slope that gives the nominal rider the
 *   smallest touchdown angle; it continues past where a 112 % rider lands,
 *   then eases out with bounded curvature (v²·k < 1.1 g, like the drop-in bottoms).
 * A short gap at a high speed can't be landed this way (the bike is still near the top of its arc at the knuckle):
 * the gap length follows from the speed and the lip angle; lipAngleForGap() picks the angle for a wanted gap.
 */
export function fitLanding(name: string, vLip: number, angle: number, kind: JumpKind, size: number, width: number, maxGrade = 0.6, slowFrac = 0.85, easeG = 1.1, outLen = 25): Landing {
  if (kind === 'stepUp') return fitStepUp(name, vLip, angle, size, width);
  const nom = flight(vLip, angle), slow = flight(vLip * slowFrac, angle), fast = flight(vLip * 1.12, angle);
  let ok = true;
  const yK = kind === 'stepDown' ? -size : -0.5;
  let Lg = flightDownTo(slow, yK + 0.3);
  if (!(Lg > 4)) { Lg = 4; ok = false; }
  // face slope: the one with the smallest nominal touchdown angle (scan from 5 % to 60 % grade). Passing the knuckle
  // h m higher than the 85 % rider steepens the nominal flight by ~√(2gh)/v before it meets any straight face from
  // the knuckle, so ~10–16° is the floor here (~6–7 m/s into the face: well inside the bike's limits)
  const mis = (sl: number, f = nom) => {
    const x = flightHits(f, (q) => yK + sl * (q - Lg), Lg + 0.2);
    return x > Lg ? Math.atan(-flightAt(f, x).slope) - Math.atan(-sl) : Infinity;
  };
  let sL = -0.05, best = Infinity;
  for (let sl = -0.05; sl > -maxGrade; sl -= 0.01) { const m2 = mis(sl); if (m2 < best) { best = m2; sL = sl; } }
  const xc = flightHits(nom, (q) => yK + sL * (q - Lg), Lg + 0.2);
  const line = (x: number) => yK + sL * (x - Lg);
  let xf = flightHits(fast, line, Lg + 0.2);
  if (!(xf > Lg)) { xf = Lg + 25; ok = false; }
  const xs = xf + 10;                          // end of the straight part
  const g0 = -sL;
  const vLand2 = (vLip * 1.12) ** 2 - 2 * G * line(xf);
  const k = Math.min(0.03, (easeG * G) / vLand2);
  const Le = g0 / k;
  const surf = (x: number) => {
    if (x <= xs) return line(x);
    const t = Math.min(Le, x - xs);
    return line(xs) - (g0 * t - (k * t * t) / 2);
  };
  const L = xs + Le - Lg;
  const mismatchDeg = xc > Lg ? (Math.atan(-flightAt(nom, xc).slope) - Math.atan(-sL)) / deg : NaN;
  const fastDeg = mis(sL, fast) / deg;
  return {
    gap: Lg, knuckle: yK, landGrade: g0, mismatchDeg, fastDeg, ok,
    segs: [
      { name: name + '_gap', len: Lg, section: 'none' },
      { name: name + '_land', len: L, width: width + 2, startDrop: -yK, height: (u) => surf(Lg + u * L) - yK },
      straight(name + '_out', outLen, width),
    ],
  };
}

/** Lip angle (degrees, 7–24) for which a rider at 85 % of vLip lands `gap` m out (knuckle 0.5 m below the lip). */
export function lipAngleForGap(vLip: number, gap: number): number {
  let lo = 7, hi = 24;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    const x = flightDownTo(flight(vLip * 0.85, mid * deg), -0.2);
    if (x > gap) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Step-up: a deck `size` m above the lip. Its edge sits where a rider at 85 % of vLip comes down to deck height
 * (+0.3 m), so slower riders hit the face; the deck runs downhill (grade 0.22, softer touchdowns) past where a 112 % rider lands,
 * then levels out.
 */
function fitStepUp(name: string, vLip: number, angle: number, size: number, width: number): Landing {
  const slow = flight(vLip * 0.85, angle), nom = flight(vLip, angle), fast = flight(vLip * 1.12, angle);
  let ok = true;
  let apex = -Infinity; for (let i = 0; i < slow.n; i++) apex = Math.max(apex, slow.y[i]);
  if (apex < size + 0.8) { size = Math.max(0.5, apex - 0.8); ok = false; }
  const Lg = flightDownTo(slow, size + 0.3);
  const gd = 0.22, k = 0.02;
  const deck = (x: number) => size - gd * (x - Lg);
  let xf = flightHits(fast, deck, Lg);
  if (!(xf > Lg)) xf = Lg + 25;
  const xn = flightHits(nom, deck, Lg);
  const xs = xf + 10, Le = gd / k;
  const surf = (x: number) => (x <= xs ? deck(x) : deck(xs) - (gd * Math.min(Le, x - xs) - (k * Math.min(Le, x - xs) ** 2) / 2));
  const sl = flightAt(nom, xn > Lg ? xn : xf).slope;
  const mismatchDeg = (Math.atan(-sl) - Math.atan(gd)) / deg;
  const L = xs + Le - Lg;
  return {
    gap: Lg, knuckle: size, landGrade: gd, mismatchDeg, ok,
    segs: [
      { name: name + '_gap', len: Lg, section: 'none' },
      { name: name + '_land', len: L, width: width + 2, startDrop: -size, height: (u) => surf(Lg + u * L) - size },
      straight(name + '_out', 25, width),
    ],
  };
}

/**
 * Rolling hills: `n` humps of `amp` m. The wavelength keeps the crest curvature at v²·k ≤ 0.7 g for the predicted
 * speed, so the bike stays planted (a light, floaty feel over each crest, no surprise air).
 */
export function hills(name: string, amp: number, n: number, v: number, width: number): Segment {
  const vv = Math.max(18, v), L = 2 * Math.PI * Math.sqrt((amp / 2) * vv * vv / (0.7 * G));
  return { name, len: L * n, width, height: (u) => (amp / 2) * (1 - Math.cos(2 * Math.PI * u * n)) };
}

/** A dip: down `depth` m and back up (crests at both ends at v²·k ≤ 0.7 g). */
export function dip(name: string, depth: number, v: number, width: number): Segment {
  const vv = Math.max(18, v), L = 2 * Math.PI * Math.sqrt((depth / 2) * vv * vv / (0.7 * G));
  return { name, len: L, width, height: (u) => -(depth / 2) * (1 - Math.cos(2 * Math.PI * u)) };
}

/**
 * Narrow elevated bridge: the road tapers over 22 m to `narrow` m (a thin slab: the drops on both sides are plain to
 * see), optionally with a gentle bend, then tapers back out over 22 m.
 */
export function bridge(name: string, narrow: number, len: number, width: number, turnDeg = 0, radius = 90, crumble = 0): Segment[] {
  const body: Segment = turnDeg
    ? { ...curve(name, turnDeg, radius, narrow), taper: 22, style: 'bridge', crumble }
    : { name, len, width: narrow, taper: 22, style: 'bridge', crumble };
  if (turnDeg) body.len = Math.max(body.len, 50);
  return [
    { name: name + '_in', len: 30, width: narrow, taper: 26, style: 'bridge' },
    body,
    { name: name + '_out', len: 30, width, taper: 22 },
  ];
}

/**
 * Split path: the road widens to two lanes of `lane` m with an open void (up to `gap` m) between them, then the lanes
 * meet again. One lane is the fast line, the other holds a choice (elements.ts: kicker + ring or a boost pad).
 */
/**
 * Sky ribbon: a narrow asphalt road with red/white curbs and open drops on both sides that winds over a crest – it
 * climbs `rise` m through one bend and comes back down through the opposite one. Each half is `L` m long, sized so
 * the crest keeps the wheels planted at speed `v` (vertical curvature of h·smooth is 6h/L² at the ends: v²·k ≤ 0.5 g).
 * The crest takes up to half the load off the tyres, so the bends may ask for at most 42 % of the flat-road grip at `v`
 * (peak curvature ≈ turn / 0.85 L): sharper ones threw even a perfect line off the road at 170 km/h.
 */
export function ribbon(name: string, narrow: number, width: number, turnDeg: number, rise: number, v: number): Segment[] {
  const vv = Math.max(18, v), L = Math.max(55, Math.sqrt((6 * rise * vv * vv) / (0.5 * G)));
  const turnMax = (0.42 * A_LAT * 0.85 * L) / (vv * vv);
  const turn = Math.max(-turnMax, Math.min(turnMax, turnDeg * deg));
  return [
    { name: name + '_in', len: 30, width: narrow, taper: 26, style: 'ribbon' },
    { name: name + '_up', len: L, width: narrow, turn, height: (u) => rise * smooth(u), style: 'ribbon' },
    { name, len: L, width: narrow, turn: -turn, height: (u) => -rise * smooth(u), style: 'ribbon' },
    { name: name + '_out', len: 30, width, taper: 22 },
  ];
}

/**
 * Honeycomb pipe (2026-12-15 rework): a closed circular pipe (TrackBuilder: narrow flat floor, round walls and a
 * ceiling) dressed as a dense see-through hex mesh with yellow rings (tube.ts). About 720 m, ≥ 15 s even at the
 * 170 km/h top speed: a chain of straights and gentle alternating bends (no bank: in a round pipe the bike rides up the
 * wall in a bend by itself). A boost pad sits just inside the entry.
 */
export const TUBE_LEN = 722;
export function tube(name: string, floor: number, width: number, dir: 1 | -1): Segment[] {
  const T = (n: string, len: number, turnDeg = 0, extra: Partial<Segment> = {}): Segment =>
    ({ name: `${name}${n}`, len, turn: turnDeg * deg, width: floor, section: 'halfpipe', style: 'tube', ...extra });
  const bend = (n: string, turnDeg: number, radius: number) => T(n, radius * Math.abs(turnDeg) * deg, turnDeg);
  return [
    { name: name + '_in', len: 24, width: floor, taper: 18 },
    T('', 110, 0, { boost: 0.1 }),
    bend('_b1', 35 * dir, 230),
    T('_s2', 90),
    bend('_b2', -45 * dir, 210),
    T('_s3', 80),
    bend('_b3', 25 * dir, 280),
    T('_s4', 95),
    { name: name + '_out', len: 24, width, taper: 18 },
  ];
}

export function split(name: string, lane: number, gap: number, len: number, width: number): Segment[] {
  const W = 2 * lane + gap;
  return [
    { name: name + '_in', len: 26, width: W, taper: 20 },
    { name, len, width: W, split: gap, style: 'split' },
    { name: name + '_out', len: 26, width, taper: 18 },
  ];
}
