import { InputState } from './InputState';
import { Keyboard } from './keyboard';
import { TouchControls } from './touch';
import { TiltSteer } from './tilt';

export class Input {
  readonly state = new InputState();
  readonly tilt = new TiltSteer();
  private kb: Keyboard;
  private touch: TouchControls;
  /** When set (tests / autopilot), replaces the human held state. */
  override: { throttle: number; brake: number; steer: number } | null = null;
  /** Settings: steering sensitivity 0.5..1.5 (below 1 also softens digital steering). */
  sensitivity = 1;

  constructor(touchRoot: HTMLElement, icons: HTMLElement) {
    this.kb = new Keyboard(this.state);
    this.touch = new TouchControls(this.state, touchRoot, icons);
  }

  /** Merge sources into the analog state. Call once per frame before simulation steps. */
  update(): void {
    const s = this.state, k = this.kb.held, t = this.touch.held;
    if (this.override) {
      s.throttle = this.override.throttle; s.brake = this.override.brake; s.steer = this.override.steer;
      return;
    }
    s.throttle = k.gas || t.gas ? 1 : 0;
    s.brake = k.brake || t.brake ? 1 : 0;
    const digital = (k.right || t.right ? 1 : 0) - (k.left || t.left ? 1 : 0);
    s.steer = digital !== 0 ? digital * Math.min(1, 0.4 + 0.6 * this.sensitivity) : this.tilt.steer(this.sensitivity);
    s.stunt = k.stunt || t.stunt;
  }

  /** Lift every held key and pad (an ad opened: nothing may stay pressed when it closes). */
  release(): void { this.kb.clear(); this.touch.release(); }

  /** Touch controls are shown only while riding (and only once touch is in use). */
  setTouchVisible(on: boolean): void { this.touch.setAllowed(on); }
  get touchActive(): boolean { return this.touch.isActive; }
}
export type { InputState };
