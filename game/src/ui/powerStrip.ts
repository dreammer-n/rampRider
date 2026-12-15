// Pre-run power-up strip (M8 phase 3): one small spray disc per power-up with its stock count; tap = take it on the next
// run (accent ring), tap again = leave it. None in stock → opens the shop on POWER-UPS. A caption names the last tapped one
// and says when it makes a BOOSTED RUN (no medals / records), so nothing is hidden.
import { icon } from './paint/icons';
import { POWERUP, type PowerupId } from '../gameplay/economyConfig';
import { POWERUP_IDS, POWERUP_INFO } from '../app/shop';
import { uiSound } from './screens/Screen';

export interface PowerStripHost {
  stock(id: PowerupId): number;
  selected(id: PowerupId): boolean;
  toggle(id: PowerupId): boolean;
  openShop(id: PowerupId): void;
}

export class PowerStrip {
  readonly el = document.createElement('div');
  private host: PowerStripHost | null = null;

  constructor() {
    this.el.className = 'pstrip pa-rise';
    this.el.innerHTML = `<div class="ps-row">${POWERUP_IDS.map((id) => `<button class="pa-icon ps-item" data-pu="${id}" aria-label="${POWERUP_INFO[id].name}">
        <span class="disc">${icon(POWERUP_INFO[id].icon)}</span><b class="ps-n" data-n></b></button>`).join('')}</div>
      <small class="ps-cap" data-cap>POWER-UPS · TAP TO TAKE ONE ON THIS RUN</small>`;
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pu]');
      const h = this.host;
      if (!b || !h) return;
      const id = b.dataset.pu as PowerupId;
      if (!h.selected(id) && h.stock(id) <= 0) { uiSound.play('click'); h.openShop(id); return; }
      const on = h.toggle(id);
      uiSound.play('tab');
      const p = POWERUP[id], info = POWERUP_INFO[id];
      this.q('[data-cap]').textContent = on ? `${info.name} ON · ${p.boosted ? 'BOOSTED RUN: NO MEDAL OR RECORD' : 'NO EFFECT ON TIMES'}` : `${info.name} OFF`;
      this.refresh();
    });
  }

  private q(s: string): HTMLElement { return this.el.querySelector(s) as HTMLElement; }

  bind(h: PowerStripHost): void { this.host = h; this.q('[data-cap]').textContent = 'POWER-UPS · TAP TO TAKE ONE ON THIS RUN'; this.refresh(); }

  refresh(): void {
    const h = this.host;
    if (!h) return;
    this.el.querySelectorAll<HTMLElement>('[data-pu]').forEach((b) => {
      const id = b.dataset.pu as PowerupId, n = h.stock(id);
      b.classList.toggle('on', h.selected(id));
      b.classList.toggle('empty', n <= 0);
      (b.querySelector('[data-n]') as HTMLElement).textContent = n > 0 ? String(n) : '+';
    });
  }
}
