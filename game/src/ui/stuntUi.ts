/**
 * HUD for M4: coin counter + stunt score under the timer, trick / combo text in the middle of the screen (slanted bold
 * italic, no boxes, no emojis), and the boost flash. DOM is only touched when a shown value changes.
 */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => n.toLocaleString('en-US');

export class StuntUi {
  private coinEl = $('coinVal');
  private scoreEl = $('scoreVal');
  private purse = $('purse');
  private trick = $('trick');
  private trickText = $('trickText');
  private trickPts = $('trickPts');
  private boostFx = $('boostFx');
  private shownCoins = -1;
  private shownScore = -1;
  private live = '';
  private until = 0;
  private boostUntil = 0;

  /** The cash counter pops once when the HUD first shows (bike still standing): the browser prepares the scaled counter
   *  then, not at the first pick-up in full ride (a 0.1 s hitch). */
  constructor() { this.purse.classList.add('pop'); }

  /** Per render frame. `liveText` = the combo being built in the air ('' when none). */
  update(coins: number, score: number, liveText: string, nowMs: number): void {
    if (coins !== this.shownCoins) {
      if (coins > this.shownCoins && this.shownCoins >= 0) { this.purse.classList.remove('pop'); void this.purse.offsetWidth; this.purse.classList.add('pop'); }
      this.shownCoins = coins;
      this.coinEl.textContent = String(coins);
    }
    if (score !== this.shownScore) { this.shownScore = score; this.scoreEl.textContent = fmt(score); }
    if (liveText && nowMs > this.until) {
      if (liveText !== this.live) { this.set(liveText, '', ''); this.live = liveText; }
    } else if (!liveText && this.live && nowMs > this.until) { this.trick.hidden = true; this.live = ''; }
    if (this.until && nowMs > this.until && !liveText) { this.trick.hidden = true; this.until = 0; }
    if (this.boostUntil && nowMs > this.boostUntil) { this.boostFx.classList.remove('on'); this.boostUntil = 0; }
  }

  /** Banked or lost combo (or a single ground trick): shown for ~1.6 s. */
  result(text: string, points: number, coins: number, banked: boolean, nowMs: number): void {
    const kind = !banked ? 'lost' : / · PERFECT$/.test(text) || text === 'PERFECT' ? 'perfect' : '';
    this.set(text, points > 0 ? `+${fmt(points)}${coins > 0 ? `  ·  +$${coins} CASH` : ''}` : '', kind);
    this.live = '';
    this.until = nowMs + (banked ? 1600 : 1300);
  }

  boost(nowMs: number): void { this.boostFx.classList.add('on'); this.boostUntil = nowMs + 450; }

  clear(): void { this.trick.hidden = true; this.live = ''; this.until = 0; }

  private set(text: string, pts: string, kind: string): void {
    this.trickText.textContent = text;
    this.trickPts.textContent = pts;
    this.trick.className = kind;
    void this.trick.offsetWidth;
    this.trick.classList.add('show');
    this.trick.hidden = false;
  }
}
