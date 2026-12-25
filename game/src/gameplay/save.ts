import type { Platform } from '../platform/Platform';
import type { CameraMode } from '../camera/ChaseCamera';
import type { Medal } from './Race';
import { POWERUP, type PowerupId } from './economyConfig';
import { itemById, slotOf } from './catalog';

/**
 * Versioned save (v5): progress, medals, best times / stunt scores, coins, owned + equipped items, settings and the
 * first-launch flag. Goes through Platform storage only. Writes are debounced (`touch()`), and `flush()` writes at once
 * (pause, level end, page hide). Loading never throws: a missing save starts fresh, a corrupt one is sanitised field by
 * field (what can be read is kept), an older version is migrated. Typical size: well under 2 KB.
 *
 * Versions: v1 (M4, no onboarded / medalPaid), v2 (M5), v3 (M8 phase 1: `lang`), v4 (M8 shop / rewards: ad-unlock
 * progress, power-up stock, daily streak, free cash, try-for-a-run, failed attempts, skipped levels, celebration offers),
 * v5 (2026-12-25, short levels: every level is new, so level records of older saves are dropped; cash, items, power-ups,
 * settings, daily reward and statistics stay).
 */
export type Quality = 'low' | 'medium' | 'high' | 'auto';
/** Equip slots. Celebrations have two: the one played on the bike (finish line) and the one standing beside it (results). */
export type Slot = 'rider' | 'suit' | 'helmet' | 'gloves' | 'boots' | 'bike' | 'rims' | 'trail' | 'cel_bike' | 'cel_stand';

/**
 * Track version per level (not listed = 1). Raise it when a level's track changes: best time and splits from an older
 * version are dropped on load; medal, best stunt score, cash and unlocks stay.
 */
export const TRACK_VERSION: Record<string, number> = {};
export const trackVersion = (id: string) => TRACK_VERSION[id] ?? 1;

export interface LevelRecord { /** best time (s); 0 = none on this version of the track */ best: number; /** track version the best time was ridden on */ v?: number; medal: Medal; score?: number; coins?: number; /** checkpoint times of the best run (start not included) */ splits?: number[]; }
export interface Settings {
  music: number;          // 0..1
  sfx: number;            // 0..1
  autoThrottle: boolean;
  tilt: boolean;          // tilt steering (phones)
  sensitivity: number;    // steering sensitivity 0.5..1.5
  quality: Quality;
  camera: CameraMode;     // riding camera
}
export interface SaveData {
  v: 5;
  levels: Record<string, LevelRecord>;
  wallet: number;
  owned: string[];
  equipped: Record<Slot, string>;
  settings: Settings;
  /** false until the first launch has dropped the player straight into level 1 */
  onboarded: boolean;
  /** highest medal rank already paid out per level (medal coins are paid once per rank) */
  medalPaid: Record<string, number>;
  stats: { runs: number; finishes: number; playSec: number };
  /** ISO 639-1 language the platform reported at the last launch ('' until known). Strings are English for now. */
  lang: string;
  /** rewarded views toward an item ("2 of 3"), deleted when it unlocks */
  adProgress: Record<string, number>;
  /** power-ups in stock (one run each) */
  powerups: Record<PowerupId, number>;
  /** daily reward: local day number of the last claim (-1 never) and the streak day it paid (1..7) */
  daily: { last: number; streak: number };
  /** title FREE CASH: views today */
  freeCash: { day: number; count: number };
  /** "try for one run": local day each item was last tried */
  tried: Record<string, number>;
  /** failed attempts per level (restart / exit without finishing), reset by a finish */
  fails: Record<string, number>;
  /** levels skipped with a rewarded ad (count as cleared for unlocking, no medal / time) */
  skipped: string[];
  /** results "Try a new celebration": finishes since the last offer, offered at the previous finish */
  celOffer: { since: number; last: boolean };
  /** the first gold medal's free celebration was given */
  firstGold: boolean;
}

export const SAVE_KEY = 'save';
export const SAVE_VERSION = 5;
export const DEFAULT_EQUIP: Record<Slot, string> = {
  rider: 'rider_f01', suit: 'suit_navy', helmet: 'helmet_black', gloves: 'gloves_black', boots: 'boots_black', bike: 'bike_blue',
  rims: 'rims_silver', trail: 'trail_none', cel_bike: 'cel_fist_pump', cel_stand: 'cel_thumbs_up',
};
export const DEFAULT_SETTINGS: Settings = { music: 0.7, sfx: 0.85, autoThrottle: false, tilt: false, sensitivity: 1, quality: 'auto', camera: 'near' };
export const MEDAL_RANK: Record<string, number> = { gold: 3, silver: 2, bronze: 1 };

const emptyPowerups = () => Object.fromEntries(Object.keys(POWERUP).map((k) => [k, 0])) as Record<PowerupId, number>;

export function freshSave(): SaveData {
  return {
    v: 5, levels: {}, wallet: 0, owned: Object.values(DEFAULT_EQUIP), equipped: { ...DEFAULT_EQUIP },
    settings: { ...DEFAULT_SETTINGS }, onboarded: false, medalPaid: {}, stats: { runs: 0, finishes: 0, playSec: 0 }, lang: '',
    adProgress: {}, powerups: emptyPowerups(), daily: { last: -1, streak: 0 }, freeCash: { day: -1, count: 0 }, tried: {},
    fails: {}, skipped: [], celOffer: { since: 0, last: false }, firstGold: false,
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Items removed from the catalog → coins refunded on load (the standing slot is dances only now). */
const RETIRED: Record<string, number> = { cel_confident: 150, cel_twerk: 550 };

/** Builds a valid save from anything (old versions, partial or tampered data). Unknown fields are dropped. */
export function sanitize(raw: unknown): SaveData {
  const s = freshSave();
  if (!isObj(raw)) return s;
  if (isObj(raw.levels)) {
    for (const [id, r] of Object.entries(raw.levels)) {
      if (!isObj(r) || !/^[\w-]{1,16}$/.test(id)) continue;
      const old = Math.round(num(r.v, 1, 1e4, 1)) !== trackVersion(id), best0 = num(r.best, 0, 36000, NaN);
      if (!(best0 >= 0)) continue;
      const best = old ? 0 : best0;
      const medal = typeof r.medal === 'string' && MEDAL_RANK[r.medal] ? (r.medal as Medal) : null;
      s.levels[id] = { best, medal, score: Math.round(num(r.score, 0, 1e9, 0)), coins: Math.round(num(r.coins, 0, 1e6, 0)), v: trackVersion(id) };
      if (best && Array.isArray(r.splits) && r.splits.length <= 20 && r.splits.every((t) => typeof t === 'number' && t >= 0 && t < 36000)) s.levels[id].splits = r.splits as number[];
    }
  }
  s.wallet = Math.round(num(raw.wallet, 0, 1e9, 0));
  if (Array.isArray(raw.owned)) for (const id of raw.owned) if (typeof id === 'string' && id.length < 40 && !s.owned.includes(id)) s.owned.push(id);
  // retired catalog items (pre-M6 rework): drop them and refund their coin price
  for (const [id, refund] of Object.entries(RETIRED)) {
    const i = s.owned.indexOf(id);
    if (i >= 0) { s.owned.splice(i, 1); s.wallet += refund; }
  }
  if (isObj(raw.equipped)) for (const k of Object.keys(DEFAULT_EQUIP) as Slot[]) {
    const id = raw.equipped[k];
    if (typeof id === 'string' && s.owned.includes(id) && slotOf(itemById(id) ?? ({} as never)) === k) s.equipped[k] = id;
  }
  if (isObj(raw.settings)) {
    const r = raw.settings, d = DEFAULT_SETTINGS;
    s.settings = {
      music: num(r.music, 0, 1, d.music), sfx: num(r.sfx, 0, 1, d.sfx), autoThrottle: bool(r.autoThrottle, d.autoThrottle),
      tilt: bool(r.tilt, d.tilt), sensitivity: num(r.sensitivity, 0.5, 1.5, d.sensitivity),
      quality: (['low', 'medium', 'high', 'auto'] as const).find((q) => q === r.quality) ?? d.quality,
      camera: (['near', 'far', 'close'] as const).find((c) => c === r.camera) ?? d.camera,
    };
  }
  // v1 saves had no flag: anyone with a finished level has been onboarded
  s.onboarded = bool(raw.onboarded, Object.keys(s.levels).length > 0);
  if (isObj(raw.medalPaid)) for (const [id, r] of Object.entries(raw.medalPaid)) s.medalPaid[id] = Math.round(num(r, 0, 3, 0));
  // a medal already won was already paid (v1 had no medalPaid; until 2026-12-23 it was never written)
  for (const [id, r] of Object.entries(s.levels)) s.medalPaid[id] = Math.max(s.medalPaid[id] ?? 0, MEDAL_RANK[r.medal ?? ''] ?? 0);
  if (isObj(raw.stats)) {
    s.stats.runs = Math.round(num(raw.stats.runs, 0, 1e9, 0));
    s.stats.finishes = Math.round(num(raw.stats.finishes, 0, 1e9, 0));
    s.stats.playSec = num(raw.stats.playSec, 0, 1e9, 0);
  }
  if (typeof raw.lang === 'string' && /^[a-z]{2}$/.test(raw.lang)) s.lang = raw.lang;
  // v4 fields
  const intMap = (v: unknown, hi: number, out: Record<string, number>, key = /^[\w-]{1,40}$/) => {
    if (isObj(v)) for (const [k, n] of Object.entries(v)) { const x = Math.round(num(n, 0, hi, -1)); if (x >= 0 && key.test(k)) out[k] = x; }
  };
  intMap(raw.adProgress, 20, s.adProgress);
  if (isObj(raw.powerups)) for (const k of Object.keys(s.powerups) as PowerupId[]) s.powerups[k] = Math.round(num(raw.powerups[k], 0, 99, 0));
  if (isObj(raw.daily)) s.daily = { last: Math.round(num(raw.daily.last, -1, 1e6, -1)), streak: Math.round(num(raw.daily.streak, 0, 7, 0)) };
  if (isObj(raw.freeCash)) s.freeCash = { day: Math.round(num(raw.freeCash.day, -1, 1e6, -1)), count: Math.round(num(raw.freeCash.count, 0, 99, 0)) };
  intMap(raw.tried, 1e6, s.tried);
  intMap(raw.fails, 999, s.fails);
  if (Array.isArray(raw.skipped)) for (const id of raw.skipped) if (typeof id === 'string' && /^[\w-]{1,16}$/.test(id) && !s.skipped.includes(id)) s.skipped.push(id);
  if (isObj(raw.celOffer)) s.celOffer = { since: Math.round(num(raw.celOffer.since, 0, 999, 0)), last: bool(raw.celOffer.last, false) };
  // older saves: a gold medal already won means the first-gold gift moment has passed
  s.firstGold = bool(raw.firstGold, Object.values(s.levels).some((l) => l.medal === 'gold'));
  // the standing slot's default changed (M8: THUMBS UP free); everyone owns the free items
  for (const id of Object.values(DEFAULT_EQUIP)) if (!s.owned.includes(id)) s.owned.push(id);
  // older than v5: records of the long levels say nothing about the short ones
  if (!(num(raw.v, 0, 999, 0) >= 5)) { s.levels = {}; s.medalPaid = {}; s.fails = {}; s.skipped = []; }
  return s;
}

export class SaveStore {
  /** 'fresh' (no save), 'ok', 'migrated' (older version), 'repaired' (corrupt or invalid fields) */
  loadState: 'fresh' | 'ok' | 'migrated' | 'repaired' = 'fresh';
  lastBytes = 0;
  private timer = 0;
  private dirty = false;

  private constructor(private p: Platform, public data: SaveData) {}

  static async load(p: Platform): Promise<SaveStore> {
    let raw: string | null = null;
    try { raw = (await p.storageGet([SAVE_KEY]))[SAVE_KEY]; } catch { /* storage unavailable: play without saves */ }
    if (!raw) { const st = new SaveStore(p, freshSave()); st.setLang(p.language()); return st; }
    let parsed: unknown = null;
    try { parsed = JSON.parse(raw); } catch { /* corrupt */ }
    const st = new SaveStore(p, sanitize(parsed));
    const v = isObj(parsed) ? parsed.v : undefined;
    st.loadState = !isObj(parsed) ? 'repaired' : v === SAVE_VERSION ? (JSON.stringify(st.data) === JSON.stringify(parsed) ? 'ok' : 'repaired') : 'migrated';
    if (st.loadState !== 'ok') {
      console.warn(`[save] ${st.loadState} (stored v${String(v)})`);
      st.touch();
    }
    st.setLang(p.language());
    return st;
  }

  /** Stores the platform language (saved with the next write, no extra write of its own). */
  private setLang(l: string): void {
    l = (l || '').slice(0, 2).toLowerCase();
    if (/^[a-z]{2}$/.test(l) && l !== this.data.lang) { this.data.lang = l; this.dirty = true; }
  }

  /** Marks the save changed; it is written ~1.5 s after the last change. */
  touch(): void {
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 1500);
  }

  /** Writes now if anything changed (pause, level end, page hide). */
  flush(): void {
    clearTimeout(this.timer);
    if (!this.dirty) return;
    this.dirty = false;
    const json = JSON.stringify(this.data);
    this.lastBytes = json.length;
    void this.p.storageSet(SAVE_KEY, json);
  }
}

export interface FinishRecord { bestTime: boolean; bestScore: boolean; bestCoins: boolean; firstClear: boolean; prevMedalRank: number; }

/** Records a finish (time, medal, stunt score, coins of the run). Coins go to the wallet separately (economy.ts). */
export function recordFinish(save: SaveData, id: string, time: number, medal: Medal, score = 0, coins = 0, splits: readonly number[] = []): FinishRecord {
  time = Math.round(time * 1000) / 1000;
  const sp = splits.map((t) => Math.round(t * 100) / 100);
  save.stats.finishes++;
  delete save.fails[id];
  const r = save.levels[id];
  const prevMedalRank = save.medalPaid[id] ?? 0;
  if (!r) {
    save.levels[id] = { best: time, medal, score, coins, v: trackVersion(id), splits: sp };
    return { bestTime: true, bestScore: score > 0, bestCoins: coins > 0, firstClear: true, prevMedalRank };
  }
  const out = { bestTime: time < r.best, bestScore: score > (r.score ?? 0), bestCoins: coins > (r.coins ?? 0), firstClear: false, prevMedalRank };
  if (out.bestTime || !r.best) { r.best = time; r.splits = sp; r.v = trackVersion(id); }
  if (out.bestScore) r.score = score;
  if (out.bestCoins) r.coins = coins;
  if ((MEDAL_RANK[medal ?? ''] ?? 0) > (MEDAL_RANK[r.medal ?? ''] ?? 0)) r.medal = medal;
  return out;
}
