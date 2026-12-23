// Results: time count-up, NEW BEST, medal stripes, stunt score, coins earned; NEXT (primary) / RETRY; DOUBLE placeholder
// (rewarded ad, Milestone 8: hidden unless the platform supports rewarded ads); back to the level select.
import { Screen, uiSound } from './Screen';
import { cashIcon, icon } from '../paint/icons';
import { countUp, fmtInt } from '../paint/paint';
import { formatTime } from '../../gameplay/Race';

export type Medal = 'bronze' | 'silver' | 'gold' | null;

export interface ResultData {
  levelLabel: string;      // "LEVEL 1 · FIRST FLIGHT"
  time: number;
  newBest: boolean;
  medal: Medal;
  nextTarget: string;      // nearest goal, e.g. "0.8 S FROM GOLD" ('' = none)
  nextItem?: string;       // what the cash adds up to, e.g. "$60 TO CORAL RIMS"
  score: number;
  newBestScore: boolean;
  coins: number;           // coins earned this run
  hasNext: boolean;
  canDouble: boolean;      // platform supports rewarded ads
  coinsNote?: string;      // e.g. "FINISH 19 · MEDAL 35 · STUNTS 12"
  unlockedNext?: boolean;  // this finish unlocked the next level (sound + label)
  /** a time-affecting power-up / revive was used: counts for finishing and cash, not for medals, records or the leaderboard */
  boosted?: boolean;
  /** first gold medal gift: the celebration that was unlocked (she plays it) */
  newCelebration?: string;
  /** "Try a new celebration" (rewarded): the move's name, shown before the ad */
  tryOffer?: string;
}

const STRIPES: Record<string, number> = { bronze: 1, silver: 2, gold: 3 };

export class ResultsScreen extends Screen {
  private cancel: (() => void)[] = [];

  constructor() {
    super('results', `
      <div class="shade-top"></div><div class="shade-bottom"></div>
      <button class="pa-icon r-back pa-rise" data-act="levels" aria-label="Levels"><span class="disc">${icon('back')}</span></button>
      <div class="r-top">
      <div class="r-head">
        <div class="pa-dash pa-rise"><span data-level></span></div>
        <div class="r-best"><span class="pa-tape" style="--d:900ms" data-newbest><span>NEW BEST</span></span><span class="pa-tape" style="--d:900ms" data-boosted><span>BOOSTED RUN</span></span></div>
        <div class="pa-num r-time" style="--d:80ms" data-time>0:00.00</div>
        <div class="r-medal"><span class="pa-medal" data-medal><i style="animation-delay:950ms"></i><i style="animation-delay:1030ms"></i><i style="animation-delay:1110ms"></i></span>
          <span class="r-medal-name pa-rise" style="--d:1150ms" data-medalname></span></div>
        <div class="r-target pa-rise" style="--d:1200ms" data-target></div>
        <div class="r-newcel" data-newcel><span class="pa-tape" style="--d:1600ms"><span>NEW CELEBRATION</span></span><b class="pa-rise" style="--d:1700ms" data-newcelname></b></div>
      </div>
      <div class="r-stats">
        <div class="r-stat pa-rise" style="--d:300ms"><span class="pa-tape plain"><span>STUNT SCORE</span></span>
          <b class="pa-num r-score" style="--d:300ms" data-score>0</b><span class="pa-tape" style="--d:1500ms" data-bestscore><span>BEST</span></span></div>
        <div class="r-stat pa-rise" style="--d:450ms"><span class="r-coins">${cashIcon()}<b class="pa-num nostreak r-coin-num" data-coins>+0</b></span><small class="r-note" data-coinnote></small>
          <span class="r-goal pa-rise" style="--d:1300ms" data-nextitem></span>
          <button class="pa-gaffer pa-rise" style="--d:600ms" data-act="double" data-double>${icon('play')}<span>DOUBLE</span><small class="r-ad">AD</small></button></div>
      </div>
      </div>
      <div class="r-bottom">
        <button class="pa-primary" data-act="next" style="--d:250ms"><span>NEXT</span></button>
        <button class="pa-gaffer pa-rise" style="--d:700ms" data-act="try" data-try>${icon('play')}<span data-trylabel>TRY</span><small class="r-ad" data-tryad>AD</small></button>
        <button class="pa-stencil under pa-rise" data-act="retry" style="--d:400ms"><span>RETRY</span></button>
      </div>`);
  }

  set(d: ResultData): void {
    this.cancel.forEach((c) => c());
    this.q('[data-level]').textContent = d.levelLabel;
    this.q('[data-newbest]').hidden = !d.newBest || !!d.boosted;
    this.q('[data-boosted]').hidden = !d.boosted;
    this.q('[data-newcel]').hidden = !d.newCelebration;
    this.q('[data-newcelname]').textContent = d.newCelebration ?? '';
    this.setTry(d.tryOffer ? 'offer' : 'none', d.tryOffer ?? '');
    this.q('[data-bestscore]').hidden = !d.newBestScore;
    const n = d.medal ? STRIPES[d.medal] : 0;
    this.el.querySelectorAll('[data-medal] i').forEach((i, k) => i.classList.toggle('on', k < n));
    this.q('[data-medalname]').textContent = d.medal ? d.medal.toUpperCase() : 'NO MEDAL';
    this.q('[data-target]').textContent = d.boosted ? 'POWER-UPS USED · NO MEDAL OR RECORD THIS RUN' : d.unlockedNext ? `${d.nextTarget ? d.nextTarget + ' · ' : ''}NEXT LEVEL UNLOCKED` : d.nextTarget;
    this.q('[data-coinnote]').textContent = d.coinsNote ?? '';
    this.q('[data-nextitem]').textContent = d.nextItem ?? '';
    this.q('[data-target]').classList.toggle('near', !d.boosted && / FROM /.test(d.nextTarget));
    this.q('[data-double]').hidden = !d.canDouble;
    const next = this.q('[data-act=next]');
    next.hidden = !d.hasNext;
    // with no next level, RETRY becomes the one primary action
    this.q('[data-act=retry]').classList.toggle('accent', !d.hasNext);
    this.show();
    this.cancel = [
      countUp(this.q('[data-time]'), d.time, 800, formatTime, 80),
      countUp(this.q('[data-score]'), d.score, 900, fmtInt, 350),
      countUp(this.q('[data-coins]'), d.coins, 700, (v) => '+$' + fmtInt(v), 500),
    ];
    if (d.medal) { const m = d.medal; setTimeout(() => uiSound.play(m === 'gold' ? 'medal3' : m === 'silver' ? 'medal2' : 'medal1'), 950); }
  }

  /** try-a-celebration button: the offer (with AD), after the ad ("GET IT", opens the shop), or hidden */
  setTry(state: 'offer' | 'tried' | 'none', name: string): void {
    const b = this.q('[data-try]');
    b.hidden = state === 'none';
    this.q('[data-trylabel]').textContent = state === 'offer' ? `TRY: ${name}` : `GET ${name}`;
    this.q('[data-tryad]').hidden = state !== 'offer';
    (b.querySelector('.ico') as HTMLElement | null)?.toggleAttribute('hidden', state !== 'offer');
  }

  override hide(): void { this.cancel.forEach((c) => c()); super.hide(); }
}
