// Title (M8, re-laid out 2026-12-15; all spray paint, no boxes): a top bar (settings + DAILY REWARD pill) and the cash pill; FREE CASH / FEATURED
// pills under the top bar; at the bottom: GARAGE / LEVELS / SHOP, the level banner and the power-up
// strip; the RIDE stroke under it. No logo: the rider and the sky are the title shot. Rewarded entries are hidden when
// the platform has no rewarded ads.
import { Screen } from './Screen';
import { cashIcon, icon } from '../paint/icons';
import { fmtInt } from '../paint/paint';
import { PowerStrip } from '../powerStrip';

export interface TitleState {
  coins: number;
  next: string;
  /** daily reward: ready (glows) or the wait ("5H 12M") */
  daily: { ready: boolean; wait: string };
  /** FREE CASH left today; -1 = hidden (no rewarded ads) */
  freeLeft: number;
  /** FEATURED: name + swatch, or null (hidden) */
  featured: { name: string; sw: [string, string] } | null;
}

export class TitleScreen extends Screen {
  readonly strip = new PowerStrip();

  constructor() {
    super('title', `
      <div class="shade-top"></div>
      <div class="shade-bottom"></div>
      <div class="t-top pa-rise" style="--d:40ms">
        <button class="t-glass t-gear" data-act="settings" aria-label="Settings">${icon('settings')}</button>
        <button class="t-glass t-pill t-daily" data-act="daily"><span class="t-dico">${icon('gift')}</span><span class="t-txt"><b>DAILY REWARD</b><small data-dailysub></small></span><i class="t-chev"></i></button>
      </div>
      <div class="purse t-glass pa-rise" style="--d:60ms">${cashIcon()}<b class="pa-num nostreak" data-coins>0</b></div>
      <nav class="t-side">
        <button class="t-glass t-pill pa-rise" data-act="free" style="--d:100ms"><span class="t-dico">${icon('play')}</span><span class="t-txt"><b>FREE CASH</b><small data-freesub></small></span><b class="t-ad">AD</b></button>
        <button class="t-glass t-pill pa-rise" data-act="featured" style="--d:140ms"><span class="t-dico t-feat"><span class="g-sw" data-featsw></span>${icon('star')}</span><span class="t-txt"><b>FEATURED</b><small data-featname></small></span><b class="g-new">NEW</b></button>
      </nav>
      <div class="t-bottom">
        <div class="t-card pa-rise" style="--d:80ms">
          <nav class="t-icons">
            <button class="pa-icon t-nav" data-act="garage"><span class="disc">${icon('garage')}</span><small>GARAGE</small></button>
            <button class="pa-icon t-nav" data-act="levels"><span class="disc">${icon('levels')}</span><small>LEVELS</small></button>
            <button class="pa-icon t-nav" data-act="shop"><span class="disc">${icon('shop')}</span><small>SHOP</small></button>
          </nav>
          <div class="t-level"><span data-next></span></div>
          <div data-strip></div>
        </div>
        <button class="pa-primary" data-act="ride" style="--d:60ms"><span>RIDE</span></button>
      </div>`);
    this.q('[data-strip]').replaceWith(this.strip.el);
  }

  set(s: TitleState): void {
    this.q('[data-coins]').textContent = fmtInt(s.coins);
    this.q('[data-next]').textContent = s.next;
    const daily = this.q('[data-act=daily]');
    daily.classList.toggle('glow', s.daily.ready);
    this.q('[data-dailysub]').textContent = s.daily.ready ? 'READY' : s.daily.wait;
    const free = this.q('[data-act=free]');
    free.hidden = s.freeLeft < 0;
    free.classList.toggle('dim', s.freeLeft === 0);
    this.q('[data-freesub]').textContent = s.freeLeft > 0 ? `${s.freeLeft} LEFT` : 'TOMORROW';
    const feat = this.q('[data-act=featured]');
    feat.hidden = !s.featured;
    if (s.featured) {
      this.q('[data-featname]').textContent = s.featured.name;
      const sw = this.q('[data-featsw]');
      sw.style.setProperty('--c1', s.featured.sw[0]);
      sw.style.setProperty('--c2', s.featured.sw[1]);
    }
    this.strip.refresh();
  }
}
