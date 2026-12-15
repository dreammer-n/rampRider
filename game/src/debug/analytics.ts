/**
 * Dev-only analytics (M8 phase 3): counts the numbers Playgama weighs, in the console / debug overlay only. Nothing is
 * sent anywhere (no external calls), and in a production build without ?debug every call is a no-op.
 *   - 30-second retention: the session was still open 30 s after the game became playable
 *   - level-1 completion (this session)
 *   - rewarded opt-in per placement: offered vs watched (completed)
 *   - ads per session (interstitials / rewarded)
 *   - quits right after an interstitial (page hidden within 15 s of one closing)
 */
interface Stats {
  started: number; retained30: boolean; level1Done: boolean;
  offered: Record<string, number>; watched: Record<string, number>;
  interstitials: number; rewarded: number; quitAfterInterstitial: number;
}

class Analytics {
  enabled = false;
  private s: Stats = { started: 0, retained30: false, level1Done: false, offered: {}, watched: {}, interstitials: 0, rewarded: 0, quitAfterInterstitial: 0 };
  private lastInterstitialClose = -Infinity;

  enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    addEventListener('pagehide', () => {
      if (performance.now() - this.lastInterstitialClose < 15000) { this.s.quitAfterInterstitial++; this.log('quit right after an interstitial'); }
    });
  }

  ready(): void {
    if (!this.enabled) return;
    this.s.started = performance.now();
    setTimeout(() => { if (document.visibilityState === 'visible') { this.s.retained30 = true; this.log('retained 30 s'); } }, 30000);
  }
  levelDone(id: string): void { if (this.enabled && id === '1' && !this.s.level1Done) { this.s.level1Done = true; this.log('level 1 completed'); } }
  offer(placement: string): void { if (this.enabled) this.s.offered[placement] = (this.s.offered[placement] ?? 0) + 1; }
  rewarded(placement: string, ok: boolean): void {
    if (!this.enabled) return;
    this.s.rewarded++;
    if (ok) this.s.watched[placement] = (this.s.watched[placement] ?? 0) + 1;
    this.log(`rewarded '${placement}' ${ok ? 'completed' : 'not completed'}`);
  }
  interstitial(placement: string, shown: boolean): void {
    if (!this.enabled) return;
    if (shown) { this.s.interstitials++; this.lastInterstitialClose = performance.now(); }
    this.log(`interstitial '${placement}' ${shown ? 'requested' : 'blocked by placement rules'}`);
  }

  /** one line for the debug overlay */
  line(): string {
    if (!this.enabled) return '';
    const s = this.s, opt = Object.keys({ ...s.offered, ...s.watched }).map((k) => `${k} ${s.watched[k] ?? 0}/${s.offered[k] ?? 0}`).join(' ');
    return `analytics: 30s ${s.retained30 ? 'yes' : 'no'}  L1 ${s.level1Done ? 'done' : '-'}  ads i${s.interstitials} r${s.rewarded}  quitAfterAd ${s.quitAfterInterstitial}  opt-in ${opt || '-'}`;
  }
  get stats(): Stats { return this.s; }
  private log(m: string): void { console.info('[analytics]', m); }
}

export const analytics = new Analytics();
