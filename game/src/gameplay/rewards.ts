import { DAILY, FIRST_GOLD_GIFT, INTERSTITIAL, POWERUP, REWARDED, type PowerupId } from './economyConfig';
import { ITEMS, grant, owns, type CelebrationParams, type Item } from './catalog';
import type { SaveData } from './save';

/**
 * Reward and ad rules (M8 phase 3) as plain functions over the save, so they are testable without a browser
 * (scripts/rewards_test.ts). Values come from economyConfig.ts; the caller saves.
 */

/** Local calendar day number (days since 1970 in the player's time zone). */
export function dayNumber(now = Date.now()): number {
  return Math.floor((now - new Date(now).getTimezoneOffset() * 60000) / 86400000);
}
/** ms until the next local midnight */
export function msToNextDay(now = Date.now()): number {
  const d = dayNumber(now);
  return (d + 1) * 86400000 + new Date(now).getTimezoneOffset() * 60000 - now;
}

// ------------------------------------------------------------------ daily reward
export interface DailyStatus { ready: boolean; day: number; cash: number; }
/** `day`: the streak day (1..7) the next claim pays. Missing one day keeps the streak; two or more restart it. */
export function dailyStatus(save: SaveData, today = dayNumber()): DailyStatus {
  const { last, streak } = save.daily;
  const gap = last < 0 ? Infinity : today - last;
  const ready = gap >= 1;
  const cont = gap <= 1 + DAILY.graceDays;
  const day = !ready ? streak : cont && streak < 7 ? streak + 1 : 1;
  return { ready, day: Math.max(1, day), cash: DAILY.cash[Math.max(1, day) - 1] };
}
export function claimDaily(save: SaveData, doubled: boolean, today = dayNumber()): number {
  const st = dailyStatus(save, today);
  if (!st.ready) return 0;
  const cash = st.cash * (doubled ? DAILY.adMultiplier : 1);
  save.daily = { last: today, streak: st.day };
  save.wallet += cash;
  return cash;
}

// ------------------------------------------------------------------ free cash (title, rewarded)
export function freeCashLeft(save: SaveData, today = dayNumber()): number {
  return REWARDED.freeCashPerDay - (save.freeCash.day === today ? save.freeCash.count : 0);
}
export function takeFreeCash(save: SaveData, today = dayNumber()): number {
  if (freeCashLeft(save, today) <= 0) return 0;
  save.freeCash = { day: today, count: (save.freeCash.day === today ? save.freeCash.count : 0) + 1 };
  save.wallet += REWARDED.freeCash;
  return REWARDED.freeCash;
}

// ------------------------------------------------------------------ try an item for one run
export const canTry = (save: SaveData, it: Item, today = dayNumber()): boolean =>
  !it.soon && !owns(save, it.id) && it.type !== 'bundle' && save.tried[it.id] !== today;
export function markTried(save: SaveData, it: Item, today = dayNumber()): void { save.tried[it.id] = today; }

// ------------------------------------------------------------------ failed attempts, skip level
export function levelFailed(save: SaveData, id: string): number { save.fails[id] = (save.fails[id] ?? 0) + 1; return save.fails[id]; }
/** The skip offer: after enough failed attempts on a level that isn't cleared or skipped yet. */
export const canSkip = (save: SaveData, id: string): boolean =>
  (save.fails[id] ?? 0) >= REWARDED.skipAfterFails && !save.levels[id] && !save.skipped.includes(id);
export function skipLevel(save: SaveData, id: string): void { if (!save.skipped.includes(id)) save.skipped.push(id); delete save.fails[id]; }

// ------------------------------------------------------------------ celebrations
const lockedCelebrations = (save: SaveData): Item[] =>
  ITEMS.filter((i) => i.type === 'celebration' && !i.soon && !owns(save, i.id));

/**
 * Results "Try a new celebration": decided at each finish. Offered at most once per `tryCelebrationEvery` finishes and
 * never at two finishes in a row; returns the standing celebration to play (random among the locked ones) or null.
 */
export function celebrationOffer(save: SaveData, rewarded: boolean, rnd = Math.random): Item | null {
  const o = save.celOffer;
  o.since++;
  const pool = lockedCelebrations(save).filter((i) => (i.params as CelebrationParams).kind === 'stand');
  if (!rewarded || o.last || o.since < REWARDED.tryCelebrationEvery || !pool.length) { o.last = false; return null; }
  o.since = 0;
  o.last = true;
  return pool[Math.floor(rnd() * pool.length)];
}

/** First gold medal in the game: one random locked celebration, free (once). */
export function firstGoldGift(save: SaveData, rnd = Math.random): Item | null {
  if (!FIRST_GOLD_GIFT || save.firstGold) return null;
  save.firstGold = true;
  const pool = lockedCelebrations(save);
  if (!pool.length) return null;
  const it = pool[Math.floor(rnd() * pool.length)];
  grant(save, it);
  return it;
}

// ------------------------------------------------------------------ power-ups
export function buyPowerup(save: SaveData, id: PowerupId): boolean {
  const p = POWERUP[id];
  if (save.wallet < p.coins) return false;
  save.wallet -= p.coins;
  save.powerups[id]++;
  return true;
}

// ------------------------------------------------------------------ interstitials (placement rules; timing is Bridge's)
export interface AdContext {
  /** first session of this player (no earlier launch) and the level just played is the first level */
  firstSessionFirstLevel: boolean;
  /** seconds since the last completed or attempted rewarded ad (Infinity if none this session) */
  sinceRewarded: number;
  riding: boolean;
}
export function interstitialAllowed(c: AdContext): boolean {
  return !c.riding && !c.firstSessionFirstLevel && c.sinceRewarded >= INTERSTITIAL.afterRewardedSec;
}
