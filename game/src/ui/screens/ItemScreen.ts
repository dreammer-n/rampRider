// Shop and garage (M8): one screen shape over the live scene, the content comes from a host (app/shop.ts).
//   top: back, cash, tabs (plain text), sub-group chips · middle: drag to turn the turntable · bottom: item name + state,
//   a swipe row of spray-paint swatches (tap = live preview), then the item's actions: one primary (BUY / EQUIP / CLAIM)
//   and gaffer-tape ad buttons that always say AD and what they give ("WATCH AD 1/2", "TRY 1 RUN").
import { Screen, uiSound } from './Screen';
import { cashIcon, icon } from '../paint/icons';
import { fmtInt, jitter } from '../paint/paint';
import { PaintChoice } from '../paint/controls';

export interface Entry {
  key: string;
  name: string;
  /** small line under the name (ON THE BIKE, BUNDLE, IN STOCK 2 …) */
  kind?: string;
  /** swatch colours (main, flash) */
  sw: [string, string];
  /** glyph over the swatch: a move glyph key (see GLYPHS) or an icon name prefixed with 'i:' */
  glyph?: string;
  locked?: boolean;
  /** equipped / selected (paint tick) */
  eq?: boolean;
  /** small tag under the swatch: price, AD n/N, SOON */
  tag?: string;
  /** spray NEW tag */
  isNew?: boolean;
}
export interface EntryAction { id: string; label: string; ad?: boolean; primary?: boolean; dim?: boolean; }
export interface EntryView { state: string; actions: EntryAction[]; }
export interface Choice { value: string; text: string; }

export interface ItemHost {
  tabs: Choice[];
  coins(): number;
  groups(tab: string): Choice[];
  entries(tab: string, group: string): Entry[];
  view(e: Entry): EntryView;
  /** live preview + camera */
  select(e: Entry, tab: string, group: string): void;
  /** an action button; the screen refreshes afterwards */
  act(e: Entry, action: string): Promise<void>;
  turn(dRad: number): void;
}

export class ItemScreen extends Screen {
  private tabs: PaintChoice<string> | null = null;
  private groups: PaintChoice<string> | null = null;
  private tab = '';
  private group = '';
  private list: Entry[] = [];
  private sel: Entry | null = null;
  private host: ItemHost | null = null;
  private busy = false;

  constructor(readonly mode: 'shop' | 'garage') {
    super(`garage ${mode}`, `
      <div class="shade-top"></div><div class="shade-bottom"></div>
      <button class="pa-icon pa-rise s-back" data-act="back" aria-label="Back"><span class="disc">${icon('back')}</span></button>
      <div class="purse pa-rise" style="--d:60ms">${cashIcon()}<b class="pa-num nostreak" data-coins>0</b></div>
      <div class="g-top pa-rise" style="--d:40ms"><div data-tabs></div><div class="g-groups" data-groups></div></div>
      <div class="g-drag" data-drag aria-hidden="true"></div>
      <div class="g-bottom">
        <div class="g-info pa-rise" style="--d:80ms"><div class="g-name" data-name></div><div class="pa-dash" data-state><span></span></div></div>
        <div class="g-row" data-row role="listbox" aria-label="Items"></div>
        <div class="g-acts" data-acts></div>
      </div>`);
    this.q('[data-row]').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.g-item');
      if (!b) return;
      uiSound.play('tab');
      this.pick(this.list[Number(b.dataset.i)]);
    });
    this.q('[data-acts]').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
      if (b) void this.run(b.dataset.a!);
    });
    const drag = this.q('[data-drag]');
    let px = NaN;
    drag.addEventListener('pointerdown', (e) => { px = e.clientX; drag.setPointerCapture(e.pointerId); });
    drag.addEventListener('pointermove', (e) => {
      if (Number.isNaN(px)) return;
      this.host?.turn(-(e.clientX - px) * 0.012);
      px = e.clientX;
    });
    const up = () => { px = NaN; };
    drag.addEventListener('pointerup', up);
    drag.addEventListener('pointercancel', up);
  }

  get current(): { tab: string; group: string; key: string } { return { tab: this.tab, group: this.group, key: this.sel?.key ?? '' }; }

  /** Opens on a tab (and optionally a group / entry key). */
  open(host: ItemHost, tab = host.tabs[0].value, group = '', key = ''): void {
    this.host = host;
    this.tabs?.el.remove();
    this.tabs = new PaintChoice('Category', host.tabs, tab, 'g-tabs');
    this.q('[data-tabs]').append(this.tabs.el);
    this.tabs.onChange = (t) => { uiSound.play('tab'); this.showTab(t); };
    this.show();
    this.showTab(tab, group, key);
  }

  /** Re-reads the host (after a purchase, an ad, a daily claim). */
  refresh(): void {
    if (!this.host || !this.visible) return;
    this.setCoins(this.host.coins());
    this.showGroup(this.group, this.sel?.key ?? '', true);
  }

  private showTab(tab: string, group = '', key = ''): void {
    const h = this.host!;
    this.tab = tab;
    this.tabs!.set(tab);
    const gs = h.groups(tab);
    this.groups?.el.remove();
    this.groups = null;
    if (gs.length > 1) {
      this.groups = new PaintChoice('Group', gs, gs[0].value, 'g-chips');
      this.q('[data-groups]').append(this.groups.el);
      this.groups.onChange = (g) => { uiSound.play('tab'); this.showGroup(g); };
    }
    const g = gs.find((x) => x.value === group)?.value ?? gs[0]?.value ?? '';
    this.showGroup(g, key);
  }

  private showGroup(group: string, key = '', keepScroll = false): void {
    const h = this.host!;
    this.group = group;
    this.groups?.set(group);
    this.setCoins(h.coins());
    this.list = h.entries(this.tab, group);
    const row = this.q('[data-row]'), sl = row.scrollLeft;
    row.innerHTML = this.list.map((e, i) => entryHtml(e, i)).join('');
    jitter(row, 2);
    if (keepScroll) row.scrollLeft = sl;
    this.pick(this.list.find((e) => e.key === key) ?? this.list.find((e) => e.eq) ?? this.list[0], !keepScroll ? false : true);
  }

  private pick(e: Entry | undefined, quiet = false): void {
    const h = this.host;
    if (!h) return;
    this.sel = e ?? null;
    const name = this.q('[data-name]'), state = this.q('[data-state] span'), acts = this.q('[data-acts]');
    if (!e) { name.innerHTML = '<span>NOTHING HERE YET</span>'; state.textContent = ''; acts.innerHTML = ''; return; }
    h.select(e, this.tab, this.group);
    this.q('[data-row]').querySelectorAll<HTMLElement>('.g-item').forEach((b) => b.classList.toggle('cur', this.list[Number(b.dataset.i)] === e));
    if (!quiet) this.q(`.g-item[data-i="${this.list.indexOf(e)}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    name.innerHTML = `<span>${e.name}</span>${e.kind ? `<small class="g-kind">${e.kind}</small>` : ''}`;
    const v = h.view(e);
    state.textContent = v.state;
    const prim = v.actions.find((a) => a.primary);
    const rest = v.actions.filter((a) => !a.primary);
    acts.innerHTML =
      (rest.length ? `<div class="g-ads">${rest.map((a) => `<button class="pa-gaffer${a.dim ? ' dim' : ''}" data-a="${a.id}">${a.ad ? icon('play') : ''}<span>${a.label}</span>${a.ad ? '<small class="g-ad">AD</small>' : ''}</button>`).join('')}</div>` : '') +
      (prim ? `<button class="pa-primary${prim.dim ? ' dim' : ''}" data-a="${prim.id}"><span>${prim.label}</span></button>` : '');
    jitter(acts, 2);
  }

  private async run(id: string): Promise<void> {
    const h = this.host, e = this.sel;
    if (!h || !e || this.busy) return;
    this.busy = true;
    try { await h.act(e, id); } finally { this.busy = false; }
    this.refresh();
  }

  /** shake the state line (not enough cash) */
  nudge(): void {
    const s = this.q('[data-state]');
    s.classList.remove('shake'); void this.el.offsetWidth; s.classList.add('shake');
  }

  setCoins(n: number): void { this.q('[data-coins]').textContent = fmtInt(n); }
}

function entryHtml(e: Entry, i: number): string {
  const glyph = !e.glyph ? '' : e.glyph.startsWith('i:') ? `<span class="g-ico">${icon(e.glyph.slice(2))}</span>` : moveGlyph(e.glyph);
  return `<button class="g-item${e.locked ? ' locked' : ''}${e.eq ? ' eq' : ''}" data-i="${i}" role="option" aria-label="${e.name}">
    <span class="g-sw" style="--c1:${e.sw[0]};--c2:${e.sw[1]}" data-jitter></span>${glyph}${e.locked && !e.glyph ? `<span class="g-lock">${icon('lock')}</span>` : ''}${e.tag ? `<small class="g-price">${e.tag}</small>` : ''}${e.isNew ? '<b class="g-new">NEW</b>' : ''}</button>`;
}

/** price tag markup: $ icon + amount */
export const cashTag = (n: number): string => `${cashIcon()}${fmtInt(n)}`;

/** Stick-figure glyphs for celebrations and stunt poses (white strokes over the swatch). */
const GLYPHS: Record<string, string> = {
  fist: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-4 3 1 3M12 9l3-3 1-4',
  wave: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-4 3 1 3M12 9l4-1 1-5M19 3l1 1M20 6l1 0',
  point: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-4 3 1 3M12 9l5-1 4-1',
  arms: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9L8 5 7 2M12 9l4-4 1-3',
  thumb: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-4 3 1 3M12 9l4 2 3-1M19 10V7',
  hips: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-4 2 3 3M12 9l4 2-3 3',
  dance: 'M12 20l-1-6M11 14l-4 4 1 3M11 14l4 3 2 3M11 14l1-6M12 9l-4-1-2-4M12 9l4 2 3-3',
  clap: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-3 3 3 1M12 9l3 3-3 1',
  jump: 'M12 18v-6M12 12l-4 3-1 4M12 12l4 3 1 4M12 12V7M12 8L8 4M12 8l4-4',
  pose: 'M4 16h16M6 16l2-3h8l2 3M12 13V8M12 9l-6-2M12 9l6-2M12 13l-5 2M12 13l5 2',
  rider: 'M12 21v-7M12 14l-3 7M12 14l3 7M12 14V8M12 9l-4 4M12 9l4 4',
};
function moveGlyph(key: string): string {
  const d = GLYPHS[key] ?? GLYPHS.fist;
  return `<svg class="g-glyph" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.2" r="2.1"/><path d="${d}"/></svg>`;
}
