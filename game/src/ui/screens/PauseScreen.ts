// Pause: RESUME (primary), RESTART / SETTINGS / MENU as stencil text with painted underlines. The scene stays
// visible (dimmed through exposure, no panel) with the level and time on top. After a few failed attempts on a level
// SKIP LEVEL appears (rewarded ad, labelled AD; hidden without rewarded ads).
import { Screen } from './Screen';
import { icon } from '../paint/icons';

export class PauseScreen extends Screen {
  constructor() {
    super('pause', `
      <div class="shade-top"></div><div class="shade-bottom"></div>
      <header class="p-head pa-rise"><h2 class="pa-head"><span>PAUSED</span></h2><div class="pa-dash"><span data-level></span></div></header>
      <div class="p-menu">
        <button class="pa-primary" data-act="resume" style="--d:40ms"><span>RESUME</span></button>
        <button class="pa-stencil under pa-rise" data-act="restart" style="--d:120ms">${icon('restart', 'ico p-ico')}<span>RESTART</span></button>
        <button class="pa-stencil under pa-rise" data-act="settings" style="--d:170ms">${icon('settings', 'ico p-ico')}<span>SETTINGS</span></button>
        <button class="pa-gaffer pa-rise" data-act="skip" style="--d:260ms">${icon('play')}<span>SKIP LEVEL</span><small class="g-ad">AD</small></button>
        <button class="pa-stencil under pa-rise" data-act="exit" style="--d:220ms">${icon('exit', 'ico p-ico')}<span>MENU</span></button>
      </div>`);
  }

  open(levelLabel: string, time: string, canSkip = false): void {
    this.q('[data-level]').textContent = `${levelLabel} · ${time}`;
    this.q('[data-act=skip]').hidden = !canSkip;
    this.show();
  }
}
