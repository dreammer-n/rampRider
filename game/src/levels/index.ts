import type { Segment } from '../track/path';
import type { GeneratedLevel, LevelConfig } from '../track/generator';
import { LOOKS } from '../track/look';
import { TEST_TRACK } from '../track/testTrack';
import LEVELS_JSON from './levels.json';
import { buildPieces, pieceLevel } from '../dev/pieceTrack';
import type { Road } from './short/road';
import * as A from './short/levels01to05';
import * as B from './short/levels06to10';
import * as C from './short/levels11to15';
import * as D from './short/levels16to20';

/**
 * Level list: the short levels (2026-12-25), hand-written in levels/short/. Names and medal times are in levels.json
 * (times from the validator runs, scripts/set_medals.mjs); level n uses the n-th colour pair of look.ts.
 * (The ten long seeded levels before them are in git: branch work/package-a.)
 */
const BUILD: (() => Road)[] = [A.level1, A.level2, A.level3, A.level4, A.level5, B.level6, B.level7, B.level8, B.level9, B.level10, C.level11, C.level12, C.level13, C.level14, C.level15, D.level16, D.level17, D.level18, D.level19, D.level20];
export const LEVELS: LevelConfig[] = LEVELS_JSON.map((l, i) => ({ ...l, look: LOOKS[i] }));

/** The Milestone 1 test track (hand-placed; kept for the test / benchmark scripts: ?level=test). */
const TEST: LevelConfig = { id: 'test', name: 'Test track', seed: 0, medals: { gold: 30, silver: 34, bronze: 40 }, test: true };

export function levelById(id: string | null): LevelConfig {
  if (id === 'test') return TEST;
  if (__PIECES__ && id && /^piece/.test(id)) { const p = pieceLevel(id); if (p) return p; }
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}

export function nextLevel(cfg: LevelConfig): LevelConfig | null {
  const i = LEVELS.indexOf(cfg);
  return i >= 0 && i + 1 < LEVELS.length ? LEVELS[i + 1] : null;
}

export function segmentsFor(cfg: LevelConfig): { segments: Segment[]; gen: GeneratedLevel | null } {
  if (cfg.test) return { segments: TEST_TRACK, gen: null };
  const gen = __PIECES__ && /^piece/.test(cfg.id) ? buildPieces(cfg) : BUILD[LEVELS.indexOf(cfg)]().level();
  return { segments: gen.segments, gen };
}
