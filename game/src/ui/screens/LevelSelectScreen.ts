// Level select: horizontal swipe through the levels. Each level is painted straight on the scene (no cards): stencil
// number, name, a chalk top-down silhouette generated from its seed, painted medal stripes, best time and stunt score.
// Locked levels are faded with a stencil padlock. RIDE (primary) starts the centred level.
import { Screen, uiSound } from './Screen';
import { cashIcon, icon } from '../paint/icons';
import { fmtInt, jitter } from '../paint/paint';
import { silhouette, W, H } from '../silhouette';
import { formatTime } from '../../gameplay/Race';
import type { LevelConfig } from '../../track/generator';
import type { LevelRecord } from '../../gameplay/save';

const STRIPES: Record<string, number> = { bronze: 1, silver: 2, gold: 3 };

export interface LevelRow { cfg: LevelConfig; rec?: LevelRecord; unlocked: boolean; }

export class LevelSelectScreen extends Screen {
  private track: HTMLElement;
  private rows: LevelRow[] = [];
  private idx = 0;
  private scrollRaf = 0;
  onRide: ((cfg: LevelConfig) => void) | null = null;

  constructor() {
    super('levels', `
      <div class="shade-top"></div><div class="shade-bottom"></div>
      <button class="pa-icon pa-rise s-back" data-act="back" aria-label="Back"><span class="disc">${icon('back')}</span></button>
      <div class="purse pa-rise" style="--d:60ms">${cashIcon()}<b class="pa-num nostreak" data-coins>0</b></div>
      <header class="ls-head pa-rise" style="--d:40ms"><h2 class="pa-head"><span>SKY CITY</span></h2><div class="pa-dash"><span data-count></span></div></header>
      <div class="ls-track" data-track role="listbox" aria-label="Levels"></div>
      <div class="ls-ticks" data-ticks aria-hidden="true"></div>
      <div class="ls-bottom">
        <button class="pa-primary" data-act="ride" style="--d:120ms"><span>RIDE</span></button>
        <div class="ls-locked pa-dash" data-locked hidden><span></span></div>
      </div>`);
    this.track = this.q('[data-track]');
    this.track.addEventListener('scroll', () => {
      cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = requestAnimationFrame(() => this.onScroll());
    }, { passive: true });
    this.track.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.ls-level');
      if (!el) return;
      const i = Number(el.dataset.i);
      if (i !== this.idx) { this.scrollTo(i, true); uiSound.play('click'); }
    });
    this.on('ride', () => {
      const r = this.rows[this.idx];
      if (r?.unlocked) this.onRide?.(r.cfg);
      else uiSound.play('error');
    });
    addEventListener('keydown', (e) => {
      if (!this.visible) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.scrollTo(this.idx - 1, true);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.scrollTo(this.idx + 1, true);
      else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this.q('[data-act=ride]').click(); }
    });
  }

  /** Fills the list; `focus` = index to centre (the next unfinished level). */
  set(rows: LevelRow[], coins: number, focus: number): void {
    this.rows = rows;
    this.q('[data-coins]').textContent = fmtInt(coins);
    const done = rows.filter((r) => r.rec).length;
    this.q('[data-count]').textContent = `${done} / ${rows.length} CLEARED`;
    this.track.innerHTML = rows.map((r, i) => this.levelHtml(r, i)).join('');
    this.q('[data-ticks]').innerHTML = rows.map((_, i) => `<i data-i="${i}"></i>`).join('');
    this.show();
    jitter(this.track, 1.2);
    // silhouettes are generated lazily (closest first) so opening the screen never stalls
    const order = rows.map((_, i) => i).sort((a, b) => Math.abs(a - focus) - Math.abs(b - focus));
    const next = () => {
      const i = order.shift();
      if (i === undefined || !this.visible) return;
      this.drawSilhouette(i);
      setTimeout(next, 0);
    };
    next();
    requestAnimationFrame(() => this.scrollTo(focus, false));
  }

  private levelHtml(r: LevelRow, i: number): string {
    const n = r.rec?.medal ? STRIPES[r.rec.medal] : 0;
    const num = String(i + 1).padStart(2, '0');
    const best = r.rec ? `<span class="ls-best"><small>BEST</small><b>${r.rec.best ? formatTime(r.rec.best) : '–'}</b></span>
      <span class="ls-best"><small>STUNTS</small><b>${fmtInt(r.rec.score ?? 0)}</b></span>` : `<span class="ls-best new"><small>${r.unlocked ? 'NOT RIDDEN YET' : 'LOCKED'}</small></span>`;
    return `<div class="ls-level${r.unlocked ? '' : ' locked'}" data-i="${i}" role="option" aria-label="Level ${i + 1} ${r.cfg.name}${r.unlocked ? '' : ', locked'}">
      <div class="ls-num"><span>${num}</span></div>
      <div class="ls-name pa-dash"><span>${r.cfg.name.toUpperCase()}</span></div>
      <div class="ls-map" data-map><svg viewBox="0 0 ${W} ${H}" aria-hidden="true"></svg>${r.unlocked ? '' : `<span class="pa-lock">${icon('lock')}</span>`}</div>
      <div class="ls-meta"><span class="pa-medal" style="--h:1.4em">${[0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>${best}</div>
    </div>`;
  }

  private drawSilhouette(i: number): void {
    const el = this.track.querySelector<SVGSVGElement>(`.ls-level[data-i="${i}"] svg`);
    if (!el || el.childElementCount) return;
    const s = silhouette(this.rows[i].cfg);
    el.innerHTML = `<path class="chalk-under" d="${s.d}"/><path class="chalk" d="${s.d}"/>` +
      `<circle class="chalk-dot" cx="${s.start[0].toFixed(1)}" cy="${s.start[1].toFixed(1)}" r="2.2"/>` +
      `<rect class="chalk-flag" x="${(s.end[0] - 2.2).toFixed(1)}" y="${(s.end[1] - 2.2).toFixed(1)}" width="4.4" height="4.4"/>`;
  }

  private scrollTo(i: number, smooth: boolean): void {
    i = Math.max(0, Math.min(this.rows.length - 1, i));
    const el = this.track.querySelector<HTMLElement>(`.ls-level[data-i="${i}"]`);
    if (!el) return;
    this.track.scrollTo({ left: el.offsetLeft - (this.track.clientWidth - el.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'instant' });
    this.select(i);
  }

  private onScroll(): void {
    const mid = this.track.scrollLeft + this.track.clientWidth / 2;
    let best = 0, bd = Infinity;
    this.track.querySelectorAll<HTMLElement>('.ls-level').forEach((el, i) => {
      const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
      if (d < bd) { bd = d; best = i; }
    });
    if (best !== this.idx) this.select(best);
  }

  private select(i: number): void {
    this.idx = i;
    this.track.querySelectorAll<HTMLElement>('.ls-level').forEach((el, k) => el.classList.toggle('cur', k === i));
    this.q('[data-ticks]').querySelectorAll('i').forEach((t, k) => t.classList.toggle('on', k === i));
    const r = this.rows[i];
    if (!r) return;
    const ride = this.q('[data-act=ride]');
    ride.hidden = !r.unlocked;
    const lock = this.q('[data-locked]');
    lock.hidden = r.unlocked;
    if (!r.unlocked) lock.querySelector('span')!.textContent = `FINISH LEVEL ${i} TO UNLOCK`;
  }
}
