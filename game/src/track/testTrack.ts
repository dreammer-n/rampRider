import { slopeProfile, smooth, type Segment } from './path';

/**
 * Milestone 1 test track (temporary, hand-placed kit pieces):
 * straight → flat curve → banked curve → kicker → mega ramp (climb, deck, drop-in, lip, gap, landing) → half-pipe → finish.
 * Jump numbers come from a point-mass check: lip speed settles near 30 m/s (≈108 km/h, drag limited),
 * lip 15°, 20 m gap, landing grade 0.6 for 66 m then easing out over 44 m. In-game a 30 m/s lip touches down
 * ≈ 65 m down the landing with ~24° mismatch (absorbed); exact landing fitting is the M3 validator's job.
 */
const deg = Math.PI / 180;

const LIP_LEN = 12, LIP_GRADE = Math.tan(15 * deg);
const LAND_LEN = 110, LAND_G = 0.6, LAND_F = 0.6;
// drop-in: 22 m down, 0.5 grade, crest curvature 0.012 /m (stays planted up to ~33 m/s), bottom 0.02 /m
const DROP = slopeProfile(22, 0.5, 0.012, 0.02);

function landing(u: number): number {
  const x = u * LAND_LEN, xs = LAND_LEN * LAND_F;
  if (x <= xs) return -LAND_G * x;
  const L2 = LAND_LEN - xs, v = (x - xs) / L2;
  return -LAND_G * xs - LAND_G * L2 * (v - (v * v * v) / 3);
}

export const TEST_TRACK: Segment[] = [
  { name: 'start', len: 50, width: 10, checkpoint: true },
  { name: 'curve_flat', len: 45 * (Math.PI / 2), turn: 90 * deg, width: 10 },
  { name: 'straight_2', len: 30, width: 10, checkpoint: true },
  { name: 'curve_banked', len: 35 * (120 * deg), turn: -120 * deg, bank: 26 * deg, width: 11 },
  { name: 'kicker', len: 34, width: 10, checkpoint: true, kicker: { at: 0.4, length: 7, height: 1.3, width: 4.5 } },
  { name: 'approach', len: 40, width: 12 },
  { name: 'mega_climb', len: 90, width: 12, height: (u) => 14 * smooth(u), checkpoint: true },
  { name: 'mega_deck', len: 12, width: 12, checkpoint: true },
  { name: 'mega_drop', len: DROP.len, width: 12, height: DROP.height },
  { name: 'mega_lip', len: LIP_LEN, width: 12, height: (u) => (LIP_GRADE * LIP_LEN * u * u) / 2 },
  { name: 'mega_gap', len: 20, section: 'none' },
  { name: 'mega_landing', len: LAND_LEN, width: 14, startDrop: 1.5, height: landing },
  { name: 'runout', len: 30, width: 10, checkpoint: true },
  { name: 'halfpipe', len: 70, width: 10, section: 'halfpipe' },
  { name: 'finish', len: 30, width: 10, checkpoint: true },
];
