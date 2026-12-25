import * as THREE from 'three';
import { Rng } from '../core/rng';
import { checkSection, type SectionReport } from '../obstacles/cleanLine';
import { OBST, type MovingKind, type ObstacleKind, type ObstacleSpec } from '../obstacles/kinds';
import { sampleSegments, type Frame, type Segment } from './path';
import { flight, rideFrames, speedProfile, PAD } from './rideModel';
import { makeDesigner } from './formations';

/**
 * Element placement (M4): obstacles, boost pads and stunt rings for a generated level, from the level config (kinds,
 * order, density) and the level seed (its own random stream, so the track itself never changes). There are no coin
 * pickups on the track: coins come from stunts, perfect landings and finishing (decisions log).
 *
 * Everything has a reason to be where it is:
 * - `obst…` sections (a generator piece: a wide flat straight, never right before a jump) hold one obstacle setup:
 *   a moving obstacle (hammer over the road, spinning bar, pusher wall from the edge), or a static one: cone slalom,
 *   concrete-barrier chicane, a barrel wall with a gap marked by cones, or cargo crate stacks on alternating sides.
 *   Every section must pass the clean-line check; obstacles are removed until it does.
 * - Half-pipes: rolling cylinders roll across them.
 * - Boost pads: at the foot of climbs and on long straights, only where the extra speed can't overshoot the next jump.
 * - Stunt rings: at the apex of mega jumps (and long gaps on harder levels).
 */
export type StaticPattern = 'slalom' | 'chicane' | 'wall' | 'crates';

export interface ElementConfig {
  moving: Partial<Record<Exclude<MovingKind, 'roller'>, number>>;  // moving kinds used (value > 0)
  statics: Partial<Record<StaticPattern, number>>;                    // static patterns used (value > 0)
  ordered?: boolean;     // use the kinds in the listed order (tutorial) instead of a seeded shuffle
  movingShare: number;   // share of obstacle sections with moving obstacles
  perSection: number;    // moving obstacles per section (1–2)
  rollers: number;       // rolling cylinders per half-pipe
  boosts: number;        // boost pads (max)
  rings: boolean;
}

export interface Ring { pos: [number, number, number]; dir: [number, number, number]; r: number; }
export interface BoostPad { frame: number; x: number; len: number; w: number; }
/** One bill: x = lateral offset (m, + = right), y = height above the road. */
export interface Bill { frame: number; x: number; y: number; }
export interface SectionInfo { name: string; f0: number; f1: number; kinds: string; v: number; check: SectionReport; removed: number; }

export interface LevelElements {
  obstacles: ObstacleSpec[];
  rings: Ring[];
  boosts: BoostPad[];
  sections: SectionInfo[];       // obstacle sections + half-pipes with their clean-line report
  cash?: Bill[];                 // hand-placed bills (short levels); unset = seeded lines (TrackCash)
}

export interface JumpRef { name: string; vLip: number; angle: number; }

export const RING_R = 2.6;
/** Boost pad effect (also used by the placement rule). */
export const BOOST = { dv: PAD.dv, cap: PAD.cap, fov: 9 };
/** No boost pad within this many metres before an obstacle section or half-pipe. */
const BOOST_CLEAR = 200;

/** Frames exactly as TrackBuilder flattens them (the first frame of every later segment is dropped). */
export function flattenFrames(segs: Segment[]): { frames: Frame[]; first: number[]; last: number[]; gap: Uint8Array; boost: Uint8Array } {
  const per = sampleSegments(segs, new THREE.Vector3(0, 0, 0), 0);
  const frames: Frame[] = [], first: number[] = [], last: number[] = [], gapL: number[] = [], boostL: number[] = [];
  per.forEach((fs, si) => {
    first.push(frames.length === 0 ? 0 : frames.length - 1);
    const b = segs[si].boost;
    let fired = b === undefined;
    for (let i = si === 0 ? 0 : 1; i < fs.length; i++) {
      frames.push(fs[i]); gapL.push(segs[si].section === 'none' ? 1 : 0);
      const hit = !fired && fs[i].u >= b!; boostL.push(hit ? 1 : 0); if (hit) fired = true;
    }
    last.push(frames.length - 1);
  });
  return { frames, first, last, gap: Uint8Array.from(gapL), boost: Uint8Array.from(boostL) };
}

export function placeElements(segs: Segment[], jumps: JumpRef[], cfg: ElementConfig | undefined, seed: number, difficulty: number): LevelElements {
  const out: LevelElements = { obstacles: [], rings: [], boosts: [], sections: [] };
  if (!cfg) return out;
  const rng = new Rng(seed * 7919 + 17);
  const { frames, first, last, gap, boost } = flattenFrames(segs);
  const vPred = speedProfile(frames, (i) => gap[i] === 1, (i) => boost[i] === 1);
  const designed = segs.some((x) => x.role);   // encounter-planned level: boost pads and formations come from the plan
  const N = frames.length;

  const spec = (kind: ObstacleKind, frame: number, x: number, extra: Partial<ObstacleSpec> = {}): ObstacleSpec => ({
    kind, frame, x, side: 1, phase: 0, period: 0, width: frames[frame].width, yaw: 0, ...extra,
  });
  const frameAt = (si: number, u: number) => Math.round(first[si] + (last[si] - first[si]) * u);
  const nextJump = (si: number): number => { // frame of the next lip end after segment si (or N)
    for (let k = si + 1; k < segs.length; k++) if (/_lip$/.test(segs[k].name)) return last[k];
    return N;
  };

  // section plan: a share of the sections gets moving obstacles; kinds go through their lists (shuffled by the seed,
  // or in the listed order for the tutorial) so every configured kind appears before any repeats
  const list = <K extends string>(w: Partial<Record<K, number>>): K[] => {
    const ks = (Object.keys(w) as K[]).filter((k) => (w[k] ?? 0) > 0);
    if (!cfg.ordered) for (let i = ks.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [ks[i], ks[j]] = [ks[j], ks[i]]; }
    return ks;
  };
  const movingList = list(cfg.moving), staticList = list(cfg.statics);
  let zoneNo = 0, movNo = 0, statNo = 0;

  const addSection = (name: string, si: number, obs: ObstacleSpec[], kinds: string) => {
    const f0 = first[si], f1 = last[si], v = Math.max(8, vPred[Math.max(0, f0 - 20)]);
    let removed = 0;
    let check = checkSection(frames, { f0, f1, obstacles: obs }, v);
    // drop obstacles (latest first) until a clean line exists for every arrival phase
    while (!check.ok && obs.length) { obs.pop(); removed++; check = checkSection(frames, { f0, f1, obstacles: obs }, v); }
    out.obstacles.push(...obs);
    out.sections.push({ name, f0, f1, kinds, v: +v.toFixed(1), check, removed });
  };

  /** A static obstacle pattern on section si (road width W). */
  const staticSection = (pattern: StaticPattern, si: number, W: number): ObstacleSpec[] => {
    const obs: ObstacleSpec[] = [];
    let sd = rng.next() < 0.5 ? -1 : 1;
    switch (pattern) {
      case 'slalom':
        // six cones on alternating sides of the centre, 8 m apart
        for (let k = 0; k < 6; k++) obs.push(spec('cone', frameAt(si, 0.2 + k * 0.12), (k % 2 ? 1 : -1) * W * 0.17));
        break;
      case 'chicane': {
        // concrete barriers from alternating edges, each pair closing ~45 % of the road; a cone marks each end
        const hx = OBST.barrier.half[0];
        for (const u of [0.25, 0.5, 0.75]) {
          const j = frameAt(si, u);
          for (let b = 0; b < 2; b++) obs.push(spec('barrier', j, sd * (W / 2 - hx - 0.1 - b * 2 * hx)));
          obs.push(spec('cone', j - 6, sd * (W / 2 - 4 * hx - 0.1)));
          sd = -sd;
        }
        break;
      }
      case 'wall': {
        // a row of barrels across the road with a 3.5 m opening; two cones in front of the opening mark it
        const j = frameAt(si, 0.55), gapX = (rng.next() - 0.5) * (W - 6);
        for (let x = -W / 2 + 0.5; x <= W / 2 - 0.5; x += 0.72) if (Math.abs(x - gapX) > 1.75) obs.push(spec('barrel', j, x));
        obs.push(spec('cone', j - 16, gapX - 1.9), spec('cone', j - 16, gapX + 1.9));
        break;
      }
      case 'crates': {
        // cargo: 2 × 2 × 2 crate stacks against alternating edges (they can be knocked over, but it costs speed)
        const s = OBST.crate.half * 2 + 0.02;
        for (const u of [0.3, 0.65]) {
          const j = frameAt(si, u);
          for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let h = 0; h < 2; h++)
            obs.push(spec('crate', j + b * 2, sd * (W / 2 - 0.6 - a * s), { y: h * s }));
          sd = -sd;
        }
        break;
      }
    }
    return obs;
  };

  const D = makeDesigner({ segs, frames, first, last, vPred, rng, difficulty, spec, frameAt });

  for (let si = 0; si < segs.length; si++) {
    const seg = segs[si], W = seg.width ?? frames[first[si]].width;
    // ---- designed content (encounter planner)
    if (/^obst\d+/.test(seg.name) && (seg.formation || seg.trap)) {
      const { obs, label } = D.section(si);
      addSection(seg.name, si, obs, label);
      continue;
    }
    if (seg.split) {
      const r = D.split(si);
      addSection(seg.name, si, r.obs, 'split');
      out.boosts.push(...r.boosts); out.rings.push(...r.rings);
      continue;
    }
    if (seg.kicker && seg.formation) {
      const r = D.kicker(si);
      out.rings.push(...r.rings);
      if (r.obs.length) addSection(seg.name, si, r.obs, seg.formation);
      continue;
    }
    if (seg.formation === 'curveCones') { addSection(seg.name, si, D.curveCones(si), 'curveCones'); continue; }
    if (seg.boost !== undefined) {
      out.boosts.push({ frame: frameAt(si, seg.boost), x: 0, len: 6, w: Math.max(3, W - 1.4) });
      continue;
    }
    if (/^obst\d+/.test(seg.name)) {
      const movingZone = movingList.length > 0 && Math.floor((zoneNo + 1) * cfg.movingShare) > Math.floor(zoneNo * cfg.movingShare);
      zoneNo++;
      if (movingZone) {
        const n = Math.max(1, Math.min(2, Math.round(cfg.perSection + (rng.next() - 0.5))));
        const obs: ObstacleSpec[] = [], picks: string[] = [];
        for (let m = 0; m < n; m++) {
          const kind = movingList[movNo++ % movingList.length];
          picks.push(kind);
          const P = OBST[kind].period, period = P[0] + (P[1] - P[0]) * rng.next();
          const side: -1 | 1 = rng.next() < 0.5 ? -1 : 1;
          obs.push(spec(kind, frameAt(si, n === 1 ? 0.5 : 0.3 + 0.4 * m), 0, { period, phase: rng.next() * period, side }));
        }
        addSection(seg.name, si, obs, picks.join('+'));
      } else {
        const pattern = staticList.length ? staticList[statNo++ % staticList.length] : 'slalom';
        addSection(seg.name, si, staticSection(pattern, si, W), pattern);
      }
      continue;
    }
    if (/^halfpipe\d+/.test(seg.name) && cfg.rollers > 0) {
      const obs: ObstacleSpec[] = [];
      for (let m = 0; m < cfg.rollers; m++) {
        const P = OBST.roller.period, period = P[0] + (P[1] - P[0]) * rng.next();
        obs.push(spec('roller', frameAt(si, cfg.rollers === 1 ? 0.5 : 0.35 + 0.3 * m), 0, { period, phase: rng.next() * period }));
      }
      addSection(seg.name, si, obs, 'roller×' + cfg.rollers);
      continue;
    }

    // (tight curves used to get a tyre wall here – removed in M6; the random draw stays so every seeded layout is unchanged)
    const turnDeg = Math.abs(seg.turn ?? 0) * 180 / Math.PI;
    if (/^(curve|banked)\d+$/.test(seg.name) && turnDeg >= 50) rng.next();
    // boost pads: foot of a climb (the mega ramp's too), or a long straight, if the extra speed can't overshoot the next jump
    const boostHost = !designed && (/^(climb\d+|mega\d+_approach)$/.test(seg.name) || (/^straight\d+$/.test(seg.name) && seg.len >= 30));
    if (boostHost && out.boosts.length < cfg.boosts) {
      const j = frameAt(si, 0.15), lipF = nextJump(si);
      let safe = true;
      if (lipF < N) {
        const r = rideFrames(frames.slice(j, lipF + 1), vPred[j] + BOOST.dv, (i) => gap[j + i] === 1);
        safe = r.v <= vPred[lipF] * 1.05;   // landings are fitted for up to 112 % of the predicted lip speed
      }
      // never launch the rider into an obstacle section: they need to arrive at their own pace to read and time it
      for (let k = si + 1; k < segs.length && safe; k++) {
        if (frames[first[k]].s - frames[j].s > BOOST_CLEAR) break;
        if (/^(obst|halfpipe)\d+/.test(segs[k].name)) safe = false;
      }
      if (safe) out.boosts.push({ frame: j, x: 0, len: 6, w: Math.min(4, W - 4) });
    }
  }

  // ---- stunt rings at the apex of the nominal flight of big jumps
  for (const jp of jumps) {
    const si = segs.findIndex((s) => s.name === jp.name + '_lip');
    if (si < 0) continue;
    const L = frames[last[si]];
    const fl = flight(jp.vLip, (jp.angle * Math.PI) / 180, 200, -60);
    let apex = 0;
    for (let i = 1; i < fl.n; i++) if (fl.y[i] > fl.y[apex]) apex = i;
    const airT = (2 * apex) / 240;
    if (cfg.rings && (/^mega/.test(jp.name) || (airT > 1.2 && difficulty >= 2))) {
      const fx = Math.hypot(L.fwd.x, L.fwd.z), dx = L.fwd.x / fx, dz = L.fwd.z / fx;
      out.rings.push({ pos: [L.pos.x + dx * fl.x[apex], L.pos.y + fl.y[apex] + 1.1, L.pos.z + dz * fl.x[apex]], dir: [dx, 0, dz], r: RING_R });
    }
  }
  return out;
}
