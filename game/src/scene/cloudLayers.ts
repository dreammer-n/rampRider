import * as THREE from 'three';
import seaUrl from '@assets/env/cloud_sea_1024.webp?url';
import seaFirstUrl from '@assets/env/cloud_sea_256.webp?url';

/**
 * The cloud sea under the track (processed image in assets/env; the file is straight
 * alpha with the cloud colour bled under transparent pixels, premultiplied on upload, blended ONE / ONE_MINUS_SRC_ALPHA,
 * so filtering and mips never make fringes):
 *  - SEA: two tiled layers (the top one and a darker, bigger, rotated one 70 m lower, so gaps show depth and the
 *    tiling doesn't repeat visibly) plus a blue base far below. Planes follow the camera horizontally; the texture is
 *    in world space (no sliding) and drifts slowly. 160 m under the level's lowest point.
 * Drawn without tone mapping in display colours like the sky dome, hazing into the image's horizon colour with
 * distance. A 256 version (30 KB) loads at start and fades in; the 1024 one (≈ 270 KB) replaces it after gameReady
 * (streamIn). Neither blocks the first ride.
 * No cloud puffs near the road (removed on request: the sky image already has clouds at the horizon; the processed
 * sheet assets/env/cloud_puffs_sheet.webp stays in assets for later).
 * Draw calls: 3 (LOW: 2).
 */
const SEA_BELOW = 160;          // m under the track's lowest point
const LOWER_GAP = 70;           // m from the top sea layer to the lower one
const BASE_GAP = 420;           // m to the blue base
const SEA_SIZE = 7600;          // m, planes centred on the camera (camera far plane is 4000 m)
const TILE_A = 950, TILE_B = 1500;  // m per texture repeat
const WIND = new THREE.Vector2(1.2, 0.5);   // m/s drift of the top layer (the lower one drifts slower)
const HAZE = /* glsl */ `
  uniform vec3 horizon; uniform float bright;
  // haze toward the horizon colour with distance (premultiplied colour in, premultiplied out)
  vec4 haze(vec4 c, float dist, float near, float far, float maxH) {
    float h = smoothstep(near, far, dist) * maxH;
    c.rgb = mix(c.rgb, horizon * c.a, h);
    c.rgb *= bright;
    return c;
  }`;

function premulMaterial(defs: Record<string, string>, uniforms: Record<string, THREE.IUniform>, vs: string, fs: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: defs, uniforms, vertexShader: vs, fragmentShader: fs,
    transparent: true, depthWrite: false, toneMapped: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

export class CloudLayers {
  readonly group = new THREE.Group();
  private seaMats: THREE.ShaderMaterial[] = [];
  private sea: THREE.Mesh[] = [];
  private time = 0;
  private fade = 0;            // 0 → 1 once the textures are in
  private loaded = false;
  private maxAniso = 1;
  private streamed = false;

  private loadSea(url: string, done: (t: THREE.Texture) => void): THREE.Texture {
    const t = new THREE.TextureLoader().load(url, done);
    t.colorSpace = THREE.NoColorSpace;          // display values, used raw (drawn without tone mapping)
    t.premultiplyAlpha = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, this.maxAniso);
    return t;
  }

  /** after gameReady: swap the small first-load sea texture for the full one (same shader, no recompile) */
  streamIn(): void {
    if (this.streamed) return;
    this.streamed = true;
    this.loadSea(seaUrl, (t) => {
      const old = this.seaMats[0].uniforms.map.value as THREE.Texture;
      for (const m of this.seaMats) m.uniforms.map.value = t;
      old.dispose();
    });
  }

  constructor(horizonSrgb: number[], maxAniso: number) {
    this.group.name = 'clouds';
    const horizon = new THREE.Vector3(horizonSrgb[0], horizonSrgb[1], horizonSrgb[2]);
    this.maxAniso = maxAniso;
    const seaTex = this.loadSea(seaFirstUrl, () => { this.loaded = true; });
    // ---- sea: base (opaque-ish blue), lower layer, top layer
    const seaVs = /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const seaFs = /* glsl */ `
      uniform sampler2D map; uniform float tile; uniform vec2 drift; uniform float rot; uniform vec3 tint; uniform float opacity;
      ${HAZE}
      varying vec3 vWorld;
      void main() {
        float dist = length(vWorld - cameraPosition);
        #ifdef BASE
          vec4 c = vec4(tint, 1.0);
        #else
          float s = sin(rot), co = cos(rot);
          vec2 p = vec2(co * vWorld.x - s * vWorld.z, s * vWorld.x + co * vWorld.z) / tile + drift;
          vec4 c = texture2D(map, p);
          c.rgb *= tint;
        #endif
        c = haze(c, dist, 500.0, 3400.0, 0.9);
        c *= opacity * (1.0 - smoothstep(3000.0, 3750.0, dist));   // the plane's rim melts into the sky dome
        gl_FragColor = c;
      }`;
    const mk = (name: string, base: boolean, tile: number, rot: number, tint: number[], order: number) => {
      const m = premulMaterial(base ? { BASE: '' } : {}, {
        map: { value: seaTex }, tile: { value: tile }, drift: { value: new THREE.Vector2() }, rot: { value: rot },
        tint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) }, opacity: { value: 0 },
        horizon: { value: horizon }, bright: { value: 1 },
      }, seaVs, seaFs);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE).rotateX(-Math.PI / 2), m);
      mesh.name = name;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.seaMats.push(m);
      this.sea.push(mesh);
      this.group.add(mesh);
    };
    mk('cloud_base', true, 1, 0, [0.36, 0.57, 0.88], -60);
    mk('cloud_sea_lower', false, TILE_B, 0.61, [0.80, 0.86, 0.95], -59);
    mk('cloud_sea', false, TILE_A, 0, [1, 1, 1], -58);
  }

  /** Sea height for a level. `points`: track centreline samples. */
  place(points: readonly THREE.Vector3[]): void {
    let minY = Infinity;
    for (const p of points) minY = Math.min(minY, p.y);
    const seaY = minY - SEA_BELOW;
    const ys = [seaY, seaY - LOWER_GAP, seaY - BASE_GAP];
    this.sea[2].position.y = ys[0];
    this.sea[1].position.y = ys[1];
    this.sea[0].position.y = ys[2];
  }

  setQuality(tier: 'low' | 'medium' | 'high'): void {
    this.sea[1].visible = tier !== 'low';
  }

  setBrightness(k: number): void {
    for (const m of this.seaMats) m.uniforms.bright.value = k;
  }

  update(cam: THREE.Camera, dt: number): void {
    const cp = cam.position;
    for (const m of this.sea) { m.position.x = cp.x; m.position.z = cp.z; }
    this.time += dt;
    this.seaMats[2].uniforms.drift.value.set(this.time * WIND.x / TILE_A, this.time * WIND.y / TILE_A);
    this.seaMats[1].uniforms.drift.value.set(this.time * WIND.x * 0.5 / TILE_B, this.time * WIND.y * 0.5 / TILE_B);
    if (this.loaded && this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / 0.8);
      const f = this.fade * this.fade * (3 - 2 * this.fade);
      for (const m of this.seaMats) m.uniforms.opacity.value = f;
    }
  }

  dispose(): void {
    for (const m of this.sea) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  }
}
