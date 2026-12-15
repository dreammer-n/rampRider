import * as THREE from 'three';

/**
 * rider_gear has no textures: a per-face `_gear` id picks leather / metal / rubber / navy leather, plus a fine grain
 * (table in assets/ASSETS.md). Apply ONLY to materials named rider_gear: the LOD1 mesh carries `_gear` on its
 * rider_body primitive too, and patching rider_body turns the face black.
 * `m.userData.trim` (a uniform) holds the navy trim colour (_gear 3); the garage recolours it with the suit
 * (rider/appearance.ts). `userData.gloves` / `userData.boots` (vec4 uniforms: rgb linear, a = on) recolour the leather of the
 * parts tagged by the `_part` attribute (1 gloves, 2 boots; set in RiderRig before merging).
 */
export function applyGearShader(m: THREE.MeshStandardMaterial): void {
  if (m.userData.gear) return;
  m.userData.gear = true;
  m.color.set(0xffffff);
  m.roughness = 1;
  m.metalness = 1;
  m.map = null;
  const trim = { value: new THREE.Color(0.016, 0.031, 0.11) }; // linear
  m.userData.trim = trim;
  const gloves = { value: new THREE.Vector4(0, 0, 0, 0) }, boots = { value: new THREE.Vector4(0, 0, 0, 0) };
  m.userData.gloves = gloves;
  m.userData.boots = boots;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTrim = trim;
    sh.uniforms.uGloves = gloves;
    sh.uniforms.uBoots = boots;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _gear;\nattribute float _part;\nvarying float vGear;\nvarying float vPart;\nvarying vec3 vObjP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGear = _gear;\nvPart = _part;\nvObjP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTrim;\nuniform vec4 uGloves;\nuniform vec4 uBoots;\nvarying float vPart;\nvarying float vGear;\nvarying vec3 vObjP;\nfloat gHash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }')
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'int gid = int(vGear + .5);',
        'vec3 gc = gid == 1 ? vec3(.62, .62, .64) : gid == 2 ? vec3(.018) : gid == 3 ? uTrim : vec3(.012, .012, .013);',
        'int pid = int(vPart + .5);',
        'if (gid == 0 && pid == 1 && uGloves.a > .5) gc = uGloves.rgb;',
        'if (gid == 0 && pid == 2 && uBoots.a > .5) gc = uBoots.rgb;',
        'float gn = .5 + .16 * (gHash(floor(vObjP * 900.)) - .5);',
        'diffuseColor.rgb = gc * (.75 + .25 * gn * 2.);',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gid == 1 ? .22 : gid == 2 ? .8 : gid == 3 ? .52 : .42;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gid == 1 ? 1. : 0.;');
  };
  m.needsUpdate = true;
}
