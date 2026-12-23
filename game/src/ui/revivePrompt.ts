// Revive prompt (M8 phase 3): right after a crash, for a few seconds: get up exactly where you crashed instead of the
// last checkpoint – with a REVIVE TOKEN power-up, or a rewarded ad (labelled AD) – or NO THANKS. The countdown bar is
// the real time left before the normal checkpoint respawn (no fake urgency), once per run, and a revive makes the run a
// BOOSTED RUN (the prompt says so).
import { Screen } from './screens/Screen';
import { icon } from './paint/icons';

/** GAS pressed (anew) this long after the prompt appeared means NO THANKS */
export const REVIVE_GAS_AFTER = 0.4;

export class RevivePrompt extends Screen {
  onChoice: ((c: 'token' | 'ad' | 'no') => void) | null = null;
  private t = 0;
  private dur = 1;
  private open = false;

  constructor() {
    super('revive', `
      <div class="rv-box pa-rise">
        <h2 class="pa-head">REVIVE HERE?</h2>
        <div class="pa-dash"><span>BOOSTED RUN · NO MEDAL OR RECORD</span></div>
        <div class="rv-bar"><i data-bar></i></div>
        <div class="rv-acts">
          <button class="pa-primary" data-act="token"><span>USE TOKEN</span></button>
          <button class="pa-gaffer" data-act="ad">${icon('play')}<span>REVIVE</span><small class="g-ad">AD</small></button>
          <button class="pa-stencil under" data-act="no"><span>NO THANKS</span></button>
        </div>
      </div>`);
    this.on('token', () => this.choose('token')).on('ad', () => this.choose('ad')).on('no', () => this.choose('no'));
  }

  get isOpen(): boolean { return this.open; }
  /** seconds the prompt has been up */
  get age(): number { return this.t; }

  ask(token: boolean, ad: boolean, seconds: number): void {
    this.q('[data-act=token]').hidden = !token;
    this.q('[data-act=ad]').hidden = token || !ad;
    this.t = 0; this.dur = seconds; this.open = true;
    this.q('[data-bar]').style.transform = 'scaleX(1)';
    this.show();
  }

  /** real time while the prompt is up (frozen while an ad / pause is open) */
  update(dt: number): void {
    if (!this.open) return;
    this.t += dt;
    this.q('[data-bar]').style.transform = `scaleX(${Math.max(0, 1 - this.t / this.dur)})`;
    if (this.t >= this.dur) this.choose('no');
  }

  close(): void { this.open = false; this.hide(); }

  choose(c: 'token' | 'ad' | 'no'): void {
    if (!this.open) return;
    this.close();
    this.onChoice?.(c);
  }
}
