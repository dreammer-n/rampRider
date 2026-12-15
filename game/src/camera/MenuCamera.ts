import * as THREE from 'three';

/**
 * Menu camera: a slow orbit around the parked bike (title, results, garage turntable). Placement is relative to the
 * bike's heading; `aspect` < 1 (portrait) pulls back and raises the look point so the rider sits between the logo and
 * the buttons.
 */
export class MenuCamera {
  readonly target = new THREE.Vector3();
  readonly fwd = new THREE.Vector3(0, 0, 1);
  angle = 2.4;          // rad around the bike, 0 = straight ahead of it
  speed = 0.07;         // rad/s
  radius = 4.4;
  height = 1.35;
  lookUp = 0.85;        // look point above the bike root (m)
  fov = 40;
  /** Where the look point lands on screen (NDC, -1..1) so the bike sits in the gap the screen's layout leaves. */
  readonly framePortrait = { x: 0, y: 0 };
  readonly frameLandscape = { x: 0, y: 0 };
  /** Orbit centre offset from the bike (m): x = to the bike's left, y = forward. Eased, so a focus change glides
   *  (e.g. onto the rider standing beside the bike on the results and garage screens). */
  readonly focus = new THREE.Vector2();
  private fcur = new THREE.Vector2();
  private right = new THREE.Vector3();
  private look = new THREE.Vector3();
  private centre = new THREE.Vector3();

  /** Orbit placement and on-screen framing for one screen. */
  set(angle: number, radius: number, height: number, portrait: { x: number; y: number }, landscape: { x: number; y: number }, lookUp = 0.85): void {
    this.angle = angle; this.radius = radius; this.height = height; this.lookUp = lookUp;
    Object.assign(this.framePortrait, portrait); Object.assign(this.frameLandscape, landscape);
  }

  /** Centre the orbit on `pos` with the bike facing `fwd` (horizontal part is used). */
  setTarget(pos: THREE.Vector3, fwd: THREE.Vector3): void {
    this.target.copy(pos);
    this.fwd.set(fwd.x, 0, fwd.z).normalize();
    this.right.set(-this.fwd.z, 0, this.fwd.x);
  }

  /** Jump the eased focus to its goal (screen cuts). */
  snapFocus(): void { this.fcur.copy(this.focus); }

  update(cam: THREE.PerspectiveCamera, dt: number): void {
    this.angle += this.speed * dt;
    this.fcur.lerp(this.focus, 1 - Math.exp(-dt * 3.5));
    const C = this.centre.copy(this.target).addScaledVector(this.right, -this.fcur.x).addScaledVector(this.fwd, this.fcur.y);
    const portrait = cam.aspect < 1;
    const r = this.radius * (portrait ? 1.35 : 1), h = this.height * (portrait ? 1.25 : 1);
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    cam.position.copy(C).addScaledVector(this.fwd, c * r).addScaledVector(this.right, s * r);
    cam.position.y += h;
    this.look.copy(C);
    this.look.y += this.lookUp + (portrait ? -0.25 : 0);
    if (cam.fov !== this.fov) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.lookAt(this.look);
    const fr = portrait ? this.framePortrait : this.frameLandscape;
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    if (fr.x) cam.rotateY(Math.atan(fr.x * tv * cam.aspect));
    if (fr.y) cam.rotateX(Math.atan(-fr.y * tv));
  }
}
