import * as THREE from 'three';
import skyHiUrl from '@assets/env/sky_cloudtop2_4096.webp?url';
import skyLoUrl from '@assets/env/sky_cloudtop2_2048.webp?url';
import ENV from '@assets/env/env_meta.json';
import { CloudLayers } from './cloudLayers';

/**
 * Sky world (reference: a track above a cloud sea, pre-M6 follow-up). Sky, environment light and sun come from the
 * processed sky image `assets/env/sky_cloudtop2_*.webp` (4096×2048 on medium / high, 2048×1024 on low) and the numbers measured from it (`env_meta.json`):
 *  - the sky is a dome around the camera drawn WITHOUT tone mapping, so it shows the image's own colours (scene
 *    tone mapping would grey its whites); the cloud sea (cloudLayers.ts) is drawn the same way;
 *  - the sun light comes from where the sun is drawn (59.5° up) in the colour of its glow, so shadows agree;
 *  - fog fades the track into the image's horizon colour (the fog colour is solved through the renderer's tone
 *    mapping so the tone-mapped track ends at exactly that colour);
 *  - PBR reflections use a pre-filtered environment map made once from the same image (no per-frame PMREM);
 *  - high-key fill like the reference (bright, sunny, soft shadows): a near-white bounce from the cloud sea below and
 *    a pale sky from above, so shadow sides stay light instead of going dark blue.
 * Until the sky image arrives (≈ 300 / 125 KB, loaded right away, never blocks the first ride) the clear colour is the
 * horizon colour.
 */
export interface Environment {
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  follow(target: THREE.Vector3): void;
  /** Quality tiers: sun shadow map resolution. */
  setShadowSize(n: number): void;
  /** Quality tier: sky image size (medium / high swap the dome to the 4096 image) and cloud layers. */
  setQuality(tier: 'low' | 'medium' | 'high'): void;
  /**
   * Loading screen: the 2048 sky on the dome and as the PBR environment, before the shaders are compiled. Setting
   * scene.environment later would recompile every PBR material (a multi-second freeze right after the game starts).
   */
  preload(): Promise<void>;
  /** New level: cloud sea height under the track. */
  setLevel(points: readonly THREE.Vector3[]): void;
  /** Per rendered frame, before rendering. */
  update(cam: THREE.Camera, frameDt: number): void;
  /** Menu dimming: the untone-mapped sky / clouds follow the exposure change. */
  setBrightness(k: number): void;
  readonly clouds: CloudLayers;
  dispose(): void;
}

/** Light levels (tuned against the reference: bright track, rider and bike, light shadows). */
const FILL = { env: 1.0, hemi: 1.6, sun: 3.6 };

const srgb = (c: number[]) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);

/** three.js ACESFilmic (exposure → display linear), used to solve the fog colour. */
function aces(c: THREE.Vector3, exposure: number, out: THREE.Vector3): THREE.Vector3 {
  const k = exposure / 0.6;
  const r = c.x * k, g = c.y * k, b = c.z * k;
  // ACESInputMat (rows of three's column-major mat3)
  const x = 0.59719 * r + 0.35458 * g + 0.04823 * b;
  const y = 0.07600 * r + 0.90834 * g + 0.01566 * b;
  const z = 0.02840 * r + 0.13383 * g + 0.83777 * b;
  const f = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
  const X = f(x), Y = f(y), Z = f(z);
  out.set(1.60475 * X - 0.53108 * Y - 0.07367 * Z, -0.10208 * X + 1.10813 * Y - 0.00605 * Z, -0.00327 * X - 0.07276 * Y + 1.07602 * Z);
  return out.set(THREE.MathUtils.clamp(out.x, 0, 1), THREE.MathUtils.clamp(out.y, 0, 1), THREE.MathUtils.clamp(out.z, 0, 1));
}

/** Linear scene colour whose tone-mapped output equals `display` (linear display colour). */
function untonemap(display: THREE.Color, exposure: number): THREE.Color {
  const t = new THREE.Vector3(display.r, display.g, display.b), x = t.clone(), o = new THREE.Vector3();
  for (let i = 0; i < 60; i++) { aces(x, exposure, o); x.addScaledVector(t.clone().sub(o), 1.2).max(new THREE.Vector3()); }
  return new THREE.Color(x.x, x.y, x.z);
}

export function createEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowSize: number): Environment {
  const sky = ENV.sky;
  const sunDir = new THREE.Vector3(sky.sun_dir[0], sky.sun_dir[1], sky.sun_dir[2]).normalize();
  const horizon = srgb(sky.horizon_rgb);            // linear working colour of the image's horizon haze
  scene.background = null;
  renderer.setClearColor(horizon, 1);
  scene.fog = new THREE.Fog(untonemap(horizon, renderer.toneMappingExposure), 300, 2600);

  // ---- sky dome: the equirect image around the camera, raw display colours (no tone mapping / colour conversion)
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: null as THREE.Texture | null }, bright: { value: 1 }, fallback: { value: new THREE.Vector3(...sky.horizon_rgb) } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;                       // on the far plane: never clipped, behind everything
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float bright; uniform vec3 fallback;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        // three.js equirect convention (same as env_meta.json's sun_dir)
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 c = fallback;
        #ifdef HAS_MAP
          // u jumps 1 → 0 where the image wraps: plain sampling sees a huge derivative there and picks the smallest
          // mip, a dashed 1-px line down the sky. Take the u derivative from a copy that wraps on the other side.
          float u2 = fract(uv.x + 0.5);
          float ux = dFdx(uv.x), uy = dFdy(uv.x), u2x = dFdx(u2), u2y = dFdy(u2);
          if (abs(u2x) + abs(u2y) < abs(ux) + abs(uy)) { ux = u2x; uy = u2y; }
          c = textureGrad(map, uv, vec2(ux, dFdx(uv.y)), vec2(uy, dFdy(uv.y))).rgb;
        #endif
        gl_FragColor = vec4(c * bright, 1.0);
      }`,
    depthWrite: false,
    depthTest: false,
    side: THREE.BackSide,
    toneMapped: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), skyMat);
  dome.name = 'sky';
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  scene.add(dome);

  // ---- environment light: placeholder gradient now, the sky image's PMREM once it loads
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT: THREE.WebGLRenderTarget | null = null;
  scene.environmentIntensity = FILL.env;

  // pale sky above (zenith blue mixed toward the horizon white), cloud-sea white below
  const skyFill = srgb(sky.zenith_rgb).lerp(srgb(sky.horizon_rgb), 0.6);
  const bounce = srgb(sky.horizon_rgb).lerp(new THREE.Color(1, 0.98, 0.95), 0.5);
  scene.add(new THREE.HemisphereLight(skyFill, bounce, FILL.hemi));
  const sun = new THREE.DirectionalLight(srgb(sky.sun_light_rgb), FILL.sun);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 140;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  const clouds = new CloudLayers(sky.horizon_rgb, renderer.capabilities.getMaxAnisotropy());
  scene.add(clouds.group);

  let hiLoaded = false;
  const domeTex = (tex: THREE.Texture) => {
    tex.colorSpace = THREE.NoColorSpace;        // raw display values for the dome
    tex.wrapS = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());   // crisper toward the horizon
    return tex;
  };
  /** the 2048 image: dome + PBR environment (awaited on the loading screen) */
  const preload = async () => {
    const tex = domeTex(await new THREE.TextureLoader().loadAsync(skyLoUrl));
    skyMat.uniforms.map.value = tex;
    skyMat.defines.HAS_MAP = '';
    skyMat.needsUpdate = true;
    // the same image, colour-managed, for PBR reflections (made once, then the copy is dropped)
    const lin = tex.clone();
    lin.colorSpace = THREE.SRGBColorSpace;
    lin.mapping = THREE.EquirectangularReflectionMapping;
    lin.needsUpdate = true;
    envRT?.dispose();
    envRT = pmrem.fromEquirectangular(lin);
    scene.environment = envRT.texture;
    lin.dispose();
  };
  /** medium / high: only the dome picture changes to 4096 (same shader, no recompile) */
  const loadHi = () => {
    hiLoaded = true;
    new THREE.TextureLoader().load(skyHiUrl, (tex) => {
      const old = skyMat.uniforms.map.value as THREE.Texture | null;
      skyMat.uniforms.map.value = domeTex(tex);
      old?.dispose();
    });
  };

  const off = new THREE.Vector3().copy(sunDir).multiplyScalar(70);
  return {
    sun,
    sunDir,
    clouds,
    follow(target: THREE.Vector3) {
      sun.target.position.copy(target);
      sun.position.copy(target).add(off);
    },
    setShadowSize(n: number) {
      if (sun.shadow.mapSize.x === n) return;
      sun.shadow.mapSize.set(n, n);
      sun.shadow.map?.dispose();
      (sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    },
    setQuality(tier) {
      if (!hiLoaded && tier !== 'low' && renderer.capabilities.maxTextureSize >= 4096) loadHi();
      clouds.setQuality(tier);
    },
    preload,
    setLevel(points) { clouds.place(points); },
    update(cam, frameDt) {
      dome.position.copy(cam.position);
      clouds.update(cam, frameDt);
    },
    setBrightness(k) { skyMat.uniforms.bright.value = k; clouds.setBrightness(k); },
    dispose() { envRT?.dispose(); pmrem.dispose(); clouds.dispose(); },
  };
}
