import { Rng } from '../core/rng';
import { pathStart, sampleFrom, type Frame, type PathState, type Segment } from './path';
import { A_LAT, G, rideFrames } from './rideModel';
import {
  bridge, ribbon, tube, climb, curve, dip, drop, fitLanding, hills, kicker, lip, lipAngleForGap, megaRunup, sbend, split, straight, MEGA,
  type JumpKind, type Lip, type PieceSpec, type PieceType,
} from './pieces';
import { EncounterPlanner } from './sequences';
import { placeElements, type ElementConfig, type LevelElements } from './elements';
import { setSpawnSpeeds } from './spawnSpeed';
import type { Look } from './look';

/**
 * Seeded level generator (TECH_PLAN "Level generation"): same seed + config → same track on every device.
 * Hand-placed `opening` pieces (the first 30 seconds) and `finale` pieces; the middle is rolled from the weights.
 * Every jump's landing is fitted to the lip speed predicted by the ride model; scripts/validate_levels.mjs rides the
 * result with the real physics.
 */
export interface LevelConfig {
  id: string;
  name: string;
  seed: number;
  medals: { gold: number; silver: number; bronze: number }; // seconds
  tutorial?: boolean;              // first level: hints at the first of each element
  look?: Look;                     // grey road with edge blocks in two colours (look.ts); unset = the concrete look
  test?: boolean;                  // the hand-made Milestone 1 test track
}

/** Config of a seeded level (the ten long levels until 2026-12-25; the short ones are hand-written, levels/short/). */
export interface SeededConfig extends LevelConfig {
  difficulty: number;
  lengthSec: number;               // target riding time (predicted at full throttle)
  width: [number, number];         // road width range (m)
  narrow?: number;                 // chance that a straight is narrow (0.65 × the minimum width)
  rails: number;                   // chance that a piece has railings
  checkpoints: number;             // between start and finish (the mega deck adds its own)
  zones?: number;                  // obstacle sections, spread evenly over the rolled middle (M4)
  weights: Partial<Record<PieceType, number>>;
  gap: [number, number];           // gap length range (m)
  step: [number, number];          // step-up / step-down height range (m)
  lipDeg: [number, number];
  curveDeg: [number, number];
  radius: [number, number];
  opening?: PieceSpec[];
  finale?: PieceSpec[];
  elements?: ElementConfig;        // obstacles, boost pads, rings (M4)
  gentle?: boolean;                // early levels: safety barriers on every bend (decor.ts)
  features?: string[];             // road pieces, formations, traps and payoffs this level may use (sequences.ts)
  introduce?: string[];            // which of them are new on this level (met first, on their own)
  encounters?: number;             // designed encounters in the rolled middle (replaces `zones`)
}

export interface JumpInfo { name: string; kind: JumpKind | 'mega'; vLip: number; angle: number; gap: number; knuckle: number; landGrade: number; mismatchDeg: number; ok: boolean; }

export interface GeneratedLevel { segments: Segment[]; predictedSec: number; jumps: JumpInfo[]; log: string[]; elements: LevelElements; }

const MAX_HEADING = 100 * Math.PI / 180;
const Y_MIN = -200, Y_MAX = 45;     // vertical range of generated tracks (deep enough for multi-step sky drops)
const CELL = 20;

/** `pathOnly` skips obstacle / element placement (its own seed, so the path is identical): level-select silhouettes. */
/** Width scale applied to every generated piece (1 = the piece builders' own widths). */
export const ROAD_SCALE = 0.75, ROAD_MIN_W = 2.6;

/**
 * Checkpoints with a purpose (2026-12-15): evenly spaced in riding time over the middle of the level and placed right
 * before a challenge (an encounter's start), so a respawn puts you on the run-up to the hard part. Two passes with the
 * same seed: the first (no regular checkpoints) finds where the encounters start and how long the middle runs; the
 * plan snaps each evenly spaced checkpoint time to the nearest encounter start; the second pass builds the level with
 * it. (Before: fixed fractions of a predicted time, so a long encounter could put two or three checkpoints 80–200 m
 * apart after a 1.6 km stretch with none.) The finale's mega deck keeps its own checkpoint.
 */
export function generateLevel(cfg: SeededConfig, pathOnly = false): GeneratedLevel {
  const n = cfg.checkpoints;
  if (!n) return generatePass(cfg, pathOnly, []).level;
  const probe = generatePass(cfg, true, null).probe;
  const spacing = probe.tMid / (n + 1), plan: number[] = [];
  let prev = 0;
  for (let k = 1; k <= n; k++) {
    const ideal = (k * probe.tMid) / (n + 1);
    let best = ideal, bd = spacing * 0.35;
    for (const e of probe.enc) if (e > prev + spacing * 0.55 && Math.abs(e - ideal) < bd) { bd = Math.abs(e - ideal); best = e; }
    plan.push(best); prev = best;
  }
  return generatePass(cfg, pathOnly, plan).level;
}

interface PassProbe { enc: number[]; tMid: number }

function generatePass(cfg: SeededConfig, pathOnly: boolean, cpPlan: number[] | null): { level: GeneratedLevel; probe: PassProbe } {
  const probe: PassProbe = { enc: [], tMid: 0 };
  const rng = new Rng(cfg.seed);
  const segs: Segment[] = [];
  const jumps: JumpInfo[] = [];
  const log: string[] = [];         // generation log (debug: __rr.gen.log)
  let why = '';
  const st: PathState = pathStart(cfg.width[1]);
  const grid = new Map<number, number[]>(); // xz cell → [y, s, …] of earlier frames (overlap test)
  const cellKey = (cx: number, cz: number) => (cx + 4096) * 8192 + cz + 4096;
  let v = 0, t = 0, n = 0, cpDone = 0, zDone = 0, tCp = 0, tLastPlain = 0;   // tCp: riding time the checkpoint straights added
  const W = () => rng.range(cfg.width[0], cfg.width[1]);
  const R = (pr: boolean | undefined) => pr ?? rng.next() < cfg.rails;
  const uid = (p: string) => `${p}${++n}`;

  interface Sampled { list: Segment[]; end: PathState; frames: Frame[]; gapAt: boolean[]; boostAt: boolean[] }
  /** Samples segments from the current end; nothing changes. */
  const sample = (list: Segment[]): Sampled => {
    const tmp: PathState = { pos: st.pos.clone(), yaw: st.yaw, s: st.s, prevWidth: st.prevWidth, segIndex: st.segIndex };
    const per = sampleFrom(list, tmp);
    const frames: Frame[] = [];
    const gapAt: boolean[] = [], boostAt: boolean[] = [];
    per.forEach((fs, k) => {
      const b = list[k].boost;
      let fired = b === undefined;
      fs.forEach((f, i) => {
        if (frames.length && i === 0) return;
        frames.push(f); gapAt.push(list[k].section === 'none');
        boostAt.push(!fired && f.u >= b!); if (!fired && f.u >= b!) fired = true;
      });
    });
    return { list, end: tmp, frames, gapAt, boostAt };
  };
  /** Does the sampled piece stay in the heading / height limits and clear of the earlier track? */
  const fits = (r: Sampled): boolean => {
    why = '';
    if (Math.abs(r.end.yaw) > MAX_HEADING) { why = 'heading'; return false; }
    let lx = NaN, lz = NaN;
    const near: number[][] = [];       // the non-empty cells around the current one (consecutive frames share them)
    for (const f of r.frames) {
      if (f.pos.y < Y_MIN || f.pos.y > Y_MAX) { why = 'height'; return false; }
      const cx = Math.floor(f.pos.x / CELL), cz = Math.floor(f.pos.z / CELL);
      if (cx !== lx || cz !== lz) {
        lx = cx; lz = cz; near.length = 0;
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const c = grid.get(cellKey(cx + dx, cz + dz)); if (c) near.push(c); }
      }
      for (const c of near) for (let j = 0; j < c.length; j += 2) if (f.s - c[j + 1] > 120 && Math.abs(f.pos.y - c[j]) < 16) { why = 'overlap'; return false; }
    }
    return true;
  };
  /** Adds the sampled piece to the track. */
  const commit = ({ list, end, frames, gapAt, boostAt }: Sampled): void => {
    const r = rideFrames(frames, v, (i) => gapAt[i], (i) => boostAt[i]);
    v = r.v; t += r.t;
    st.pos.copy(end.pos); st.yaw = end.yaw; st.s = end.s; st.prevWidth = end.prevWidth; st.segIndex = end.segIndex;
    for (let i = 0; i < frames.length; i += 4) {
      const f = frames[i], key = cellKey(Math.floor(f.pos.x / CELL), Math.floor(f.pos.z / CELL));
      let c = grid.get(key); if (!c) grid.set(key, (c = [])); c.push(f.pos.y, f.s);
    }
    segs.push(...list);
  };
  const add = (list: Segment[]) => commit(sample(list));

  /** Lip speed if `list` were ridden now (no commit). */
  const speedAfter = (list: Segment[]): number => {
    const { frames, boostAt } = sample(list);
    return rideFrames(frames, v, undefined, (i) => boostAt[i]).v;
  };

  const rails = (list: Segment[], on: boolean) => { if (!on) for (const s of list) if (s.section !== 'none') s.rails = false; return list; };

  const jump = (name: string, L: Lip, kind: JumpKind | 'mega', size: number, width: number, on: boolean): Segment[] | null => {
    const vLip = speedAfter(L.segs);
    const fit = fitLanding(name, vLip, L.angle, kind === 'mega' ? 'stepDown' : kind, kind === 'mega' ? MEGA.landDrop : size, width, 0.6, kind === 'mega' ? MEGA.slowFrac : 0.85);
    jumps.push({ name, kind, vLip: +vLip.toFixed(1), angle: +(L.angle * 180 / Math.PI).toFixed(2), gap: +fit.gap.toFixed(1), knuckle: +fit.knuckle.toFixed(1), landGrade: +fit.landGrade.toFixed(2), mismatchDeg: +fit.mismatchDeg.toFixed(1), ok: fit.ok });
    return rails([...L.segs, ...fit.segs], on);
  };

  /** Copies the planner's tags onto the piece's main segment. */
  const tag = (list: Segment[], p: PieceSpec, main = 0): Segment[] => {
    const m = list[Math.min(main, list.length - 1)];
    if (p.role) for (const x of list) x.role = p.role;
    if (p.formation) m.formation = p.formation;
    if (p.trap) m.trap = p.trap;
    return list;
  };

  /** Builds a piece from its spec (unset values rolled). */
  const build = (p: PieceSpec): Segment[] | null => tagged(p);
  const tagged = (p: PieceSpec): Segment[] | null => {
    const list = build0(p);
    if (!list) return null;
    const main = p.type === 'bridge' || p.type === 'split' || p.type === 'tube' ? 1 : p.type === 'ribbon' ? 2 : 0;
    return tag(list, p, main);
  };
  const build0 = (p: PieceSpec): Segment[] | null => {
    const w = p.width ?? W(), on = R(p.rails);
    const side = () => (rng.next() < 0.5 ? -1 : 1);
    const turn = () => {
      const a = p.turn ?? side() * rng.range(cfg.curveDeg[0], cfg.curveDeg[1]);
      // steer back toward the start direction when the heading drifts
      return Math.abs(st.yaw) > MAX_HEADING * 0.5 && Math.sign(-a) === Math.sign(st.yaw) ? -a : a;
    };
    // curves are rideable flat out at the predicted entry speed on difficulty 1; harder levels may be up to ~35 %
    // tighter, so they need braking (the curve's peak curvature is ~1/(0.85 R) because of the ease-in)
    const rad = () => {
      const r = p.radius ?? rng.range(cfg.radius[0], cfg.radius[1]);
      const rMin = (v * v) / (0.85 * A_LAT * 0.85) * (cfg.difficulty <= 1 ? 1 : 0.65);
      return Math.max(r, rMin);
    };
    switch (p.type) {
      case 'straight': {
        const narrow = p.width === undefined && rng.next() < (cfg.narrow ?? 0);
        // narrow stretches are bridges once the level has them (gradual tapers, hazard edges); before that: none
        if (narrow && planner) return cfg.features?.includes('bridge') ? bridge(uid('bridge'), Math.max(4.6, cfg.width[0] * 0.65), p.len ?? rng.range(40, 60), cfg.width[1] - 1) : [straight(uid('straight'), p.len ?? rng.range(30, 60), w)];
        return rails([straight(uid('straight'), p.len ?? rng.range(30, 60), narrow ? cfg.width[0] * 0.65 : w)], on);
      }
      case 'curve': return rails([curve(uid('curve'), turn(), rad(), w)], on);
      case 'banked': { const a = turn(); return rails([curve(uid('banked'), a, rad() * 0.85, w + 1, Math.min(28, 12 + Math.abs(a) * 0.12))], on); }
      case 'sbend': return rails(sbend(uid('sbend'), p.turn ?? side() * rng.range(25, 45), rad(), w), on);
      case 'kicker': {
        // a kicker with a purpose (ring above it, a barrel row to clear) gets a long clear landing on the same piece
        const k = kicker(uid('kicker'), p.size ?? rng.range(0.9, 1.0 + 0.12 * cfg.difficulty), p.formation ? (p.width ?? w) : w);
        if (p.formation) { k.len = 72; k.kicker!.at = 0.12; k.kicker!.width = Math.min((p.width ?? w) - 4, 4.6); }
        return rails([k], on);
      }
      case 'hills': return [hills(uid('hills'), p.size ?? rng.range(1.3, 1.7 + 0.1 * cfg.difficulty), 2, v, p.width ?? w)];
      case 'dip': return [dip(uid('dip'), p.size ?? rng.range(3, 4.5 + 0.2 * cfg.difficulty), v, w)];
      case 'bridge': {
        const narrow = p.width ?? (cfg.gentle ? 7.5 : Math.max(4.4, 6.4 - 0.22 * cfg.difficulty));
        const turnDeg = p.turn ? p.turn : 0;
        return bridge(uid('bridge'), narrow, p.len ?? rng.range(45, 70), cfg.width[1] - 1, turnDeg, Math.max(85, rad()), p.crumble ?? 0);
      }
      case 'split': {
        const lane = Math.max(4.8, 6.2 - 0.12 * cfg.difficulty), gapW = rng.range(3, 4.2);
        const list = split(uid('split'), lane, gapW, p.len ?? 74, cfg.width[1]);
        // one lane gets a kicker (the ring above it is placed with the elements), the other a boost pad
        const kx = side() * (gapW / 2 + lane / 2);
        list[1].kicker = { at: 0.3, length: 7, height: 1, width: Math.min(4, lane - 1.6), x: kx };
        return list;
      }
      case 'ribbon': {
        // a thin sky road from level 1 on: 4.1 m wide on L1 down to 3.2 m on L10 (plus the curbs); the bends get sharper
        // and the crest higher with difficulty (climbs through the first bend, comes back down through the second)
        const d = cfg.difficulty, narrow = p.width ?? Math.max(3.2, 4.2 - 0.1 * d);
        const turnDeg = p.turn ?? Math.min(34, rng.range(14 + 1.5 * d, 20 + 1.6 * d));
        return ribbon(uid('ribbon'), narrow, cfg.width[1] - 1, side() * turnDeg, p.size ?? rng.range(3 + 0.3 * d, 4 + 0.35 * d), v);
      }
      case 'skydrop': {
        // 2–3 steps, each: a steep downhill ramp (crest sized so the wheels stay down) curving up into a +8° lip,
        // a long flight over open air, a lower landing face fitted to it (85–112 % riders, like every gap), a short run-out
        const d = cfg.difficulty, ww = Math.min(w, 9), name = uid('skydrop');
        // steps: 2 (3 from L7 if there is room); each falls ~55–60 m (a lift of ≤ 26 m first if the track is too low)
        const n = Math.min(d <= 6 ? 2 : 3, Math.floor((st.pos.y + 26 - (Y_MIN + 5)) / 62));
        if (n < 2) return null;
        const out: Segment[] = [];
        const need = n * 62 + 10;
        if (st.pos.y - need < Y_MIN + 5) out.push(climb(name + '_lift', Math.min(26, Y_MIN + 5 + need - st.pos.y), ww));
        for (let k = 0; k < n; k++) {
          // steep downhill (grade gTO) that curves up into a +8° lip: a long flight out over the void onto a much lower
          // downhill landing face (6–9 m below the lip): ~1.5–2 s of air a step
          const sn = `${name}_s${k + 1}`, gTO = Math.min(0.42, 0.3 + 0.012 * d), gL = Math.tan(8 * Math.PI / 180), size = Math.min(9, 6 + 0.25 * d + k * 0.4);
          const vIn = Math.max(18, speedAfter(out.length ? out : [straight(sn + '_probe', 1, ww)]));
          const Ld = Math.max(26, (vIn * vIn * gTO) / (0.55 * G));
          const ramp: Segment = { name: sn + '_ramp', len: Ld, width: ww, height: (u) => -(gTO * Ld / 2) * u * u, style: 'drop' };
          const vB = speedAfter([...out, ramp]);
          const Lt = Math.max(12, (vB * vB * (gTO + gL)) / (1.7 * G));
          const lipSeg: Segment = { name: sn + '_lip', len: Lt, width: ww, height: (u) => -gTO * Lt * u + ((gTO + gL) * Lt * u * u) / 2, style: 'drop' };
          const vLip = speedAfter([...out, ramp, lipSeg]);
          const fit = fitLanding(sn, vLip, Math.atan(gL), 'stepDown', size, ww, 0.6, 0.85, 1.6, k === n - 1 ? (d <= 4 ? 70 : 25) : d <= 4 ? 34 : 14);   // early levels: calm road to settle after each landing
          jumps.push({ name: sn, kind: 'stepDown', vLip: +vLip.toFixed(1), angle: 8, gap: +fit.gap.toFixed(1), knuckle: +fit.knuckle.toFixed(1), landGrade: +fit.landGrade.toFixed(2), mismatchDeg: +fit.mismatchDeg.toFixed(1), ok: fit.ok });
          if (!fit.ok) return null;
          for (const sg of fit.segs) sg.style = 'drop';
          out.push(ramp, lipSeg, ...fit.segs);
        }
        return rails(out, false);
      }
      case 'tube': return tube(uid('tube'), 3.4, cfg.width[1], rng.next() < 0.5 ? 1 : -1);   // floor 3.4 → 2.6 m after ROAD_SCALE
      case 'recovery': return [straight(uid('recovery'), p.len ?? rng.range(40, 52), Math.min(16, cfg.width[1] + 3), { style: 'recovery', taper: 18 })];
      case 'climb': return rails([climb(uid('climb'), p.size ?? (st.pos.y < -40 ? rng.range(12, 20) : rng.range(6, 14)), w)], on);
      case 'drop': return rails([drop(uid('drop'), p.size ?? rng.range(6, 10 + 2 * cfg.difficulty), v, w)], on);
      case 'gap': {
        // the wanted gap length picks the lip angle at the predicted speed (the landing is fitted to the result)
        const name = uid('gap'), gap = p.size ?? rng.range(cfg.gap[0], cfg.gap[1]);
        // payoff: a long run-up with a full-width pad just before the lip; the landing is fitted to the boosted speed
        const mk = (a: number) => { const L = lip(name, a, w, p.boost ? 60 : 24); if (p.boost) L.segs[0].boost = 0.82; return L; };
        const v0 = speedAfter(mk(14).segs);
        const ang = Math.max(cfg.lipDeg[0] - 4, Math.min(cfg.lipDeg[1] + 4, lipAngleForGap(v0, gap)));
        const list = jump(name, mk(ang), 'gap', gap, w, on);
        // broken road (from the level that unlocks it): the gap is a collapsed stretch of road, jagged edges both sides
        const broken = p.style === 'broken' || (!p.style && !p.boost && !!cfg.features?.includes('broken') && rng.next() < 0.5);
        if (list && broken) for (const x of list) if (/_(lip|land)$/.test(x.name)) x.style = 'broken';
        return list;
      }
      case 'stepUp': {
        const name = uid('stepup');
        return jump(name, lip(name, rng.range(28, 32), w), 'stepUp', p.size ?? rng.range(cfg.step[0], cfg.step[1]), w, on);
      }
      case 'stepDown': {
        const name = uid('stepdown');
        return jump(name, lip(name, rng.range(cfg.lipDeg[0], cfg.lipDeg[1]), w), 'stepDown', p.size ?? rng.range(cfg.step[0] + 2, cfg.step[1] + 4), w, on);
      }
      case 'mega': {
        // the drop is shaped for the speed over the deck: predict it with a first run-up (approach, climb, deck)
        const name = uid('mega'), h = p.size ?? 14;
        const vDeck = speedAfter(megaRunup(name, h, 12).segs.slice(0, 3));
        return jump(name, megaRunup(name, h, 12, vDeck), 'mega', 20, 12, true);
      }
      // obstacle section: a wide flat straight; obstacles are placed afterwards (elements.ts), never right before a jump
      case 'obstacles': {
        const ow = p.width ?? cfg.width[1];
        // a formation on a gentle bend (radius ≥ 90 m): it follows the road (every obstacle sits in its frame)
        if (p.turn) { const c = curve(uid('obst'), turn(), Math.max(90, p.radius ?? 100), ow); if (p.taper) c.taper = p.taper; return [c]; }
        return rails([straight(uid('obst'), p.len ?? (cfg.difficulty <= 1 ? 60 : 70), ow, p.taper ? { taper: p.taper } : {})], on);
      }
      case 'halfpipe': return rails([straight(uid('hp_in'), 20, 10), { name: uid('halfpipe'), len: p.len ?? 70, width: 10, section: 'halfpipe' }, straight(uid('hp_out'), 20, 10)], true);
    }
  };

  const tryAdd = (p: PieceSpec, attempts: number): boolean => {
    for (let a = 0; a < attempts; a++) {
      const jumpsBefore = jumps.length;
      const list = build(p);
      const r = list && sample(list);
      if (!list) why = 'no fit';
      if (list && r && fits(r)) {
        commit(r);
        log.push(`${t.toFixed(1)}s y=${st.pos.y.toFixed(1)} yaw=${(st.yaw * 57.3).toFixed(0)} ${p.type} ${list[0].name}`);
        return true;
      }
      log.push(`   rejected ${p.type} (${why})`);
      jumps.length = jumpsBefore;
    }
    return false;
  };

  // pieces that change height in a known direction (height band control)
  let lastType: PieceType | 'cp' | '' = '';
  // (the encounter planner is created below; roll() reads it)
  const UP: PieceType[] = ['climb'], DOWN: PieceType[] = ['drop', 'gap', 'stepDown', 'mega'];
  const JUMPS: PieceType[] = ['gap', 'stepUp', 'stepDown', 'mega', 'kicker'];
  const roll = (): PieceSpec => {
    const y = st.pos.y;
    // you may have braked for the obstacles (or the half-pipe's rollers): no jump straight after them
    const afterZone = lastType === 'obstacles' || lastType === 'halfpipe';
    const wts: Partial<Record<PieceType, number>> = { ...cfg.weights };
    if (planner) {
      delete wts.kicker; delete wts.obstacles;
      if (cfg.features?.includes('hills')) wts.hills = 1;
      if (cfg.features?.includes('dip')) wts.dip = 1;
    }
    const entries = Object.entries(wts) as [PieceType, number][];
    let total = 0;
    const w = entries.map(([k, x]) => {
      let f = x;
      if (afterZone && (JUMPS.includes(k) || k === 'obstacles')) f = 0;
      // height band: steer back up before the floor (drops and jumps all go down); scaled to the −200 m floor
      if (y < -90 && DOWN.includes(k)) f *= y < -140 ? 0.05 : 0.3;
      if (y < -90 && UP.includes(k)) f = Math.max(f, 1) * (y < -140 ? 6 : 3);
      if (y > Y_MAX - 20 && UP.includes(k)) f *= 0.1;
      total += f; return f;
    });
    let r = rng.next() * total;
    for (let i = 0; i < entries.length; i++) { r -= w[i]; if (r <= 0) return { type: entries[i][0] }; }
    return { type: 'straight' };
  };

  // ---- start, opening (first 30 s, hand-placed), rolled middle with checkpoints, finale, finish
  const planner = cfg.encounters ? new EncounterPlanner({ difficulty: cfg.difficulty, features: cfg.features ?? [], introduce: cfg.introduce ?? [], width: cfg.width, encounters: cfg.encounters }, rng) : null;
  add([straight('start', 50, cfg.width[1], { checkpoint: true, rails: true })]);
  let cpOpen = 0;
  for (const p of cfg.opening ?? []) {
    if (p.checkpoint) {
      const t0 = t;
      add([straight(`cpo${++cpOpen}`, 30, cfg.width[1], { checkpoint: true, rails: true })]);
      tCp += t - t0;
    }
    if (!tryAdd(p, 6)) tryAdd({ type: 'straight' }, 4);
  }
  const finaleSec = (cfg.finale ?? []).reduce((a, p) => a + (p.type === 'mega' ? 22 : p.type === 'halfpipe' ? 6 : 9), 0);
  const target = cfg.lengthSec - finaleSec;
  let guard = 0, connectors = 0;
  // the next encounter's pieces, rolled early when a checkpoint needs to look at them; a checkpoint planned before an
  // encounter that opens with the honeycomb pipe goes just after the pipe instead (a crash after it must not mean
  // riding its 17 s again)
  let encPieces: PieceSpec[] | null = null, cpAfterTube = false;
  const placeCp = () => {
    cpDone++; tLastPlain = t - tCp;
    const t0 = t;
    add([straight(`cp${cpDone}`, 30, cfg.width[1], { checkpoint: true, rails: true })]);
    tCp += t - t0;
  };
  while ((t < target || (planner && zDone < cfg.encounters!)) && guard++ < 200) {
    const encounterDue = !!planner && zDone < cfg.encounters! && (zDone === 0 || connectors >= 2 || t >= target) && t >= (target * zDone) / (cfg.encounters! + 0.6);
    // planned checkpoint (see generateLevel): before the encounter it was snapped to, or where it falls if none comes
    const tPlain = t - tCp, plan = cpPlan?.[cpDone], minGap = (cpPlan?.[0] ?? 0) * 0.6;
    if (!cpAfterTube && plan !== undefined && lastType !== 'cp' && tPlain - tLastPlain >= minGap && ((encounterDue && tPlain >= plan - 0.5) || tPlain >= plan + 6)) {
      if (encounterDue && (encPieces ??= planner.next(zDone))[0]?.type === 'tube') cpAfterTube = true;
      else { placeCp(); lastType = 'cp'; continue; }
    }
    if (encounterDue) {
      if (!cpPlan) probe.enc.push(t);
      // a designed encounter: all of its pieces in a row (a piece that doesn't fit becomes a short straight)
      // early levels: room to brake and line up after a fast landing, before the first thing to steer around
      if (cfg.gentle && JUMPS.includes(lastType as PieceType)) tryAdd({ type: 'straight', len: 60 }, 4);
      const list = encPieces ?? planner.next(zDone);
      encPieces = null;
      for (const p of list) {
        if (!tryAdd(p, 4)) tryAdd({ type: 'straight', len: 25, role: p.role }, 4);
        else if (p.type === 'tube' && cpAfterTube) { cpAfterTube = false; placeCp(); }
      }
      if (cpAfterTube) { cpAfterTube = false; placeCp(); }
      zDone++;
      lastType = 'recovery';
      connectors = 0;
      continue;
    }
    const zones = planner ? 0 : cfg.zones ?? 0;
    if (zDone < zones && t >= (target * (zDone + 1)) / (zones + 1) + 3) {
      zDone++;
      if (tryAdd({ type: 'obstacles' }, 4)) lastType = 'obstacles';
      continue;
    }
    let pick = roll();
    if (pick.type === lastType) pick = roll(); // variety: re-roll an immediate repeat once
    // a respawn starts from a standstill 7 m past the checkpoint: never a jump straight after one (run-up first)
    if (lastType === 'cp' && (JUMPS.includes(pick.type) || pick.type === 'split' || pick.type === 'skydrop')) tryAdd({ type: 'straight', len: 40 }, 4);
    if (tryAdd(pick, 4)) lastType = pick.type; else tryAdd({ type: 'straight', len: 25 }, 4);
    connectors++;
  }
  // a checkpoint still planned when the main part runs out (a long piece such as the pipe used up its time): place it
  // here, before the finale, if it is far enough from the last one
  if (cpPlan && cpDone < cpPlan.length && lastType !== 'cp' && t - tCp - tLastPlain >= (cpPlan[0] ?? 0) * 0.6) { placeCp(); lastType = 'cp'; }
  probe.tMid = t - tCp;
  // the finale needs height to come down from: climb first if the track is too low for it
  const need = (cfg.finale ?? []).reduce((a, p) => a + (p.type === 'mega' ? (p.size ?? 14) + 35 + MEGA.landDrop : p.type === 'stepDown' ? (p.size ?? 5) + 35 : 10), 0);
  for (let k = 0; k < 6 && st.pos.y - need < Y_MIN + 5; k++) tryAdd({ type: 'climb', size: 18 }, 4);
  if (lastType === 'cp' && JUMPS.includes((cfg.finale ?? [])[0]?.type as PieceType)) tryAdd({ type: 'straight', len: 40 }, 4);
  for (const p of cfg.finale ?? []) {
    let done = tryAdd(p, 4);
    for (let k = 0; k < 3 && !done; k++) { tryAdd({ type: 'climb', size: 18 }, 4); done = tryAdd(p, 4); }
    if (!done) tryAdd({ type: 'straight' }, 4);
  }
  add([straight('finish', 90, cfg.width[1], { checkpoint: false, rails: true, finish: true })]);
  // Narrower course (design pass 2026-12-14): every road, bridge, ribbon, split and kicker is 25 % narrower than
  // the piece builders' widths, with a 2.6 m floor so the narrowest ribbons stay rideable. Done here, before the
  // obstacles are placed, so formations, decor and colliders all use the final widths.
  for (const sg of segs) {
    if (sg.width !== undefined) sg.width = Math.max(ROAD_MIN_W, sg.width * ROAD_SCALE);
    if (sg.split) sg.split *= ROAD_SCALE;
    if (sg.kicker) { sg.kicker.width *= ROAD_SCALE; if (sg.kicker.x) sg.kicker.x *= ROAD_SCALE; }
  }
  if (!pathOnly) setSpawnSpeeds(segs, jumps);
  return { probe, level: { segments: segs, predictedSec: t, jumps, log, elements: pathOnly ? { obstacles: [], rings: [], boosts: [], sections: [] } : placeElements(segs, jumps, cfg.elements, cfg.seed, cfg.difficulty) } };
}
