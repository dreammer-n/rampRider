// HUD decorations and the per-frame progress line (timer / coins / trick text are driven by RaceUi and StuntUi).
// Also the first-launch control hints: short labels by the controls that fade out once each control is used.
import { cashIcon, icon } from './paint/icons';
import './paint/paint.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class Hud {
  private fill = $('pgFill');
  private ticks = $('pgTicks');
  private shown = -1;
  private passed = -1;

  constructor() {
    $('purse').insertAdjacentHTML('afterbegin', cashIcon());
    document.querySelectorAll<HTMLElement>('#icons [data-ico]').forEach((el) => { el.innerHTML = icon(el.dataset.ico!); });
  }

  /** Checkpoint ticks at their share of the track (0..1), start and finish excluded. */
  setCheckpoints(fracs: number[]): void {
    this.ticks.innerHTML = fracs.map((f) => `<i style="left:${(f * 100).toFixed(1)}%"></i>`).join('');
    this.passed = -1;
    this.shown = -1;
  }

  /** Per frame: only touches the DOM when the shown value changes. */
  update(frac: number, passed: number): void {
    const q = Math.round(Math.min(1, Math.max(0, frac)) * 400);
    if (q !== this.shown) { this.shown = q; this.fill.style.transform = `scaleX(${(q / 400).toFixed(4)})`; }
    if (passed !== this.passed) {
      this.passed = passed;
      this.ticks.querySelectorAll('i').forEach((t, i) => t.classList.toggle('on', i < passed));
    }
  }
}

type Ctl = 'gas' | 'steer' | 'brake';

/** First launch only: "what to press" labels; each fades when used, all go after ~20 s of riding. */
export class ControlHints {
  private el = $('ctlHints');
  private used = new Set<Ctl>();
  private active = false;
  private t = 0;

  show(touch: boolean): void {
    this.used.clear();
    this.active = true;
    this.t = 0;
    this.el.hidden = false;
    if (touch) {
      this.el.innerHTML = `<div class="ch" data-c="gas"><span>HOLD GAS</span></div><div class="ch" data-c="steer"><span>STEER</span></div>`;
      this.place();
      addEventListener('resize', this.place);
    } else {
      this.el.innerHTML = `<div class="kbrow"><div class="ch kb" data-c="gas"><span><kbd>W</kbd> GAS</span></div>` +
        `<div class="ch kb" data-c="steer"><span><kbd>A D</kbd> STEER</span></div><div class="ch kb" data-c="brake"><span><kbd>S</kbd> BRAKE</span></div></div>`;
    }
  }

  /** Per render frame while riding (`dt` in seconds of race time). */
  update(throttle: number, brake: number, steer: number, dt: number): void {
    if (!this.active) return;
    this.t += dt;
    if (throttle > 0) this.mark('gas');
    if (steer !== 0) this.mark('steer');
    if (brake > 0) this.mark('brake');
    const all = this.el.querySelectorAll('.ch').length;
    if (this.t > 20 || (all && this.el.querySelectorAll('.ch.used').length >= all)) this.hide();
  }

  hide(): void {
    if (!this.active) return;
    this.active = false;
    removeEventListener('resize', this.place);
    setTimeout(() => { if (!this.active) { this.el.hidden = true; this.el.innerHTML = ''; } }, 450);
  }

  private mark(c: Ctl): void {
    if (this.used.has(c)) return;
    this.used.add(c);
    this.el.querySelector(`[data-c="${c}"]`)?.classList.add('used');
  }

  /** Anchors the touch labels above their buttons. */
  private place = (): void => {
    const at = (c: Ctl, sel: string, on = false) => {
      const b = document.querySelector<HTMLElement>(sel), h = this.el.querySelector<HTMLElement>(`[data-c="${c}"]`);
      if (!b || !h) return;
      const r = b.getBoundingClientRect();
      h.style.left = `${r.left + r.width / 2}px`;
      h.style.bottom = on ? `${innerHeight - r.top - r.height / 2}px` : `${innerHeight - r.top + 6}px`;
      h.style.transform = on ? 'translate(-50%, 50%)' : 'translateX(-50%)';
      h.classList.toggle('on', on);
    };
    at('gas', '.tbtn.gas');
    at('steer', '.steer-row', true);  // written across the two arrow markings
  };
}
