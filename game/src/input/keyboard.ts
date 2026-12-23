import { emptyHeld, type HeldState, type InputState } from './InputState';

const MAP: Record<string, keyof HeldState> = {
  KeyW: 'gas', ArrowUp: 'gas',
  KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'stunt',
};

export class Keyboard {
  readonly held = emptyHeld();
  private down = new Set<string>();

  constructor(private input: InputState) {
    addEventListener('keydown', this.onDown);
    addEventListener('keyup', this.onUp);
    addEventListener('blur', this.clear);
  }

  /** R is down (held: restart the level) */
  get restartHeld(): boolean { return this.down.has('KeyR'); }

  private onDown = (e: KeyboardEvent) => {
    if (MAP[e.code] || e.code === 'F3') e.preventDefault();
    if (e.repeat) return;
    this.down.add(e.code);
    const k = MAP[e.code];
    if (k) this.held[k] = true;
    switch (e.code) {
      case 'KeyR': this.input.respawn = true; break;
      case 'KeyC': this.input.camera = true; break;
      case 'Escape': case 'KeyP': this.input.pause = true; break;
      case 'F3': this.input.debug = true; break;
    }
  };

  private onUp = (e: KeyboardEvent) => {
    this.down.delete(e.code);
    const k = MAP[e.code];
    if (!k) return;
    // another key bound to the same action may still be held (W + ArrowUp)
    let still = false;
    for (const code of this.down) if (MAP[code] === k) still = true;
    this.held[k] = still;
  };

  /** Release every held key (blur, ad opened). */
  clear = () => {
    this.down.clear();
    Object.assign(this.held, emptyHeld());
  };
}
