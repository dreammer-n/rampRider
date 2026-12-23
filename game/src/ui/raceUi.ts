import type { Race } from '../gameplay/Race';

/** HUD timer + checkpoint counter and the centre messages (level title, countdown, GO, splits). */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class RaceUi {
  private timeEl = $('timeVal');
  private cpEl = $('cpVal');
  private msgEl = $('centerMsg');
  private shownTenths = -1;
  private msgUntil = 0;
  /** say PRESS GAS TO GO while a ride waits for gas (retries) */
  gasPrompt = false;

  /** Per render frame: text changes only when the shown value changes. */
  update(race: Race, nowMs: number): void {
    const tenths = Math.floor(race.time * 10);
    if (tenths !== this.shownTenths) {
      this.shownTenths = tenths;
      const m = Math.floor(race.time / 60), s = race.time - m * 60;
      this.timeEl.textContent = `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
    }
    // First ride waits at the gate for gas with no countdown: show nothing (the control hints say what to do).
    if (race.state === 'countdown' && !race.waitForGas) {
      const n = Math.ceil(race.countdown);
      this.show(n <= 3 ? String(n) : '', 'count', nowMs + 200);
    }
    // a retry waits for gas too, after the level title: say so (the very first ride has its own control hints)
    if (race.waitForGas && this.gasPrompt && (this.msgUntil === 0 || this.msgEl.textContent === 'PRESS GAS TO GO')) this.show('PRESS GAS TO GO', 'split', nowMs + 400);
    if (this.msgUntil && nowMs > this.msgUntil) { this.msgEl.hidden = true; this.msgUntil = 0; }
  }

  setCheckpoints(done: number, total: number): void { this.cpEl.textContent = total ? `CHECKPOINT ${done}/${total}` : ''; }

  show(text: string, kind: 'count' | 'go' | 'split' | 'title', untilMs: number): void {
    if (!text) { this.msgEl.hidden = true; return; }
    const changed = this.msgEl.textContent !== text || this.msgEl.className !== kind;
    if (changed) {
      this.msgEl.textContent = text;
      this.msgEl.className = kind;
      this.msgEl.hidden = true;            // restart the entry animation
      void this.msgEl.offsetWidth;
    }
    this.msgEl.hidden = false;
    this.msgUntil = untilMs;
  }

  clear(): void { this.msgEl.hidden = true; this.msgUntil = 0; }
}
