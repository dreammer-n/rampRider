// Paint-kit controls: slider (chalk track + spray fill + paint knob) and plain-text choice groups (tabs, ON/OFF,
// quality). Pointer, touch and keyboard; ARIA roles so they stay accessible.

export class PaintSlider {
  readonly el: HTMLElement;
  private v = 0;
  onChange: ((v: number) => void) | null = null;

  constructor(label: string, value: number, private step = 0.05) {
    this.el = document.createElement('div');
    this.el.className = 'pa-slider';
    this.el.tabIndex = 0;
    this.el.setAttribute('role', 'slider');
    this.el.setAttribute('aria-label', label);
    this.el.setAttribute('aria-valuemin', '0');
    this.el.setAttribute('aria-valuemax', '100');
    this.el.innerHTML = '<span class="trk"></span><span class="fill"></span><span class="knob"></span>';
    this.set(value);
    let id = -1;
    const at = (e: PointerEvent) => {
      const r = this.el.getBoundingClientRect();
      this.change((e.clientX - r.left) / Math.max(1, r.width));
    };
    this.el.addEventListener('pointerdown', (e) => { id = e.pointerId; this.el.setPointerCapture(id); at(e); });
    this.el.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
    const end = (e: PointerEvent) => { if (e.pointerId === id) id = -1; };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
      if (d) { e.preventDefault(); this.change(this.v + d * this.step); }
    });
  }

  get value(): number { return this.v; }

  set(v: number): void {
    this.v = Math.min(1, Math.max(0, v));
    this.el.style.setProperty('--v', this.v.toFixed(3));
    this.el.setAttribute('aria-valuenow', String(Math.round(this.v * 100)));
  }

  private change(v: number): void {
    const q = Math.round(Math.min(1, Math.max(0, v)) / 0.01) * 0.01;
    if (Math.abs(q - this.v) < 1e-4) return;
    this.set(q);
    this.onChange?.(this.v);
  }
}

/** Plain-text options; the active one gets the accent spray underline. */
export class PaintChoice<T extends string> {
  readonly el: HTMLElement;
  private cur: T;
  onChange: ((v: T) => void) | null = null;

  constructor(label: string, opts: { value: T; text: string }[], value: T, cls = '') {
    this.el = document.createElement('div');
    this.el.className = `pa-choice ${cls}`;
    this.el.setAttribute('role', 'radiogroup');
    this.el.setAttribute('aria-label', label);
    this.el.innerHTML = opts.map((o) => `<button class="pa-opt" role="radio" data-v="${o.value}"><span>${o.text}</span></button>`).join('');
    this.cur = value;
    this.paint();
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.pa-opt');
      if (!b) return;
      const v = b.dataset.v as T;
      if (v === this.cur) return;
      this.cur = v;
      this.paint();
      this.onChange?.(v);
    });
  }

  get value(): T { return this.cur; }
  set(v: T): void { this.cur = v; this.paint(); }

  private paint(): void {
    this.el.querySelectorAll<HTMLElement>('.pa-opt').forEach((b) => {
      const on = b.dataset.v === this.cur;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
  }
}
