// Base for menu screens: a full-viewport section in the single UI layer (#ui) over the live 3D scene.
import { animateIn, jitter } from '../paint/paint';
import './screens.css';
import type { UiSoundName } from '../../audio/uiSounds';

export type UiSound = UiSoundName;

/** Audio hook for UI sounds: main points it at the audio system (src/audio/uiSounds.ts). */
export const uiSound = { play: (_s: UiSound): void => {} };

export abstract class Screen {
  readonly el: HTMLElement;
  private handlers = new Map<string, () => void>();

  constructor(cls: string, html: string) {
    this.el = document.createElement('section');
    this.el.className = `scr ${cls}`;
    this.el.hidden = true;
    this.el.innerHTML = html;
    (document.getElementById('ui') ?? document.body).append(this.el);
    // one delegated click handler per screen: [data-act] buttons
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!b || !this.el.contains(b) || b.hasAttribute('disabled')) return;
      const h = this.handlers.get(b.dataset.act!);
      if (h) { uiSound.play(b.dataset.act === 'back' ? 'back' : 'click'); h(); }
    });
  }

  get visible(): boolean { return !this.el.hidden; }

  /** Registers the action for [data-act=name] buttons. */
  on(act: string, fn: () => void): this { this.handlers.set(act, fn); return this; }

  protected q<T extends HTMLElement = HTMLElement>(sel: string): T { return this.el.querySelector(sel) as T; }

  show(): void {
    this.el.hidden = false;
    jitter(this.el);
    animateIn(this.el);
  }

  hide(): void { this.el.hidden = true; }
}
