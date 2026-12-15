/**
 * Tilt steering (setting, phones): device roll → steer -1..1. Portrait reads gamma; landscape reads beta, signed by the
 * screen angle. 3° dead zone; full lock at 26° / sensitivity. iOS asks for permission (must come from a tap).
 */
type OrientationCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

export class TiltSteer {
  private gamma = 0;
  private beta = 0;
  private on = false;
  private seen = false;

  static available(): boolean {
    return typeof window.DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  }

  /** Call from a user gesture. Resolves false if the user denies it or there is no sensor. */
  static async request(): Promise<boolean> {
    const C = window.DeviceOrientationEvent as unknown as OrientationCtor | undefined;
    if (!C) return false;
    if (typeof C.requestPermission === 'function') {
      try { return (await C.requestPermission()) === 'granted'; } catch { return false; }
    }
    return true;
  }

  enable(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (on) addEventListener('deviceorientation', this.onOrient);
    else { removeEventListener('deviceorientation', this.onOrient); this.gamma = this.beta = 0; this.seen = false; }
  }

  get active(): boolean { return this.on && this.seen; }

  steer(sensitivity: number): number {
    if (!this.active) return 0;
    const a = screen.orientation?.angle ?? 0;
    const roll = a === 90 ? this.beta : a === 270 || a === -90 ? -this.beta : this.gamma;
    const dz = 3, full = 26 / sensitivity;
    const m = Math.max(0, Math.abs(roll) - dz) / (full - dz);
    return Math.sign(roll) * Math.min(1, m);
  }

  private onOrient = (e: DeviceOrientationEvent): void => {
    if (e.gamma === null || e.beta === null) return;
    this.seen = true;
    this.gamma = e.gamma;
    this.beta = e.beta;
  };
}
