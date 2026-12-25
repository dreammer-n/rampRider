import { checkSection } from '../obstacles/cleanLine';
import type { ObstacleSpec } from '../obstacles/kinds';
import type { MachineKind, MachineSpec } from '../obstacles/machineKinds';
import { Composer } from '../track/compose';
import { flattenFrames, type LevelElements, type Ring } from '../track/elements';
import type { GeneratedLevel, LevelConfig } from '../track/generator';
import { LOOKS, type Look } from '../track/look';
import { speedProfile } from '../track/rideModel';
import * as S from '../track/shapes';

/**
 * Dev-only test track for the short-level pieces (Phase 1). `?level=pieces` = everything in a row;
 * `?level=piece-<id>` = one piece, easy then hard; add `-easy` / `-hard` for one of them. Never in a player build
 * (vite.config.ts: __PIECES__ is true only with `--mode pieces` and on the dev server).
 */
interface Place { seg: string; u: number; o: Omit<Partial<MachineSpec>, 'kind'> & { kind: MachineKind | 'cone' }; }
interface Ctx { c: Composer; hard: boolean; n: string; put(seg: string, u: number, kind: MachineKind | 'cone', o?: Partial<MachineSpec>): void; }
interface Piece { id: string; level: number; build(x: Ctx): void; }

const W = 9;
const lane = (x: Ctx, len: number, f: (seg: string) => void) => { const s = x.n; x.c.straight(s, len); f(s); };

export const PIECES: Piece[] = [
  { id: 'plain', level: 1, build: (x) => lane(x, 130, () => {}) },   // nothing on it: the yardstick for the test riders
  // ---- roads
  { id: 'waves', level: 1, build: ({ c, hard, n }) => { c.add(...S.waves(n, hard ? 3 : 1.8, hard ? 4 : 3, c.v, W, hard ? 0.95 : 0.6)); } },
  { id: 'scurve', level: 2, build: ({ c, hard, n }) => { c.add(...S.sCurve(n, hard ? 65 : 45, hard ? 34 : 60, c.v * (hard ? 1 : 1.1), W, hard ? 18 : 12)); } },
  { id: 'udip', level: 2, build: ({ c, hard, n }) => { c.add(...S.uDip(n, hard ? 22 : 12, c.v, W)); } },
  { id: 'loop', level: 3, build: ({ c, hard, n }) => {
    c.straight(n + '_pad', 30, hard ? {} : { boost: 0.3 }); c.add(...S.loop(n, 1, hard ? 7 : W));
    if (hard) { c.straight(n + '_mid', 26); c.add(...S.loop(n + 'b', -1, 7, 6.5, 21)); }
  } },
  { id: 'pipe', level: 4, build: ({ c, hard, n }) => { c.add(...S.pipe(n, hard ? 170 : 110, hard ? 40 : 0, 0, hard ? 3.6 : 4.4, W)); } },
  { id: 'platforms', level: 5, build: ({ c, hard, n }) => { c.add(...S.platforms(n, hard ? 5 : 3, hard ? 26 : 38, hard ? 9 : 6, hard ? 1.1 : 0.9, hard ? 7 : W)); } },
  { id: 'helix', level: 6, build: ({ c, hard, n }) => { c.add(...S.helix(n, hard ? 2 : 1, -13, 1, c.v, hard ? 7.5 : W)); } },
  { id: 'climb', level: 18, build: ({ c, hard, n }) => { c.add(...S.helix(n, hard ? 2 : 1, 12, -1, c.v, hard ? 7.5 : W)); } },
  { id: 'split', level: 7, build: ({ c, hard, n }) => { c.add(...S.split(n, hard ? 3.6 : 4.8, hard ? 4.5 : 3, hard ? 90 : 70, W)); } },
  { id: 'wallride', level: 8, build: ({ c, hard, n }) => { c.add(...S.wallRide(n, hard ? 150 : 90, hard ? 68 : 52, c.v, W)); } },
  { id: 'coaster', level: 9, build: ({ c, hard, n }) => { c.add(...S.coaster(n, hard ? [16, 11, 7, 5] : [10, 6], c.v, hard ? 7.5 : W)); } },
  { id: 'descent', level: 10, build: ({ c, hard, n }) => { c.add(...S.descent(n, hard ? 3 : 2, hard ? 20 : 13, c.v, W, hard ? 0.7 : 0.5)); } },
  { id: 'zigzag', level: 11, build: ({ c, hard, n }) => { c.add(...S.zigzag(n, hard ? 5 : 4, hard ? 72 : 48, c.v, W, hard ? 24 : 18, hard ? 22 : 30)); } },
  { id: 'tunnel', level: 12, build: ({ c, hard, n }) => { c.add(...S.pipe(n, hard ? 200 : 150, hard ? 75 : 45, hard ? 9 : 5, hard ? 3.6 : 4.4, W)); } },
  { id: 'twisted', level: 13, build: ({ c, hard, n }) => { c.add(...S.twisted(n, hard ? 130 : 110, hard ? 24 : 14, hard ? 2 : 1, hard ? 5.5 : 7, W)); } },
  { id: 'intertwined', level: 14, build: ({ c, hard, n }) => { c.add(...S.intertwined(n, hard ? 14 : 12, c.v, hard ? 7 : W)); } },
  { id: 'rocker', level: 15, build: (x) => {
    const N = x.hard ? 4 : 2;
    x.c.add(...S.movingDecks(x.n, N, 24, 0, 0, W));
    for (let i = 0; i < N; i++) x.put(`${x.n}_${i + 1}`, 0.5, 'rocker', { size: x.hard ? 13 : 8, period: x.hard ? 5 : 6, phase: i * (x.hard ? 1.1 : 3), len: 24 });
  } },
  { id: 'angular', level: 17, build: ({ c, hard, n }) => { c.add(...S.angular(n, hard ? 4 : 3, hard ? 84 : 50, c.v, hard ? W : W + 2, hard ? 22 : 14)); } },
  // ---- road materials
  ...(['wood', 'metal', 'glass', 'turbo', 'dirt', 'ice', 'rainbow'] as const).map((surface): Piece => ({ id: surface, level: 1, build: ({ c, hard, n }) => {
    if (surface === 'turbo') for (let i = 0; i < (hard ? 4 : 2); i++) c.straight(`${n}_${i}`, 12, { surface, boost: 0.4 });
    else if (hard) c.add(...S.sCurve(n, 50, 45, c.v, W, 16).map((s) => ({ ...s, surface }))); else c.straight(n, 80, { surface });
  } })),
  { id: 'bouncer', level: 4, build: (x) => lane(x, x.hard ? 190 : 110, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.2 + i * 0.3, 'bouncer', { size: x.hard ? 2 : 0 }); }) },
  // ---- obstacles
  { id: 'cones', level: 2, build: (x) => lane(x, 90, (s) => { for (let i = 0; i < (x.hard ? 9 : 5); i++) x.put(s, 0.12 + (i * 0.8) / (x.hard ? 9 : 5), 'cone', { x: (i % 2 ? 1 : -1) * (x.hard ? 1.7 : 2.2) }); }) },
  { id: 'slider', level: 3, build: (x) => lane(x, x.hard ? 180 : 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, (x.hard ? 0.32 : 0.4) + i * 0.27, 'slider', { size: x.hard ? 0.05 : 0, period: x.hard ? 4.8 : 6, phase: i * 1.7, wild: x.hard ? i + 1 : 0 }); }) },
  { id: 'ball', level: 4, build: (x) => lane(x, 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.4 + i * 0.2, 'ball', { size: x.hard ? 0.8 : 0, period: x.hard ? 4.4 : 5, phase: i * 1.3, wild: x.hard ? i + 1 : 0 }); }) },
  { id: 'liftfan', level: 5, build: (x) => {
    const g = x.hard ? 44 : 26, up = x.hard ? 0.5 : 0;
    x.c.straight(x.n + '_run', 40).add(
      { name: x.n, len: g, width: W, section: 'none', fallBelow: 10 }, { name: x.n + '_land', len: 60, width: W, startDrop: up ? 0.4 : 1.2, fallBelow: 14 });
    x.put(x.n, 0.5, 'liftfan', { size: up, len: g + 4 });
  } },
  { id: 'pillar', level: 6, build: (x) => lane(x, 130, (s) => {
    const rows = x.hard ? 4 : 2;
    for (let i = 0; i < rows; i++) for (const k of x.hard ? [-1, 0, 1] : [i % 2 ? 1 : -1])
      x.put(s, 0.35 + (i * 0.55) / rows, 'pillar', x.hard ? { x: k * 2.9, period: 4.4, phase: i * 0.9, wild: i + 1, lane: k + 1 } : { x: k * 2.9, period: 5.4, phase: i * 0.9 + k * 0.5 });
  }) },
  { id: 'gate', level: 7, build: (x) => lane(x, x.hard ? 230 : 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.36 + i * 0.27, 'gate', { period: x.hard ? 4.6 : 6, phase: i * 1.5, wild: x.hard ? i + 1 : 0 }); }) },
  { id: 'hammers', level: 8, build: (x) => lane(x, 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.4 + i * 0.25, 'hammers', { period: x.hard ? 4 : 5, phase: i * 1.2, wild: x.hard ? i + 1 : 0 }); }) },
  { id: 'drum', level: 9, build: (x) => lane(x, 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.4 + i * 0.22, 'drum', { period: x.hard ? 5 : 6, phase: i * 1.4, wild: x.hard ? i + 1 : 0 }); }) },
  { id: 'crossbar', level: 11, build: (x) => lane(x, 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.4 + i * 0.25, 'crossbar', { side: i % 2 ? -1 : 1, size: x.hard ? 0.04 : -0.06, period: x.hard ? 4 : 5.6, phase: i * 0.8, wild: x.hard ? 1 : 0 }); }) },
  { id: 'sidefan', level: 13, build: (x) => lane(x, 130, (s) => { const N = x.hard ? 3 : 1; for (let i = 0; i < N; i++) x.put(s, 0.4 + i * 0.22, 'sidefan', { side: i % 2 ? -1 : 1, size: x.hard ? 1.6 : 0, period: x.hard ? 3.4 : 0, phase: i, wild: x.hard ? i + 1 : 0 }); }) },
  { id: 'tilter', level: 16, build: (x) => {
    const N = x.hard ? 4 : 2;
    x.c.add(...S.movingDecks(x.n, N, 28, x.hard ? 7 : 5, 0.9, W));
    x.c.add({ name: x.n + '_land', len: 30, width: W, startDrop: 0.9 });
    for (let i = 0; i < N; i++) x.put(`${x.n}_${i + 1}`, 0.5, 'tilter', { size: x.hard ? 15 : 8, period: x.hard ? 6.4 : 9, phase: i * 1.7, len: 28, wild: x.hard ? 1 + (i % 3) : 0 });
  } },
  { id: 'tile', level: 19, build: (x) => {
    const rows = x.hard ? 7 : 4, L = 8;
    x.c.add(...S.movingDecks(x.n, rows, L, 0, 0, W));
    for (let i = 0; i < rows; i++) for (const k of [-1, 1]) x.put(`${x.n}_${i + 1}`, 0.5, 'tile', { x: k * W / 4, width: W / 2, len: L, period: x.hard ? 4.6 : 6, phase: (k > 0 ? 0.5 : 0) * (x.hard ? 4.6 : 6) - i * 0.25 });
  } },
];

export function pieceLevel(id: string): (LevelConfig & { look: Look }) | null {
  const m = /^piece-([a-z]+?)(-easy|-hard)?$/.exec(id);
  if (id !== 'pieces' && !(m && PIECES.some((p) => p.id === m[1]))) return null;
  const p = m && PIECES.find((q) => q.id === m[1]);
  return {
    id, name: p ? p.id : 'All pieces', seed: 5, medals: { gold: 0, silver: 0, bronze: 0 }, look: LOOKS[(p ? p.level : 1) - 1],
  };
}

export function buildPieces(cfg: LevelConfig): GeneratedLevel {
  const m = /^piece-([a-z]+?)(-easy|-hard)?$/.exec(cfg.id), list = m ? PIECES.filter((p) => p.id === m[1]) : PIECES;
  const c = new Composer(W), places: Place[] = [], hosts: { name: string; first: number; last: number }[] = [];
  c.straight('start', 60, { checkpoint: true }).straight('runup', 60);
  for (const p of list) for (const hard of m?.[2] ? [m[2] === '-hard'] : [false, true]) {
    const n = `${p.id}_${hard ? 'hard' : 'easy'}`, k0 = places.length;
    c.checkpoint('cp_' + n, 34);
    if (c.v < 24) c.straight(n + '_run', 40);
    const first = c.segs.length;
    p.build({ c, hard, n, put: (seg, u, kind, o = {}) => { places.push({ seg, u, o: { ...o, kind } }); } });
    if (places.length > k0) hosts.push({ name: n, first, last: c.segs.length - 1 });
    c.straight(n + '_out', 34);
  }
  c.finish();

  const F = flattenFrames(c.segs), v = speedProfile(F.frames, (i) => F.gap[i] === 1, (i) => F.boost[i] === 1);
  const el: LevelElements = { obstacles: [], rings: [] as Ring[], boosts: [], sections: [] };
  for (const q of places) {
    const si = c.segs.findIndex((s) => s.name === q.seg), frame = Math.round(F.first[si] + (F.last[si] - F.first[si]) * q.u);
    el.obstacles.push({ frame, x: 0, side: 1, phase: 0, period: 0, width: F.frames[frame].width, yaw: 0, size: 0, ...q.o } as ObstacleSpec);
  }
  for (const h of hosts) {
    const f0 = F.first[h.first], f1 = F.last[h.last], obs = el.obstacles.filter((o) => o.frame >= f0 && o.frame <= f1);
    const wheels = obs.filter((o) => o.kind !== 'liftfan' && o.kind !== 'sidefan' && o.kind !== 'bouncer' && o.kind !== 'rocker' && o.kind !== 'tilter');
    el.sections.push({ name: h.name, f0, f1, kinds: obs[0]?.kind ?? '', v: v[f0], check: checkSection(F.frames, { f0, f1, obstacles: wheels }, Math.max(8, v[f0])), removed: 0 });
  }
  c.segs.forEach((s, si) => { if (s.boost !== undefined) { const f = Math.round(F.first[si] + (F.last[si] - F.first[si]) * s.boost); el.boosts.push({ frame: f, x: 0, len: 5, w: (s.width ?? W) - 2 }); } });
  return { segments: c.segs, predictedSec: c.t, jumps: c.jumps, log: [], elements: el };
}
