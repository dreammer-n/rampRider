/**
 * EVERY economy value in one place (M8): earnings, prices, ad counts, rewards, caps and timers. Tune by playing; nothing
 * else in the code holds a price or a cap. The currency is "cash" on screen ($), `coins` in code and saves.
 *
 * Fairness rules (GAME_DESIGN "Monetisation"): items are cosmetic or change feel only, never raw speed; ads are always
 * opt-in with a clear way to decline, and the reward / preview is shown before any "watch ad".
 */

// ------------------------------------------------------------------ earning
export const EARN = {
  /** every finish */
  finish: 25,
  /** medal bonus, paid once per rank reached on a level (an upgrade pays the difference): none, bronze, silver, gold */
  medal: [0, 10, 20, 40],
  /** cash bills on the track: value of one bill, and how many a level gets (deterministic per level seed) */
  trackCash: 1,
  trackCashPerLevel: 15,
  /** stunts: 1 per this many banked stunt points; a PERFECT landing adds `perfect` */
  stuntPointsPerCoin: 100,
  perfect: 5,
  // short levels (2026-12-25, approved): half of what a long level paid, so cash per minute stays about the same
};

// ------------------------------------------------------------------ prices (shop). An item names its tier in catalog.json.
/** coins: price in cash (0 = not for cash). ads: rewarded views that unlock it instead (0 = no ad route). */
export interface PriceTier { coins: number; ads: number; }
export const PRICE: Record<string, PriceTier> = {
  free:         { coins: 0,    ads: 0 },
  colour:       { coins: 300,  ads: 1 },   // suit colour, helmet colour
  small_colour: { coins: 200,  ads: 1 },   // gloves, boots, rims
  helmet_design:{ coins: 500,  ads: 2 },
  livery:       { coins: 800,  ads: 2 },
  move_s:       { coins: 600,  ads: 2 },   // celebrations
  move_m:       { coins: 800,  ads: 2 },
  move_l:       { coins: 1000, ads: 3 },
  ad_only_5:    { coins: 0,    ads: 5 },   // reward items: ad views only (progress saved)
  stunt_pose:   { coins: 1000, ads: 3 },
  trail:        { coins: 600,  ads: 2 },
  new_bike:     { coins: 3000, ads: 0 },   // cash only ("try with ad" for one run)
  fun_rider:    { coins: 5000, ads: 0 },
  fun_rider_ad: { coins: 0,    ads: 5 },
  rider:        { coins: 2500, ads: 0 },
  plate:        { coins: 400,  ads: 1 },
  // bundles: priced as a set, about 25 % under the parts
  bundle_s:     { coins: 1400, ads: 0 },
  bundle_m:     { coins: 1800, ads: 0 },
};

/** Hide every COMING SOON placeholder (riders, new bikes, stunt poses, …) from the shop and the title's FEATURED. */
export const SHOW_COMING_SOON = true;

// ------------------------------------------------------------------ power-ups (one run each)
/**
 * boosted: a run using it is a BOOSTED RUN (counts for finishing and cash, NOT for medals, best times or the leaderboard).
 * magnetRadius: pickup radius (m) with the magnet; normal pickups use PICKUP_RADIUS.
 */
export const POWERUP = {
  magnet:  { coins: 60,  ads: 1, boosted: false },
  double:  { coins: 100, ads: 1, boosted: false },
  revive:  { coins: 80,  ads: 1, boosted: true },
  shield:  { coins: 120, ads: 1, boosted: true },
  nitro:   { coins: 90,  ads: 1, boosted: true },
};
export type PowerupId = keyof typeof POWERUP;
export const PICKUP_RADIUS = 1.6;
export const MAGNET_RADIUS = 7;
/** nitro start: extra speed (m/s) at GO, capped like a boost pad */
export const NITRO = { dv: 9, cap: 40 };

// ------------------------------------------------------------------ rewarded placements
export const REWARDED = {
  /** results: DOUBLE the run's cash, once per finish */
  double: true,
  /** revive at the crash spot instead of the last checkpoint: once per run; prompt shown this long (real s) */
  revivePerRun: 1,
  revivePromptSec: 4,
  /** skip a level after this many failed attempts on it (restart / exit without finishing) */
  skipAfterFails: 3,
  /** "try for one run": once per item per day */
  tryPerItemPerDay: 1,
  /** title FREE CASH: cash per ad, views per day */
  freeCash: 75,
  freeCashPerDay: 5,
  /** results "Try a new celebration": at most once per this many finishes, never two finishes in a row */
  tryCelebrationEvery: 3,
};

/** Daily reward: day 1..7 of the streak (day 7 is the big one, then it starts again). x2 with a rewarded ad. Missing
 *  one day keeps the streak ("resets gently"); missing two or more starts again at day 1. */
export const DAILY = { cash: [50, 60, 75, 90, 110, 130, 300], graceDays: 1, adMultiplier: 2 };

// ------------------------------------------------------------------ interstitials
/**
 * Timing is Bridge's (playgama-bridge-config.json: initialInterstitialDelay 60 s, minimumDelayBetweenInterstitial
 * 90 s); the web stand-in mimics the same numbers. The game's own rules are placement rules: at natural breaks only
 * (NEXT, RETRY / RESTART, RIDE from a menu, back to the menu); never while riding or crashed. No timing rules of our own
 * (Bridge required step 7: Bridge alone decides how often). The first 60 s are ad-free through Bridge's initial delay.
 */
export const INTERSTITIAL = { initialDelaySec: 60, minGapSec: 90 };

/** First gold medal in the game: one random locked celebration, free. */
export const FIRST_GOLD_GIFT = true;
