// Daily reward (M8 phase 3): seven painted day marks (claimed days ticked, today in the accent, day 7 the big one),
// CLAIM, CLAIM ×2 with a rewarded ad (shows the amount first), and LATER. Missing one day keeps the streak; after that
// it gently starts again at day 1 (never a fake timer, never a penalty).
import { Screen } from './Screen';
import { cashIcon, icon } from '../paint/icons';
import { fmtInt } from '../paint/paint';
import { DAILY } from '../../gameplay/economyConfig';

export class DailyScreen extends Screen {
  constructor() {
    super('daily', `
      <div class="shade-top"></div><div class="shade-bottom"></div>
      <div class="purse pa-rise" style="--d:60ms">${cashIcon()}<b class="pa-num nostreak" data-coins>0</b></div>
      <div class="d-head pa-rise"><h2 class="pa-head">DAILY REWARD</h2><div class="pa-dash"><span data-sub></span></div></div>
      <div class="d-days" data-days>${DAILY.cash.map((c, i) => `<div class="d-day${i === 6 ? ' big' : ''}" data-day="${i + 1}" data-jitter>
        <small>DAY ${i + 1}</small><b>${cashIcon()}${fmtInt(c)}</b><i class="d-tick"></i></div>`).join('')}</div>
      <div class="d-bottom">
        <button class="pa-gaffer pa-rise" style="--d:200ms" data-act="claim2">${icon('play')}<span data-c2>CLAIM</span><small class="g-ad">AD</small></button>
        <button class="pa-primary" data-act="claim" style="--d:120ms"><span data-c1>CLAIM</span></button>
        <button class="pa-stencil under pa-rise" data-act="later" style="--d:260ms"><span>LATER</span></button>
      </div>`);
  }

  /** day = the streak day the claim pays (1..7); done = days already claimed in this streak */
  open(coins: number, day: number, cash: number, ready: boolean, wait: string, rewarded: boolean): void {
    this.q('[data-coins]').textContent = fmtInt(coins);
    this.el.querySelectorAll<HTMLElement>('[data-day]').forEach((d) => {
      const n = Number(d.dataset.day);
      d.classList.toggle('done', ready ? n < day : n <= day);
      d.classList.toggle('today', ready && n === day);
    });
    this.q('[data-sub]').textContent = ready ? `DAY ${day} OF 7 · COME BACK TOMORROW FOR MORE` : `CLAIMED · NEXT IN ${wait}`;
    this.q('[data-c1]').textContent = `CLAIM $${fmtInt(cash)}`;
    this.q('[data-c2]').textContent = `CLAIM $${fmtInt(cash * DAILY.adMultiplier)}`;
    this.q('[data-act=claim]').hidden = !ready;
    this.q('[data-act=claim2]').hidden = !ready || !rewarded;
    this.q('[data-act=later] span').textContent = ready ? 'LATER' : 'BACK';
    this.show();
  }
}
