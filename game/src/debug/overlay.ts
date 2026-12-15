import type * as THREE from 'three';

/** F3 debug overlay: fps, frame ms, draw calls, triangles, bike state. Hidden by default; enabled in dev or with ?debug. */
export class DebugOverlay {
  visible: boolean;
  private acc = 0;
  private frames = 0;
  private fps = 0;
  private worstMs = 0;
  readonly enabled: boolean;

  constructor(private el: HTMLElement) {
    const q = new URLSearchParams(location.search);
    this.enabled = import.meta.env.DEV || q.has('debug');
    this.visible = this.enabled && q.has('debug');
    el.hidden = !this.visible;
  }

  toggle(): void {
    if (!this.enabled) return;
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
  }

  get currentFps(): number { return this.fps; }

  /** Call every frame; text is rebuilt 4× per second. */
  update(dt: number, cpuMs: number, renderer: THREE.WebGLRenderer, lines: () => string[]): void {
    this.acc += dt;
    this.frames++;
    this.worstMs = Math.max(this.worstMs, dt * 1000);
    if (this.acc < 0.25) return;
    this.fps = this.frames / this.acc;
    const info = renderer.info.render;
    if (this.visible) {
      this.el.textContent = [
        `fps ${this.fps.toFixed(0)}  frame ${(1000 / this.fps).toFixed(1)} ms (worst ${this.worstMs.toFixed(0)})  cpu ${cpuMs.toFixed(1)} ms`,
        `calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(1)}k  px ${renderer.getPixelRatio().toFixed(2)}`,
        ...lines(),
      ].join('\n');
    }
    this.acc = 0;
    this.frames = 0;
    this.worstMs = 0;
  }
}
