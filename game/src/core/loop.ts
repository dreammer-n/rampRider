/**
 * Fixed-step simulation (60 Hz) with interpolated rendering.
 * timeScale slows the simulation (slow-mo) without changing the step size, so physics stays stable.
 */
export const FIXED_DT = 1 / 60;
const MAX_STEPS = 5; // avoid the spiral of death on slow frames

export interface LoopHooks {
  frame?(): void;                    // once per frame before the steps (merge input)
  step(dt: number): void;            // one fixed physics/game step
  render(alpha: number, frameDt: number): void; // alpha = interpolation 0..1 between the last two steps
}

export class GameLoop {
  timeScale = 1;
  paused = false;
  private acc = 0;
  private last = 0;
  private raf = 0;
  frameMs = 0;

  constructor(private hooks: LoopHooks) {}

  start(): void {
    this.last = performance.now();
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > 0.25) dt = 0.25;
      else if (dt < 0) dt = 0; // the first frame's timestamp can be older than start(): never owe time
      const t0 = performance.now();
      this.hooks.frame?.();
      if (!this.paused) {
        this.acc += dt * this.timeScale;
        let n = 0;
        while (this.acc >= FIXED_DT && n < MAX_STEPS) {
          this.hooks.step(FIXED_DT);
          this.acc -= FIXED_DT;
          n++;
        }
        if (n === MAX_STEPS) this.acc = 0;
      }
      this.hooks.render(this.paused ? 1 : this.acc / FIXED_DT, dt);
      this.frameMs = performance.now() - t0;
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void { cancelAnimationFrame(this.raf); }

  /** Run n fixed steps immediately (tests / headless validation). */
  stepN(n: number): void { for (let i = 0; i < n; i++) this.hooks.step(FIXED_DT); }
}
