import { uiSound } from '../ui/screens/Screen';
import { emptyHeld, type HeldState, type InputState } from './InputState';

/**
 * On-screen buttons. Each button tracks its own set of pointers (pointer capture), so multi-touch works:
 * steer with the left thumb while holding GAS with the right.
 */
export class TouchControls {
  readonly held = emptyHeld();
  private active = false;
  private allowed = false;

  constructor(private input: InputState, private root: HTMLElement, icons: HTMLElement) {
    for (const el of root.querySelectorAll<HTMLButtonElement>('.tbtn')) this.bindHold(el);
    for (const el of icons.querySelectorAll<HTMLButtonElement>('.ibtn')) this.bindTap(el);
    // Show touch UI on touch devices, or as soon as any touch happens.
    if (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')) this.show();
    addEventListener('touchstart', () => this.show(), { once: true, passive: true });
  }

  show(): void {
    if (this.active) return;
    this.active = true;
    this.root.hidden = !this.allowed;
  }

  get isActive(): boolean { return this.active; }

  /** Riding: the buttons may show (once touch is in use). Menus: always hidden. Releases held buttons when hidden. */
  setAllowed(on: boolean): void {
    this.allowed = on;
    this.root.hidden = !(on && this.active);
    if (!on) this.release();
  }

  /** Lift every held pad (menus, ad opened). */
  release(): void {
    for (const k of Object.keys(this.held) as (keyof HeldState)[]) this.held[k] = false;
    this.restartHeld = false;
    this.root.querySelectorAll('.tbtn.down').forEach((b) => b.classList.remove('down'));
  }

  private bindHold(el: HTMLButtonElement) {
    const act = el.dataset.act as 'left' | 'right' | 'gas' | 'brake' | 'stunt';
    const key: keyof HeldState = act;
    const pointers = new Set<number>();
    const update = () => {
      this.held[key] = pointers.size > 0;
      el.classList.toggle('down', pointers.size > 0);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      pointers.add(e.pointerId);
      update();
    });
    const release = (e: PointerEvent) => { pointers.delete(e.pointerId); update(); };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** the respawn icon is down (held: restart the level) */
  restartHeld = false;

  private bindTap(el: HTMLButtonElement) {
    if (el.dataset.act === 'respawn') {
      const up = () => { this.restartHeld = false; el.classList.remove('hold'); };
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); this.restartHeld = true; el.classList.add('hold'); });
    }
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      uiSound.play('click');
      switch (el.dataset.act) {
        case 'respawn': this.input.respawn = true; break;
        case 'camera': this.input.camera = true; break;
        case 'pause': this.input.pause = true; break;
      }
    });
  }
}
