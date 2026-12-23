// Game flow (M5, M8): which screen is up, what the scene behind it does, ads, rewards, saving.
//   first launch → straight into level 1 (control hints), no popups / ads / shop prompts before level 1 is finished
//   title → RIDE (next unfinished level, with the power-ups picked on the strip) / garage / levels / shop / settings,
//           left stack: daily reward, free cash (rewarded), featured item
//   ride → pause (resume / restart / settings / skip level after failed attempts / exit) · finish → results
//   results → next / retry / levels / double (rewarded) / try a new celebration (rewarded, occasional)
// Interstitials at every natural break (NEXT, RETRY / RESTART, RIDE from the menus, back to the menu), never while
// riding, never within 90 s of a rewarded ad; how often they really show is Bridge's timing (playgama-bridge-config.json:
// first one after 60 s, then at most one per 90 s – Bridge answers 'failed' to the rest, which costs nothing).
import type { Platform } from '../platform/Platform';
import type { LevelConfig } from '../track/generator';
import type { MenuCamera } from '../camera/MenuCamera';
import type { Appearance } from '../rider/appearance';
import { LEVELS, nextLevel } from '../levels';
import { DEFAULT_EQUIP, MEDAL_RANK, type SaveStore, type Settings, type Slot } from '../gameplay/save';
import { nextItemLine } from '../gameplay/goals';
import { itemById, slotOf, type BikeParams, type BundleParams, type ColorParams, type HelmetParams, type Item, type ItemType, type SuitParams } from '../gameplay/catalog';
import { canSkip, celebrationOffer, claimDaily, dailyStatus, firstGoldGift, freeCashLeft, interstitialAllowed, levelFailed, msToNextDay, skipLevel, takeFreeCash } from '../gameplay/rewards';
import type { RunMods } from './runMods';
import type { Medal } from '../gameplay/Race';
import { TitleScreen } from '../ui/screens/TitleScreen';
import { ResultsScreen, type ResultData } from '../ui/screens/ResultsScreen';
import { LevelSelectScreen } from '../ui/screens/LevelSelectScreen';
import { ItemScreen } from '../ui/screens/ItemScreen';
import { PauseScreen } from '../ui/screens/PauseScreen';
import { SettingsScreen } from '../ui/screens/SettingsScreen';
import { DailyScreen } from '../ui/screens/DailyScreen';
import { uiSound, type Screen } from '../ui/screens/Screen';
import { featuredItem, fmtWait, garageHost, shopHost, swatchOf, type ShopCtx } from './shop';
import { analytics } from '../debug/analytics';

export interface GameHost {
  platform: Platform;
  store: SaveStore;
  menuCam: MenuCamera;
  appearance: Appearance;
  mods: RunMods;
  /** rider idle / celebration clips per screen (app/riderShow.ts) */
  rider: {
    title(): void; levels(): void; garage(): void; garageTab(t: ItemType): void;
    results(m: Medal): void; preview(it: Item): void; ride(): void; react(): void;
    playStanding(it: Item): void; override: string | null;
  };
  /** cosmetic trail colour ('' = none) */
  setTrail(color: string): void;
  level(): LevelConfig;
  /** Start riding `cfg` from the start gate (rebuilds the track when it is another level). */
  ride(cfg: LevelConfig, waitForGas?: boolean): void;
  /** 'menu': bike parked and pinned, race clock stopped, HUD hidden. */
  setMode(m: 'ride' | 'menu'): void;
  /** Park the bike for a menu: on the mega deck (scenic) or where it is (results). */
  park(where: 'deck' | 'here'): void;
  setUserPause(on: boolean): void;
  /** Darken the 3D scene behind pause / settings (exposure, not a panel). */
  setDim(on: boolean): void;
  raceTime(): string;
  applySettings(s: Settings, changed?: keyof Settings): void;
  tiltAvailable(): boolean;
  requestTilt(): Promise<boolean>;
  showControlHints(): void;
}

type ScreenName = 'none' | 'title' | 'levels' | 'garage' | 'shop' | 'settings' | 'pause' | 'results' | 'daily';

export class Flow {
  readonly title = new TitleScreen();
  readonly results = new ResultsScreen();
  readonly levels = new LevelSelectScreen();
  readonly garage = new ItemScreen('garage');
  readonly shop = new ItemScreen('shop');
  readonly pause = new PauseScreen();
  readonly settings = new SettingsScreen();
  readonly daily = new DailyScreen();
  private cur: ScreenName = 'none';
  private settingsFrom: 'title' | 'pause' = 'title';
  private lastResult: ResultData | null = null;
  private doubled = false;
  /** results "try a new celebration": the offered item and whether it was tried */
  private tryItem: Item | null = null;
  private tried = false;
  /** "try for one run" item: applied on the next ride, dropped after that run */
  private trialItem: Item | null = null;
  private trialUsed = false;
  private eqView: Record<Slot, string> = { ...DEFAULT_EQUIP };
  private dailyAutoShown = false;
  /** time of the last Esc / Backspace handled here (the same key press must not also open the pause screen) */
  lastBackKey = -Infinity;
  private readonly shopCtx: ShopCtx;

  constructor(private h: GameHost) {
    const s = this.h.store;
    this.shopCtx = {
      save: () => s.data,
      saveNow: () => this.saveNow(),
      rewardedSupported: () => this.h.platform.rewardedSupported(),
      watch: (p) => { analytics.offer(p); return this.watch(p); },
      preview: (it) => this.applyItem(it, true),
      focus: (t) => this.garageCam(t),
      turn: (d) => { this.h.menuCam.angle += d; },
      react: () => this.h.rider.react(),
      trial: (it) => { this.trialItem = it; this.trialUsed = false; },
      trialId: () => this.trialItem?.id ?? '',
      nudge: () => (this.cur === 'shop' ? this.shop : this.garage).nudge(),
      openShop: (t, g, k) => this.openShop(t, g, k),
    };
    this.title.on('ride', () => { this.adGate('level_start'); this.ride(this.nextUp()); })
      .on('levels', () => this.openLevels())
      .on('garage', () => this.openGarage())
      .on('shop', () => this.openShop())
      .on('settings', () => this.openSettings('title'))
      .on('daily', () => this.openDaily())
      .on('free', () => void this.freeCash())
      .on('featured', () => { const f = featuredItem(s.data); if (f) this.openShop(f.tab, f.group, f.id); });
    this.title.strip.bind({
      stock: (id) => s.data.powerups[id] ?? 0,
      selected: (id) => this.h.mods.selected.has(id),
      toggle: (id) => this.h.mods.toggle(id),
      openShop: (id) => this.openShop('powerups', '', 'pu:' + id),
    });
    this.levels.on('back', () => this.openTitle());
    this.levels.onRide = (cfg) => { this.adGate('level_start'); this.ride(cfg); };
    this.garage.on('back', () => this.leaveItems());
    this.shop.on('back', () => this.leaveItems());
    this.daily.on('claim', () => this.claim(false)).on('claim2', () => void this.claim(true)).on('later', () => this.openTitle());
    this.settings.on('back', () => (this.settingsFrom === 'pause' ? this.openPause() : this.openTitle()));
    this.settings.onChange = (st, k) => { this.h.applySettings(st, k); s.touch(); };
    this.settings.requestTilt = () => this.h.requestTilt();
    this.pause.on('resume', () => this.resume())
      .on('restart', () => { this.failed(); this.h.setUserPause(false); this.adGate('level_start'); this.ride(this.h.level(), false, true); })
      .on('settings', () => this.openSettings('pause'))
      .on('skip', () => void this.skip())
      .on('exit', () => { this.failed(); this.h.setUserPause(false); this.h.mods.endRun(); this.adGate('menu_return'); this.openTitle(); });
    this.results.on('next', () => { const nx = nextLevel(this.h.level()); if (nx) { this.adGate('level_completed'); this.ride(nx); } })
      .on('retry', () => { this.adGate('level_start'); this.ride(this.h.level(), true, true); })
      .on('levels', () => { this.adGate('menu_return'); this.openLevels(); })
      .on('double', () => void this.double())
      .on('try', () => void this.tryCelebration());
    // Esc / Backspace = back on menu screens (Esc during a ride is pause, handled by the game)
    addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' && e.code !== 'Backspace') return;
      const back: Partial<Record<ScreenName, () => void>> = {
        levels: () => this.openTitle(), garage: () => this.leaveItems(), shop: () => this.leaveItems(), daily: () => this.openTitle(),
        settings: () => (this.settingsFrom === 'pause' ? this.openPause() : this.openTitle()), pause: () => this.resume(),
      };
      const f = back[this.cur];
      // never preventDefault on Esc (YouTube Playables: the host owns Esc); Backspace would navigate back in some browsers
      if (f) { if (e.code === 'Backspace') e.preventDefault(); this.lastBackKey = performance.now(); uiSound.play('back'); f(); }
    });
    addEventListener('pagehide', () => s.flush());
  }

  get screen(): ScreenName { return this.cur; }
  /** A menu screen (not pause) is up: the bike is parked. */
  get inMenu(): boolean { return this.cur !== 'none' && this.cur !== 'pause' && !(this.cur === 'settings' && this.settingsFrom === 'pause'); }

  /** Equipped items as shown right now (the saved ones, with a "try for one run" item on top). */
  equipped(): Record<Slot, string> {
    Object.assign(this.eqView, this.h.store.data.equipped);
    const t = this.trialItem, sl = t && slotOf(t);
    if (sl) this.eqView[sl] = t.id;
    return this.eqView;
  }

  /** After loading: first launch rides level 1 at once, later launches show the title. */
  start(): void {
    this.applyEquipped();
    this.h.applySettings(this.h.store.data.settings);
    if (!this.h.store.data.onboarded) {
      this.h.store.data.onboarded = true;
      this.h.store.touch();
      this.ride(this.h.level(), true, true); // L1 unless a debug ?level= is given; no countdown: GO on the first gas
      this.h.showControlHints();
    } else this.openTitle();
  }

  // ---------------------------------------------------------------- screens
  private showOnly(name: ScreenName, scr: Screen | null): void {
    for (const s of [this.title, this.results, this.levels, this.garage, this.shop, this.pause, this.settings, this.daily] as Screen[]) if (s !== scr) s.hide();
    this.cur = name;
  }

  /** first level finished (or skipped) at least once: popups, the daily reward and shop prompts are allowed */
  private get pastFirstLevel(): boolean { const d = this.h.store.data; return d.stats.finishes > 0 || d.skipped.length > 0; }

  openTitle(): void {
    this.endTrialIfUsed();
    this.toMenu();
    const nx = this.nextUp(), d = this.h.store.data;
    this.h.menuCam.set(1.0, 5.1, 1.25, { x: 0, y: -0.1 }, { x: -0.28, y: -0.05 });
    this.h.rider.title();
    this.showOnly('title', this.title);
    const st = dailyStatus(d), rw = this.h.platform.rewardedSupported(), f = this.pastFirstLevel ? featuredItem(d) : null;
    this.title.set({
      coins: d.wallet, next: `LEVEL ${nx.id} · ${nx.name.toUpperCase()}`,
      daily: { ready: st.ready, wait: fmtWait(msToNextDay()) },
      freeLeft: rw ? freeCashLeft(d) : -1,
      featured: f ? { name: f.name, sw: swatchOf(f) } : null,
    });
    this.title.show();
    // the daily reward opens by itself once per session – never before the first level is finished
    if (!this.dailyAutoShown && st.ready && this.pastFirstLevel) { this.dailyAutoShown = true; setTimeout(() => { if (this.cur === 'title') this.openDaily(); }, 600); }
  }

  openLevels(): void {
    this.endTrialIfUsed();
    this.toMenu();
    // looking out over the sky past the bike (the bike sits low, under the carousel)
    this.h.menuCam.set(Math.PI + 0.35, 5.5, 1.9, { x: 0, y: -0.82 }, { x: 0.5, y: -0.3 }, 1.0);
    this.h.rider.levels();
    this.showOnly('levels', this.levels);
    const d = this.h.store.data;
    const rows = LEVELS.map((cfg, i) => ({ cfg, rec: d.levels[cfg.id], unlocked: this.unlocked(i) }));
    this.levels.set(rows, d.wallet, LEVELS.indexOf(this.nextUp()));
  }

  private itemsScene(): void {
    this.endTrialIfUsed();
    this.toMenu();
    this.h.menuCam.angle = -0.55;        // front-left: she stands on the bike's left side
    this.h.rider.garage();
  }

  openGarage(): void {
    this.itemsScene();
    this.showOnly('garage', this.garage);
    this.garage.open(garageHost(this.shopCtx));
  }

  openShop(tab = 'outfits', group = '', key = ''): void {
    if (this.cur !== 'garage') this.itemsScene();
    else this.applyEquipped();
    this.showOnly('shop', this.shop);
    this.shop.open(shopHost(this.shopCtx), tab, group, key);
  }

  private leaveItems(): void { this.applyEquipped(); this.openTitle(); }

  openDaily(): void {
    const d = this.h.store.data, st = dailyStatus(d);
    this.showOnly('daily', this.daily);
    this.h.setDim(true);
    this.daily.open(d.wallet, st.day, st.cash, st.ready, fmtWait(msToNextDay()), this.h.platform.rewardedSupported());
  }

  openSettings(from: 'title' | 'pause'): void {
    this.settingsFrom = from;
    this.showOnly('settings', this.settings);
    this.h.setDim(true);
    if (from === 'title') this.h.menuCam.set(2.6, 7, 2.2, { x: 0.2, y: -1.05 }, { x: 0.55, y: -0.5 });
    this.settings.open(this.h.store.data.settings, this.h.tiltAvailable());
  }

  openPause(): void {
    this.h.setUserPause(true);
    this.h.setDim(true);
    this.h.store.flush();
    this.showOnly('pause', this.pause);
    const id = this.h.level().id, skip = this.h.platform.rewardedSupported() && canSkip(this.h.store.data, id) && !!nextLevel(this.h.level());
    if (skip) analytics.offer('skip_level');
    this.pause.open(`LEVEL ${id}`, this.h.raceTime(), skip);
  }

  /** Esc / P / pause icon during a ride (resume is the RESUME button or Esc on the pause screen). */
  requestPause(): void {
    if (this.cur === 'none' && performance.now() - this.lastBackKey > 150) this.openPause();
  }

  private resume(): void {
    this.showOnly('none', null);
    this.h.setDim(false);
    this.h.setUserPause(false);
  }

  /** R / respawn icon held while riding: start the level again at once (no ad: the player is mid-ride). */
  quickRestart(): void {
    if (this.cur !== 'none') return;
    this.failed();
    this.ride(this.h.level(), false, true);
  }

  /** Called by the game ~1.2 s after the finish line. */
  showResults(d: ResultData): void {
    const s = this.h.store.data;
    this.doubled = false;
    this.tried = false;
    this.tryItem = null;
    this.h.mods.endRun();
    // first gold medal in the game: a free celebration she plays right away; otherwise maybe "try a new celebration"
    const gift = d.medal === 'gold' && !d.boosted ? firstGoldGift(s) : null;
    if (gift) { this.h.rider.override = gift.id; d = { ...d, newCelebration: gift.name }; }
    else {
      this.tryItem = celebrationOffer(s, this.h.platform.rewardedSupported());
      if (this.tryItem) { d = { ...d, tryOffer: this.tryItem.name }; analytics.offer('try_celebration'); }
    }
    if (d.canDouble && d.coins > 0) analytics.offer('double_coins');
    this.saveNow();
    d = { ...d, nextItem: nextItemLine(s) };
    this.lastResult = d;
    this.h.setMode('menu');
    this.h.park('here');
    this.h.menuCam.set(0.75, 5.4, 1.2, { x: 0, y: -0.3 }, { x: -0.3, y: -0.05 });
    this.h.rider.results(d.medal);       // standing beside the bike (turns the orbit to face her once the clips are in)
    this.h.setDim(false);
    this.showOnly('results', this.results);
    this.results.set({ ...d, canDouble: d.canDouble && d.coins > 0 });
    if (d.unlockedNext) setTimeout(() => uiSound.play('unlock'), 1400);
    if (gift) setTimeout(() => uiSound.play('unlock'), 1700);
  }

  // ---------------------------------------------------------------- actions
  /** fresh = a new run (power-ups picked on the strip are taken from stock); false = pause RESTART (keeps what's unused). */
  ride(cfg: LevelConfig, fresh = true, waitForGas = false): void {
    if (this.trialItem) { if (this.trialUsed) this.trialItem = null; else this.trialUsed = true; }
    this.showOnly('none', null);
    this.h.setDim(false);
    this.applyEquipped();
    if (fresh) { if (this.h.mods.startRun().length) this.h.store.touch(); }
    else this.h.mods.restartAttempt();
    this.h.rider.ride();
    this.h.store.data.stats.runs++;
    this.h.store.touch();
    this.h.ride(cfg, waitForGas);
  }

  private toMenu(): void {
    this.h.setDim(false);
    if (this.inMenu && this.cur !== 'results') return;   // already parked on the deck
    this.h.setMode('menu');
    this.h.park('deck');
  }

  /** a rewarded ad: true only for a completed view (the reward is granted by the caller) */
  async watch(placement: string): Promise<boolean> {
    if (!this.h.platform.rewardedSupported()) return false;
    const ok = await this.h.platform.showRewarded(placement);
    analytics.rewarded(placement, ok);
    if (!ok) uiSound.play('error');
    return ok;
  }

  private async double(): Promise<void> {
    const d = this.lastResult;
    if (!d || this.doubled || !(await this.watch('double_coins'))) return;
    this.doubled = true;
    this.h.store.data.wallet += d.coins;
    this.saveNow();
    uiSound.play('purchase');
    this.results.set({ ...d, coins: d.coins * 2, coinsNote: 'DOUBLED', canDouble: false, nextItem: nextItemLine(this.h.store.data), tryOffer: this.tried ? undefined : d.tryOffer });
    if (this.tried && this.tryItem) this.results.setTry('tried', this.tryItem.name);
  }

  private async tryCelebration(): Promise<void> {
    const it = this.tryItem;
    if (!it) return;
    if (this.tried) { this.openShop(it.tab, it.group, it.id); return; }
    if (!(await this.watch('try_celebration'))) return;
    this.tried = true;
    this.h.rider.playStanding(it);
    this.results.setTry('tried', it.name);
  }

  private async freeCash(): Promise<void> {
    const d = this.h.store.data;
    if (freeCashLeft(d) <= 0) { uiSound.play('error'); return; }
    if (!(await this.watch('free_coins'))) return;
    if (takeFreeCash(d)) { this.saveNow(); uiSound.play('purchase'); }
    if (this.cur === 'title') this.openTitle();
  }

  private async claim(doubled: boolean): Promise<void> {
    if (doubled && !(await this.watch('daily_double'))) return;
    if (!claimDaily(this.h.store.data, doubled)) return;
    this.saveNow();
    uiSound.play('purchase');
    this.openDaily();   // today's mark ticks, then back to the title
    setTimeout(() => { if (this.cur === 'daily') this.openTitle(); }, 1100);
  }

  private async skip(): Promise<void> {
    const cur = this.h.level(), nx = nextLevel(cur);
    if (!nx || !(await this.watch('skip_level'))) return;
    skipLevel(this.h.store.data, cur.id);
    this.saveNow();
    uiSound.play('unlock');
    this.h.setUserPause(false);
    this.h.mods.endRun();
    this.ride(nx);
  }

  /** a failed attempt (restart / exit before the finish): counts toward the skip offer */
  private failed(): void { levelFailed(this.h.store.data, this.h.level().id); this.h.store.touch(); }

  private saveNow(): void { this.h.store.touch(); this.h.store.flush(); }

  private adGate(placement: string): void {
    const ok = interstitialAllowed({
      riding: false,
    });
    analytics.interstitial(placement, ok);
    if (ok) void this.h.platform.showInterstitial(placement);
  }

  // ---------------------------------------------------------------- progress helpers
  /** level i is open: the first one, or the one before it was finished or skipped */
  private unlocked(i: number): boolean {
    if (i === 0) return true;
    const d = this.h.store.data, prev = LEVELS[i - 1].id;
    return !!d.levels[prev] || d.skipped.includes(prev);
  }

  /** RIDE on the title: the first unfinished level; when all are finished, the first without gold. */
  nextUp(): LevelConfig {
    const d = this.h.store.data;
    const open = LEVELS.find((l, i) => this.unlocked(i) && !d.levels[l.id] && !d.skipped.includes(l.id));
    if (open) return open;
    return LEVELS.find((l) => (MEDAL_RANK[d.levels[l.id]?.medal ?? ''] ?? 0) < 3) ?? LEVELS[LEVELS.length - 1];
  }

  // ---------------------------------------------------------------- items
  private endTrialIfUsed(): void {
    if (this.trialItem && this.trialUsed) { this.trialItem = null; this.trialUsed = false; this.applyEquipped(); }
  }

  /** One handler per item TYPE (never per item). `preview`: a shop / garage tap (celebrations play on the turntable). */
  private applyItem(it: Item, preview = false): void {
    const a = this.h.appearance, p = it.params;
    const def = it.id === DEFAULT_EQUIP[slotOf(it) ?? 'suit'];
    switch (it.type) {
      case 'suit': a.setSuit(p as SuitParams, def); break;
      case 'helmet': a.setHelmet(p as HelmetParams, def); break;
      case 'gloves': a.setGloves(p as ColorParams); break;
      case 'boots': a.setBoots(p as ColorParams); break;
      case 'rims': a.setRims(p as ColorParams); break;
      case 'bike': a.setBike(p as BikeParams); break;
      case 'trail': this.h.setTrail((p as ColorParams).color); break;
      case 'celebration': if (preview) this.h.rider.preview(it); break;
      case 'bundle': for (const id of (p as BundleParams).items) { const x = itemById(id); if (x) this.applyItem(x, preview); } break;
      default: break;   // rider, stunt pose, plate, new bike: COMING SOON
    }
  }

  applyEquipped(): void {
    const eq = this.equipped();
    for (const k of ['suit', 'helmet', 'gloves', 'boots', 'rims', 'bike', 'trail'] as Slot[]) {
      const it = itemById(eq[k]);
      if (it) this.applyItem(it);
    }
  }

  private garageCam(t: ItemType | 'none'): void {
    const m = this.h.menuCam;
    if (t !== 'none') this.h.rider.garageTab(t);
    if (t === 'bike' || t === 'rims' || t === 'trail' || t === 'plate' || t === 'newbike') m.set(m.angle, 4.6, 1.0, { x: 0, y: -0.02 }, { x: -0.42, y: 0.08 });
    else if (t === 'helmet') m.set(m.angle, 2.0, 1.55, { x: 0, y: 0.1 }, { x: -0.42, y: 0.1 }, 1.55);
    else m.set(m.angle, 3.9, 1.25, { x: 0, y: 0.02 }, { x: -0.42, y: 0.08 }, 0.95);
  }
}
