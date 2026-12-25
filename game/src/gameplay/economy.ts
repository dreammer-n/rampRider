import type { Medal } from './Race';
import { EARN } from './economyConfig';
import { MEDAL_RANK, type FinishRecord, type SaveData } from './save';

/**
 * Cash for a finished run (values in economyConfig.ts EARN):
 *  - finish: EARN.finish every finish
 *  - medal bonus once per medal and level: a better medal later pays the difference; not on a BOOSTED RUN
 *  - track cash: bills picked up on the track
 *  - stunts: 1 per EARN.stuntPointsPerCoin banked points, + EARN.perfect per PERFECT landing (counted live by Stunts)
 *  - DOUBLE CASH power-up: the whole run's cash ×2
 * The amounts were halved with the short levels (2026-12-25): cash per minute stayed about the same.
 */
export interface Payout { stunts: number; track: number; finish: number; medal: number; multiplier: number; total: number; }

export function payout(save: SaveData, medal: Medal, stuntCoins: number, trackCoins: number, opts: { boosted: boolean; double: boolean; id?: string }, rec?: FinishRecord): Payout {
  const rank = opts.boosted ? 0 : MEDAL_RANK[medal ?? ''] ?? 0;
  const prev = rec?.prevMedalRank ?? 0;
  if (opts.id && rank > prev) save.medalPaid[opts.id] = rank;
  const p: Payout = { stunts: stuntCoins, track: trackCoins, finish: EARN.finish, medal: Math.max(0, EARN.medal[rank] - EARN.medal[prev]), multiplier: opts.double ? 2 : 1, total: 0 };
  p.total = (p.stunts + p.track + p.finish + p.medal) * p.multiplier;
  save.wallet += p.total;
  return p;
}
