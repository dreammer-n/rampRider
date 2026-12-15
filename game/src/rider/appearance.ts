import * as THREE from 'three';
import type { RiderRig } from './RiderRig';
import type { BikeVisual } from '../bike/BikeVisual';
import type { BikeParams, ColorParams, HelmetParams, SuitParams } from '../gameplay/catalog';

/**
 * Garage looks through recolourable material slots (no texture swaps, no GLB edits):
 *  - suit: the navy leather painted into rider_body's atlas is found by hue in the shader (blue-dominant texels; skin,
 *    hair and face are warm) and re-tinted keeping its luminance (folds, seams and wear stay); the gear trim follows.
 *  - helmet: the dark shell texels are re-tinted by luminance; stripe patterns are drawn in the helmet's object space.
 *  - bike: the `paint` slot's colour factor (ASSETS.md: recolour by factor only).
 *  - gloves / boots: the leather of those parts inside rider_gear (gearMaterial.ts, `_part` tag).
 *  - rims: the wheel meshes get their own copy of the bike's atlas material; bright, unsaturated (metal) texels are
 *    re-tinted by luminance, tyres stay black.
 * All are uniforms: changing an item costs no shader compile.
 */
const NAVY_LUM = 0.025;   // mean linear luminance of the shipped navy suit texels
const SHELL_LUM = 0.03;   // mean linear luminance of the helmet shell texels
const PATTERN: Record<HelmetParams['pattern'], number> = { none: 0, stripe: 1, twin: 2, split: 3 };

export class Appearance {
  private suit = { value: new THREE.Color() };
  private suitOn = { value: 0 };
  private trims: { value: THREE.Color }[] = [];
  private hBase = { value: new THREE.Color() };
  private hStripe = { value: new THREE.Color() };
  private hPattern = { value: 0 };
  private hOn = { value: 0 };
  private helmetMats: THREE.MeshPhysicalMaterial[] = [];
  private defaultTrim = new THREE.Color(0.016, 0.031, 0.11);
  private gloves: { value: THREE.Vector4 }[] = [];
  private boots: { value: THREE.Vector4 }[] = [];
  private rim = { value: new THREE.Vector4(0, 0, 0, 0) };

  constructor(rider: RiderRig, private bike: BikeVisual) {
    const seen = new Set<THREE.Material>();
    const patch = (root: THREE.Object3D) => root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of ([] as THREE.Material[]).concat(m.material)) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        if (mat.name === 'rider_body') this.patchSuit(mat as THREE.MeshStandardMaterial);
        else if (mat.name === 'rider_gear' && mat.userData.trim) {
          this.trims.push(mat.userData.trim);
          if (mat.userData.gloves) { this.gloves.push(mat.userData.gloves); this.boots.push(mat.userData.boots); }
        }
        else if (mat.name === 'rider_helmet') this.patchHelmet(mat as THREE.MeshPhysicalMaterial);
      }
    });
    patch(rider.root);
    for (const h of rider.helmetParts) patch(h);
    this.patchRims(bike.root);
  }

  setGloves(p: ColorParams): void { for (const u of this.gloves) setSlot(u.value, p.color, 0.8); }
  setBoots(p: ColorParams): void { for (const u of this.boots) setSlot(u.value, p.color, 0.8); }
  setRims(p: ColorParams): void { setSlot(this.rim.value, p.color, 1); }

  private patchRims(root: THREE.Object3D): void {
    let clone: THREE.MeshStandardMaterial | null = null;
    root.traverse((o) => {
      if (!/^wheel_(front|rear)/.test(o.name)) return;
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh || Array.isArray(m.material)) return;
        const src = m.material as THREE.MeshStandardMaterial;
        if (src.name === 'paint' || src.name === 'glass_emissive') return;
        if (!clone) {
          clone = src.clone();
          clone.name = src.name + '_rims';
          clone.onBeforeCompile = (sh) => {
            sh.uniforms.uRim = this.rim;
            sh.fragmentShader = sh.fragmentShader
              .replace('#include <common>', '#include <common>\nuniform vec4 uRim;')
              .replace('#include <map_fragment>', [
                '#include <map_fragment>',
                'if (uRim.a > .5) {',
                '  vec3 c = diffuseColor.rgb;',
                '  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));',
                '  float k = smoothstep(.12, .3, mx) * (1. - smoothstep(.12, .3, (mx - mn) / max(mx, 1e-4)));',
                '  diffuseColor.rgb = mix(c, uRim.rgb * clamp(mx / .45, .3, 1.6), k);',
                '}',
              ].join('\n'));
          };
          clone.customProgramCacheKey = () => 'rr_rims';
        }
        m.material = clone;
      });
    });
  }

  setSuit(p: SuitParams, isDefault: boolean): void {
    this.suit.value.setStyle(p.main);
    this.suitOn.value = isDefault ? 0 : 1;
    const trim = isDefault ? this.defaultTrim : new THREE.Color().setStyle(p.trim);
    for (const t of this.trims) t.value.copy(trim);
  }

  setHelmet(p: HelmetParams, isDefault: boolean): void {
    this.hBase.value.setStyle(p.base);
    this.hStripe.value.setStyle(p.stripe);
    this.hPattern.value = PATTERN[p.pattern] ?? 0;
    this.hOn.value = isDefault ? 0 : 1;
    for (const m of this.helmetMats) m.clearcoat = isDefault ? m.userData.cc0 : p.gloss;
  }

  setBike(p: BikeParams): void { this.bike.paint?.color.setStyle(p.paint); }

  private patchSuit(m: THREE.MeshStandardMaterial): void {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSuit = this.suit;
      sh.uniforms.uSuitOn = this.suitOn;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSuit;\nuniform float uSuitOn;')
        .replace('#include <map_fragment>', [
          '#include <map_fragment>',
          'if (uSuitOn > .5) {',
          '  vec3 c = diffuseColor.rgb;',
          '  float blue = (c.b - max(c.r, c.g)) / max(c.b, 1e-4);',
          '  float k = smoothstep(.3, .55, blue) * (1. - smoothstep(.25, .4, c.b));',
          `  float l = dot(c, vec3(.2126, .7152, .0722)) / ${NAVY_LUM.toFixed(3)};`,
          '  diffuseColor.rgb = mix(c, uSuit * clamp(l, .25, 2.2), k);',
          '}',
        ].join('\n'));
    };
    m.customProgramCacheKey = () => 'rr_suit';
    m.needsUpdate = true;
  }

  private patchHelmet(m: THREE.MeshPhysicalMaterial): void {
    m.userData.cc0 = m.clearcoat;
    this.helmetMats.push(m);
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uHBase: this.hBase, uHStripe: this.hStripe, uHPattern: this.hPattern, uHOn: this.hOn });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHelmP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHelmP = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHBase;\nuniform vec3 uHStripe;\nuniform float uHPattern;\nuniform float uHOn;\nvarying vec3 vHelmP;')
        .replace('#include <map_fragment>', [
          '#include <map_fragment>',
          'if (uHOn > .5) {',
          '  vec3 c = diffuseColor.rgb;',
          '  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));',
          '  float red = smoothstep(.45, .7, (c.r - max(c.g, c.b)) / max(c.r, 1e-4));',  // keep the small red details
          `  float l = clamp(dot(c, vec3(.2126, .7152, .0722)) / ${SHELL_LUM.toFixed(3)}, .35, 1.6);`,
          '  float x = vHelmP.x, aw = fwidth(x) * 1.5;',
          '  float s = 0.;',
          '  if (uHPattern > .5 && uHPattern < 1.5) s = 1. - smoothstep(.022 - aw, .022 + aw, abs(x));',
          '  else if (uHPattern > 1.5 && uHPattern < 2.5) s = 1. - smoothstep(.009 - aw, .009 + aw, abs(abs(x) - .036));',
          '  else if (uHPattern > 2.5) s = smoothstep(-aw, aw, x);',
          '  diffuseColor.rgb = mix(mix(uHBase, uHStripe, s) * l, c, red);',
          '}',
        ].join('\n'));
    };
    m.customProgramCacheKey = () => 'rr_helmet';
    m.needsUpdate = true;
  }
}

/** colour slot uniform: rgb (linear) × gain, a = on; '' = as modelled */
function setSlot(v: THREE.Vector4, hex: string, gain: number): void {
  if (!hex) { v.w = 0; return; }
  const c = new THREE.Color().setStyle(hex);
  v.set(c.r * gain, c.g * gain, c.b * gain, 1);
}
