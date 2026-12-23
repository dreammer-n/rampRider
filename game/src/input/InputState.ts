/** One merged input state per frame. Analog axes are -1..1 / 0..1; one-shot actions are edge flags. */
export class InputState {
  throttle = 0;   // GAS / W
  brake = 0;      // BRAKE / S
  steer = 0;      // -1 left .. +1 right
  stunt = false;  // Space (held)
  // edge-triggered actions, consumed by the game each step
  respawn = false;
  restart = false;   // R / respawn icon held for RESTART_HOLD: restart the level
  camera = false;
  pause = false;
  debug = false;

  consumeEdges(): void {
    this.respawn = this.restart = this.camera = this.pause = this.debug = false;
  }
}

/** Sources write raw held state here; the merger combines keyboard and touch. */
export interface HeldState { left: boolean; right: boolean; gas: boolean; brake: boolean; stunt: boolean; }
export const emptyHeld = (): HeldState => ({ left: false, right: false, gas: false, brake: false, stunt: false });
