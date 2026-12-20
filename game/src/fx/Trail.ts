import * as THREE from 'three';

/**
 * Cosmetic trail (shop STYLE → TRAILS): a fading ribbon from the rear of the bike, one draw call, no per-frame
 * allocation (ring buffer of points, the vertex buffer is rewritten in place). Shows while riding fast or in the air.
 * The ribbon stands upright (it spans the bike's up axis): from the chase camera it reads as a thin speed streak, not as
 * a stripe painted on the road.
 */
const N = 40;                 // ribbon points
const SAMPLE = 1 / 45;        // s between points
const WIDTH = 0.16;           // m (upright)
const LIFE = 0.45;            // s a point stays visible
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Trail {
  readonly mesh: THREE.Mesh;
  private pts = new Float32Array(N * 3);
  private side = new Float32Array(N * 3);
  private age = new Float32Array(N).fill(99);
  private head = 0;
  private acc = 0;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private mat: THREE.MeshBasicMaterial;
  private on = false;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(N * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending });
    this.mat.name = 'trail';
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'trail';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** '' = no trail */
  setColor(hex: string): void {
    this.on = !!hex;
    if (hex) this.mat.color.setStyle(hex);
    this.clear();
  }

  clear(): void { this.age.fill(99); this.mesh.visible = false; }

  /** Render frame: `tail` = world point behind the bike, `side` = the axis the ribbon spans (bike up), `emit` = fast or airborne. */
  update(dt: number, tail: THREE.Vector3, side: THREE.Vector3, emit: boolean): void {
    if (!this.on) return;
    for (let i = 0; i < N; i++) this.age[i] += dt;
    this.acc += dt;
    if (emit && this.acc >= SAMPLE) {
      this.acc = 0;
      this.head = (this.head + 1) % N;
      const j = this.head * 3;
      this.pts[j] = tail.x; this.pts[j + 1] = tail.y; this.pts[j + 2] = tail.z;
      this.side[j] = side.x; this.side[j + 1] = side.y; this.side[j + 2] = side.z;
      this.age[this.head] = 0;
    }
    let any = false;
    const P = this.pos.array as Float32Array, C = this.col.array as Float32Array;
    for (let k = 0; k < N; k++) {
      const i = (this.head - k + N) % N, j = i * 3;
      const life = Math.max(0, 1 - this.age[i] / LIFE) * (1 - k / N);
      if (life > 0) any = true;
      const w = WIDTH * 0.5 * (0.4 + 0.6 * life);
      _a.set(this.pts[j], this.pts[j + 1], this.pts[j + 2]);
      _b.set(this.side[j], this.side[j + 1], this.side[j + 2]).multiplyScalar(w);
      P[k * 6] = _a.x - _b.x; P[k * 6 + 1] = _a.y - _b.y; P[k * 6 + 2] = _a.z - _b.z;
      P[k * 6 + 3] = _a.x + _b.x; P[k * 6 + 4] = _a.y + _b.y; P[k * 6 + 5] = _a.z + _b.z;
      const a = life * 0.6;
      for (let v = 0; v < 2; v++) { const c = (k * 2 + v) * 4; C[c] = a; C[c + 1] = a; C[c + 2] = a; C[c + 3] = a; }
    }
    this.pos.needsUpdate = this.col.needsUpdate = true;
    this.mesh.visible = any;
  }
}
