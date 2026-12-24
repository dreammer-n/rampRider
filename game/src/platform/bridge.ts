import type { PlaygamaBridge } from '@playgama/bridge';
import type { Cb, Platform } from './Platform';

/**
 * Playgama Bridge implementation (production build). The SDK is bundled locally: Bridge's own Vite plugin (mode
 * 'local') copies node_modules/@playgama/bridge/dist/playgama-bridge.js next to index.html and puts its <script> first
 * in <head>; playgama-bridge-config.json sits beside it (public/). Names below are from the SDK 2.5.3 typings and
 * wiki.playgama.com (bridge-sdk/api, platform, advertisement, storage, leaderboards), checked 2026-12-14.
 *
 * - No Page Visibility API here: Bridge's PAUSE_STATE_CHANGED covers tab switches, minimising and host overlays.
 * - Ads: INTERSTITIAL_STATE_CHANGED / REWARDED_STATE_CHANGED. 'loading' and 'opened' count as open (game paused, muted,
 *   input blocked); 'closed' and 'failed' close it. The reward is granted only if 'rewarded' was seen.
 * - Storage: Bridge picks platform cloud or local storage itself and batches writes (flush() pushes them).
 */
const LEADERBOARD_ID = 'total_stunt_score';
/** A host that never leaves 'loading' must not freeze the game: treat it as failed after this long. */
const LOADING_TIMEOUT_MS = 12000;
/** Hosts differ in whether 'rewarded' arrives before or right after 'closed'. */
const REWARD_GRACE_MS = 400;

const LOAD_EVENTS = ['load_timing', 'load_interrupted'];

type AdKind = 'interstitial' | 'rewarded';
interface PendingAd { kind: AdKind; rewarded: boolean; done: (rewarded: boolean) => void; timer: number; }

export class BridgePlatform implements Platform {
  name = 'bridge';
  private b: PlaygamaBridge;
  private pauseCbs: Cb[] = [];
  private resumeCbs: Cb[] = [];
  private audioCbs: ((on: boolean) => void)[] = [];
  private adCbs: ((open: boolean) => void)[] = [];
  private readySent = false;
  private adOpen = false;
  private pending: PendingAd | null = null;
  private lastScore = -1;

  constructor() {
    this.b = (window as unknown as { bridge: PlaygamaBridge }).bridge;
  }

  async init(): Promise<void> {
    const b = this.b;
    b.gameVersion = __GAME_VERSION__;   // before initialize: error reports and events carry it
    await b.initialize();
    this.name = b.platform.id;
    const E = b.EVENT_NAME;
    b.platform.on(E.PAUSE_STATE_CHANGED, (paused: boolean) => { for (const cb of paused ? this.pauseCbs : this.resumeCbs) cb(); });
    b.platform.on(E.AUDIO_STATE_CHANGED, (on: boolean) => { for (const cb of this.audioCbs) cb(!!on); });
    b.advertisement.on(E.INTERSTITIAL_STATE_CHANGED, (s: string) => this.onAdState('interstitial', s));
    b.advertisement.on(E.REWARDED_STATE_CHANGED, (s: string) => this.onAdState('rewarded', s));
    console.info(`[platform:bridge] ${b.version} on ${b.platform.id}, lang ${b.platform.language}, `
      + `interstitial ${b.advertisement.isInterstitialSupported}, rewarded ${b.advertisement.isRewardedSupported}, `
      + `leaderboards ${b.leaderboards.type}`);
  }

  loadingProgress(p: number): void { this.b.setGameLoadingProgress(Math.round(Math.min(1, Math.max(0, p)) * 100)); }

  gameReady(): void {
    if (this.readySent) return;
    this.readySent = true;
    void this.b.platform.sendMessage(this.b.PLATFORM_MESSAGE.GAME_READY).catch(() => {});
  }

  onPause(cb: Cb): void { this.pauseCbs.push(cb); }
  onResume(cb: Cb): void { this.resumeCbs.push(cb); }
  isAudioEnabled(): boolean { return this.b.platform.isAudioEnabled; }
  onAudioEnabledChange(cb: (enabled: boolean) => void): void { this.audioCbs.push(cb); }

  async storageGet(keys: string[]): Promise<Record<string, string | null>> {
    const out: Record<string, string | null> = {};
    // tryParseJson = false: we store JSON text and parse (and repair) it ourselves
    const vals = await this.b.storage.get(keys, false) as unknown[];
    keys.forEach((k, i) => { const v = vals?.[i]; out[k] = typeof v === 'string' ? v : v == null ? null : JSON.stringify(v); });
    // one-time import of a save from the plain web build (same origin, local hosting only; never on a real platform,
    // where the game reads and writes through Bridge storage alone). It is written back through Bridge on the next save.
    if (this.name === 'standalone' || this.name === 'mock') for (const k of keys) {
      if (out[k] != null) continue;
      try { out[k] = localStorage.getItem('rr_' + k); } catch { /* blocked */ }
      if (out[k] != null) console.info(`[platform:bridge] imported web save '${k}'`);
    }
    return out;
  }
  async storageSet(key: string, value: string): Promise<void> {
    try { await this.b.storage.set(key, value); } catch (e) { console.warn('[platform:bridge] storage.set failed', e); }
  }
  storageFlush(): void { void this.b.storage.flush().catch(() => {}); }

  interstitialSupported(): boolean { return this.b.advertisement.isInterstitialSupported; }
  rewardedSupported(): boolean { return this.b.advertisement.isRewardedSupported; }

  showInterstitial(placement: string): Promise<void> {
    if (!this.interstitialSupported() || this.pending) return Promise.resolve();
    return new Promise((res) => {
      this.start('interstitial', () => res());
      this.b.advertisement.showInterstitial(placement);
    });
  }

  showRewarded(placement: string): Promise<boolean> {
    if (!this.rewardedSupported() || this.pending) return Promise.resolve(false);
    return new Promise((res) => {
      this.start('rewarded', res);
      this.b.advertisement.showRewarded(placement);
    });
  }

  onAdStateChange(cb: (open: boolean) => void): void { this.adCbs.push(cb); }

  /** Off by default (2026-12-23): only the load-time events, and only on Playgama's own platform. Bridge's own events are
   *  off everywhere else too (`sendAnalyticsEvents: false` in playgama-bridge-config.json). */
  track(event: string, data: Record<string, string | number | boolean>): void {
    if (this.b.platform.id !== 'playgama' || !LOAD_EVENTS.includes(event)) return;
    try { this.b.analytics.send(event, data); } catch (e) { console.warn('[platform:bridge] analytics.send failed', e); }
  }

  leaderboardSupported(): boolean { return this.b.leaderboards.type !== 'not_available'; }
  sendScore(n: number): void {
    n = Math.max(0, Math.round(n));
    if (!this.leaderboardSupported() || n === this.lastScore) return;
    this.lastScore = n;
    void this.b.leaderboards.setScore(LEADERBOARD_ID, n).catch((e: unknown) => console.warn('[platform:bridge] setScore failed', e));
  }

  language(): string { return (this.b.platform.language || 'en').slice(0, 2).toLowerCase(); }

  // ------------------------------------------------------------------ ads
  private start(kind: AdKind, done: (rewarded: boolean) => void): void {
    const p: PendingAd = { kind, rewarded: false, done, timer: 0 };
    this.pending = p;
    // a host that never answers (or skips silently) must not leave the game paused
    p.timer = window.setTimeout(() => { if (this.pending === p && !this.adOpenStateSeen) this.finish(p); }, LOADING_TIMEOUT_MS);
    this.adOpenStateSeen = false;
    this.setOpen(true);
  }
  private adOpenStateSeen = false;

  private onAdState(kind: AdKind, state: string): void {
    const p = this.pending;
    if (state === 'opened') this.adOpenStateSeen = true;
    if (state === 'loading' || state === 'opened') {
      if (!p) this.setOpen(true);        // an ad the host opened by itself (autoShow): still pause and mute
      return;
    }
    if (state === 'rewarded') { if (p && p.kind === kind) p.rewarded = true; return; }
    if (state !== 'closed' && state !== 'failed') return;
    if (!p) { this.setOpen(false); return; }
    if (p.kind !== kind) return;
    if (state === 'closed' && kind === 'rewarded' && !p.rewarded) {
      // some hosts send 'rewarded' just after 'closed'
      window.setTimeout(() => this.finish(p), REWARD_GRACE_MS);
      return;
    }
    this.finish(p);
  }

  private finish(p: PendingAd): void {
    if (this.pending !== p) return;
    clearTimeout(p.timer);
    this.pending = null;
    this.setOpen(false);
    p.done(p.rewarded);
  }

  private setOpen(open: boolean): void {
    if (open === this.adOpen) return;
    this.adOpen = open;
    for (const cb of this.adCbs) cb(open);
  }
}

export function isBridgeAvailable(): boolean {
  return typeof (window as unknown as { bridge?: unknown }).bridge !== 'undefined' && !new URLSearchParams(location.search).has('web');
}
