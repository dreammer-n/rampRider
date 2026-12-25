import type { Segment } from '../track/path';
import { generateLevel, type GeneratedLevel, type LevelConfig } from '../track/generator';
import { TEST_TRACK } from '../track/testTrack';
import LEVELS_JSON from './levels.json';
import { buildPieces, pieceLevel } from '../dev/pieceTrack';

/** Level list (TECH_PLAN "Level generation"): fixed seeds + configs; medal times come from the validator runs. */
export const LEVELS = LEVELS_JSON as unknown as LevelConfig[];

/** The Milestone 1 test track (hand-placed; kept for the test / benchmark scripts: ?level=test). */
const TEST: LevelConfig = {
  id: 'test', name: 'Test track', seed: 0, difficulty: 0, lengthSec: 0, width: [10, 10], rails: 1, checkpoints: 0,
  weights: {}, gap: [0, 0], step: [0, 0], lipDeg: [0, 0], curveDeg: [0, 0], radius: [0, 0],
  medals: { gold: 30, silver: 34, bronze: 40 }, test: true,
};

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
  const gen = __PIECES__ && /^piece/.test(cfg.id) ? buildPieces(cfg) : generateLevel(cfg);
  return { segments: gen.segments, gen };
}
