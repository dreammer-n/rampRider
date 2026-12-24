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
 * One draw call: the plane is the top layer, and its shader follows the same view ray on to the two planes below and
 * blends the three itself (2026-12-23; was three stacked full-screen blends, same picture).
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

function premulMaterial(uniforms: Record<string, THREE.IUniform>, vs: string, fs: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: vs, fragmentShader: fs,
    transparent: true, depthWrite: false, toneMapped: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

export class CloudLayers {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private sea: THREE.Mesh;
  private time = 0;
  private fade = 0;            // 0 → 1 once the textures are in
  private loaded = false;
  private maxAniso = 1;
  private streamed = false;

  private loadSea(url: string, done: (t: THREE.Texture) => void): THREE.Texture {
    return this.seaTexture(new THREE.TextureLoader().load(url, done), true);
  }
  private seaTexture(t: THREE.Texture, premultiply: boolean): THREE.Texture {
    t.colorSpace = THREE.NoColorSpace;          // display values, used raw (drawn without tone mapping)
    t.premultiplyAlpha = premultiply;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, this.maxAniso);
    return t;
  }

  /** after gameReady: swap the small first-load sea texture for the full one (same shader, no recompile) */
  streamIn(): void {
    if (this.streamed) return;
    this.streamed = true;
    // decoded, flipped and premultiplied off the main thread (as an image element the upload froze a frame for 70 ms)
    new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'premultiply' }).load(seaUrl, (img) => {
      const t = this.seaTexture(new THREE.Texture(img), false);
      t.flipY = false;
      t.needsUpdate = true;
      const old = this.mat.uniforms.map.value as THREE.Texture;
      this.mat.uniforms.map.value = t;
      old.dispose();
    });
  }

  constructor(horizonSrgb: number[], maxAniso: number) {
    this.group.name = 'clouds';
    const horizon = new THREE.Vector3(horizonSrgb[0], horizonSrgb[1], horizonSrgb[2]);
    this.maxAniso = maxAniso;
    const seaTex = this.loadSea(seaFirstUrl, () => { this.loaded = true; });
    const seaVs = /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const seaFs = /* glsl */ `
      uniform sampler2D map; uniform float tileA, tileB, gapB, gapBase, lower, opacity; uniform vec2 driftA, driftB, rotB; uniform vec3 tintB, tintBase;
      ${HAZE}
      varying vec3 vWorld;
      // one layer (premultiplied) seen at distance dist; its rim melts into the sky dome
      vec4 rim(vec4 c, float dist) { return haze(c, dist, 500.0, 3400.0, 0.9) * (opacity * (1.0 - smoothstep(3000.0, 3750.0, dist))); }
      void main() {
        vec3 ray = vWorld - cameraPosition;
        float dist = length(ray), down = min(ray.y, -1.0);
        vec4 c = texture2D(map, vWorld.xz / tileA + driftA);
        c = rim(c, dist);
        float k = 1.0 + gapB / -down;                          // the lower layer, further along the same ray
        vec2 q = cameraPosition.xz + ray.xz * k;
        vec4 l = texture2D(map, vec2(rotB.y * q.x - rotB.x * q.y, rotB.x * q.x + rotB.y * q.y) / tileB + driftB);
        l.rgb *= tintB;
        c += rim(l, dist * k) * ((1.0 - c.a) * lower);
        c += rim(vec4(tintBase, 1.0), dist * (1.0 + gapBase / -down)) * (1.0 - c.a);
        gl_FragColor = c;
      }`;
    this.mat = premulMaterial({
      map: { value: seaTex }, tileA: { value: TILE_A }, tileB: { value: TILE_B },
      driftA: { value: new THREE.Vector2() }, driftB: { value: new THREE.Vector2() },
      rotB: { value: new THREE.Vector2(Math.sin(0.61), Math.cos(0.61)) }, lower: { value: 1 },
      gapB: { value: LOWER_GAP }, gapBase: { value: BASE_GAP },
      tintB: { value: new THREE.Vector3(0.80, 0.86, 0.95) }, tintBase: { value: new THREE.Vector3(0.36, 0.57, 0.88) },
      opacity: { value: 0 }, horizon: { value: horizon }, bright: { value: 1 },
    }, seaVs, seaFs);
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE).rotateX(-Math.PI / 2), this.mat);
    this.sea.name = 'cloud_sea';
    this.sea.renderOrder = -58;
    this.sea.frustumCulled = false;
    this.group.add(this.sea);
  }

  /** Sea height for a level. `points`: track centreline samples. */
  place(points: readonly THREE.Vector3[]): void {
    let minY = Infinity;
    for (const p of points) minY = Math.min(minY, p.y);
    this.sea.position.y = minY - SEA_BELOW;
  }

  setQuality(tier: 'low' | 'medium' | 'high'): void {
    this.mat.uniforms.lower.value = tier === 'low' ? 0 : 1;
  }

  setBrightness(k: number): void {
    this.mat.uniforms.bright.value = k;
  }

  update(cam: THREE.Camera, dt: number): void {
    const cp = cam.position;
    this.sea.position.x = cp.x;
    this.sea.position.z = cp.z;
    this.time += dt;
    this.mat.uniforms.driftA.value.set(this.time * WIND.x / TILE_A, this.time * WIND.y / TILE_A);
    this.mat.uniforms.driftB.value.set(this.time * WIND.x * 0.5 / TILE_B, this.time * WIND.y * 0.5 / TILE_B);
    if (this.loaded && this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / 0.8);
      const f = this.fade * this.fade * (3 - 2 * this.fade);
      this.mat.uniforms.opacity.value = f;
    }
  }

  dispose(): void {
    this.sea.geometry.dispose();
    this.mat.dispose();
  }
}
