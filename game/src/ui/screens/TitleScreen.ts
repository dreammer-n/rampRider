// Title (M8): cash top-right; a left stack (DAILY REWARD, FREE CASH, FEATURED) in the same icon + label style as the bottom
// row; GARAGE / LEVELS / SHOP / SETTINGS evenly spaced; the level line, the power-up strip and the RIDE stroke at the bottom.
// No logo: the rider and the sky are the title shot. Rewarded entries are hidden when the platform has no rewarded ads.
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
      <div class="shade-bottom"></div>
      <div class="purse pa-rise" style="--d:60ms">${cashIcon()}<b class="pa-num nostreak" data-coins>0</b></div>
      <nav class="t-left">
        <button class="pa-icon pa-rise" data-act="daily" style="--d:100ms"><span class="disc">${icon('gift')}</span><small>DAILY</small><small class="t-sub" data-dailysub></small></button>
        <button class="pa-icon pa-rise" data-act="free" style="--d:140ms"><span class="disc">${icon('play')}<b class="t-ad">AD</b></span><small>FREE CASH</small><small class="t-sub" data-freesub></small></button>
        <button class="pa-icon pa-rise" data-act="featured" style="--d:180ms"><span class="disc t-feat"><span class="g-sw" data-featsw></span>${icon('star')}</span><small>FEATURED</small><small class="t-sub" data-featname></small><b class="g-new">NEW</b></button>
      </nav>
      <div class="t-bottom">
        <nav class="t-icons">
          <button class="pa-icon pa-rise" data-act="garage" style="--d:140ms"><span class="disc">${icon('garage')}</span><small>GARAGE</small></button>
          <button class="pa-icon pa-rise" data-act="levels" style="--d:170ms"><span class="disc">${icon('levels')}</span><small>LEVELS</small></button>
          <button class="pa-icon pa-rise" data-act="shop" style="--d:200ms"><span class="disc">${icon('shop')}</span><small>SHOP</small></button>
          <button class="pa-icon pa-rise" data-act="settings" style="--d:230ms"><span class="disc">${icon('settings')}</span><small>SETTINGS</small></button>
        </nav>
        <div class="pa-dash pa-rise" style="--d:40ms"><span data-next></span></div>
        <div data-strip></div>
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
