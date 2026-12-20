import type { Cb, Platform } from './Platform';
import { INTERSTITIAL } from '../gameplay/economyConfig';

/**
 * Local dev / plain web (the dev server; `?web` forces it in a build): localStorage, Page Visibility for pause, and fake
 * ads that behave like real ones: a full-screen "FAKE AD" card for `fakeAd.ms`, then closed / skipped / failed.
 * `?ads` turns rewarded support on. Tests change `window.__fakeAd` (ms, outcome) before triggering an ad.
 * Interstitials follow the same timing Bridge enforces from playgama-bridge-config.json (first one after
 * INTERSTITIAL.initialDelaySec, then at most one per minGapSec); `?adnow` turns that off for tests.
 */
export interface FakeAdConfig { ms: number; outcome: 'complete' | 'skip' | 'fail'; }

export class WebPlatform implements Platform {
  readonly name: string = 'web';
  private pauseCbs: Cb[] = [];
  private resumeCbs: Cb[] = [];
  private adCbs: ((open: boolean) => void)[] = [];
  private readyCalled = false;
  private busy = false;
  private q = new URLSearchParams(location.search);
  readonly fake: FakeAdConfig = { ms: Number(this.q.get('fakead')) || 1200, outcome: 'complete' };
  private t0 = performance.now();
  private lastInterstitial = -Infinity;

  async init(): Promise<void> {
    (window as unknown as { __fakeAd: FakeAdConfig }).__fakeAd = this.fake;
    document.addEventListener('visibilitychange', () => {
      for (const cb of document.hidden ? this.pauseCbs : this.resumeCbs) cb();
    });
  }
  loadingProgress(_p: number): void {}
  gameReady(): void {
    if (this.readyCalled) return;
    this.readyCalled = true;
    console.info('[platform:web] gameReady');
  }
  track(event: string, data: Record<string, string | number | boolean>): void { console.info('[platform:web] track', event, JSON.stringify(data)); }
  onPause(cb: Cb): void { this.pauseCbs.push(cb); }
  onResume(cb: Cb): void { this.resumeCbs.push(cb); }
  isAudioEnabled(): boolean { return true; }
  onAudioEnabledChange(_cb: (enabled: boolean) => void): void {}
  async storageGet(keys: string[]): Promise<Record<string, string | null>> {
    const out: Record<string, string | null> = {};
    for (const k of keys) {
      try { out[k] = localStorage.getItem('rr_' + k); } catch { out[k] = null; }
    }
    return out;
  }
  async storageSet(key: string, value: string): Promise<void> {
    try { localStorage.setItem('rr_' + key, value); } catch { /* storage full or blocked */ }
  }
  storageFlush(): void {}
  interstitialSupported(): boolean { return true; }
  rewardedSupported(): boolean { return this.q.has('ads'); }
  async showInterstitial(placement: string): Promise<void> {
    const now = performance.now();
    if (!this.q.has('adnow') && (now - this.t0 < INTERSTITIAL.initialDelaySec * 1000 || now - this.lastInterstitial < INTERSTITIAL.minGapSec * 1000)) {
      console.info(`[platform:web] interstitial '${placement}' skipped: frequency limit (like Bridge)`);
      return;
    }
    this.lastInterstitial = now;
    await this.fakeAd('interstitial', placement);
  }
  async showRewarded(placement: string): Promise<boolean> { return this.fakeAd('rewarded', placement); }
  onAdStateChange(cb: (open: boolean) => void): void { this.adCbs.push(cb); }
  leaderboardSupported(): boolean { return true; }
  sendScore(n: number): void { console.info('[platform:web] score', n); }
  /** English: the language only ever comes from the platform (Playgama 3.4.2, YouTube Playables i18n), never the browser */
  language(): string { return 'en'; }

  private fakeAd(kind: string, placement: string): Promise<boolean> {
    if (this.busy) return Promise.resolve(false);
    this.busy = true;
    const { ms, outcome } = this.fake;
    console.info(`[platform:web] fake ${kind} '${placement}' ${ms} ms → ${outcome}`);
    for (const cb of this.adCbs) cb(true);
    const card = document.createElement('div');
    card.id = 'fakeAd';
    card.textContent = `FAKE ${kind.toUpperCase()} AD · ${placement}`;
    card.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#222c;color:#fff;'
      + 'font:700 20px sans-serif;letter-spacing:.1em;pointer-events:auto';
    if (outcome !== 'fail') document.body.append(card);
    return new Promise((res) => setTimeout(() => {
      card.remove();
      this.busy = false;
      for (const cb of this.adCbs) cb(false);
      res(kind === 'rewarded' && outcome === 'complete');
    }, outcome === 'fail' ? 150 : ms));
  }
}
