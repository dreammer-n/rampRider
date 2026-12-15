import type { Medal } from './Race';
import { EARN } from './economyConfig';
import { MEDAL_RANK, type FinishRecord, type SaveData } from './save';

/**
 * Cash for a finished run (values in economyConfig.ts EARN):
 *  - finish: EARN.finish every finish
 *  - medal bonus for the medal of this run (bronze / silver / gold), every finish; not on a BOOSTED RUN
 *  - track cash: bills picked up on the track
 *  - stunts: 1 per EARN.stuntPointsPerCoin banked points, + EARN.perfect per PERFECT landing (counted live by Stunts)
 *  - DOUBLE CASH power-up: the whole run's cash ×2
 * A typical level pays ~120–220.
 */
export interface Payout { stunts: number; track: number; finish: number; medal: number; multiplier: number; total: number; }

export function payout(save: SaveData, medal: Medal, stuntCoins: number, trackCoins: number, opts: { boosted: boolean; double: boolean }, _rec?: FinishRecord): Payout {
  const rank = opts.boosted ? 0 : MEDAL_RANK[medal ?? ''] ?? 0;
  const p: Payout = { stunts: stuntCoins, track: trackCoins, finish: EARN.finish, medal: EARN.medal[rank], multiplier: opts.double ? 2 : 1, total: 0 };
  p.total = (p.stunts + p.track + p.finish + p.medal) * p.multiplier;
  save.wallet += p.total;
  return p;
}
