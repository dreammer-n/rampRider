import * as THREE from 'three';

/**
 * A 1×1 white texture. A plain-coloured material that uses it as `map` and `emissiveMap` looks exactly the same but
 * shares its shader program with the textured materials of its kind: one program less to compile at load.
 */
export function whiteMap(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
