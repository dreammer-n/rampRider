import * as THREE from 'three';

/**
 * Spark particles for metal scraping on the ground (crashed bike sliding on its side). One pooled THREE.Points draw,
 * additive, fixed capacity, no allocation per frame. Particles fly back from the contact with some scatter and gravity,
 * fade from yellow-white to orange and die after ~0.25–0.5 s.
 */
const MAX = 192;
const _d = new THREE.Vector3();

export class Sparks {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private max = new Float32Array(MAX);
  private next = 0;
  private acc = 0;
  private alive = 0;
  private seed = 1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.PointsMaterial({ size: 0.07, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.name = 'sparks';
    this.points.visible = false;
  }

  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  /** Emit for `dt` seconds at a contact point moving with velocity v (m/s). Rate scales with speed. */
  emit(dt: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const sp = Math.hypot(vx, vy, vz);
    this.acc += dt * Math.min(400, sp * 22);
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.next, j = i * 3;
      this.next = (this.next + 1) % MAX;
      this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
      // mostly backwards along the slide (sparks keep part of the bike's speed), scattered and kicked up
      _d.set(this.rnd() - 0.5, this.rnd() * 0.8 + 0.2, this.rnd() - 0.5).multiplyScalar(4 + sp * 0.25);
      this.vel[j] = vx * 0.55 + _d.x; this.vel[j + 1] = Math.max(0, vy) + _d.y; this.vel[j + 2] = vz * 0.55 + _d.z;
      this.max[i] = this.life[i] = 0.25 + this.rnd() * 0.25;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      const j = i * 3;
      if (this.life[i] <= 0) { this.col[j] = this.col[j + 1] = this.col[j + 2] = 0; continue; }
      this.life[i] -= dt;
      this.vel[j + 1] -= 9.81 * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      this.col[j] = 3 * k; this.col[j + 1] = 2.2 * k * k; this.col[j + 2] = 0.8 * k * k * k;
      alive++;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    if (alive > 0 || this.points.visible) {
      (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  clear(): void { this.life.fill(0); this.alive = 0; this.points.visible = false; }

  get count(): number { return this.alive; }
}
