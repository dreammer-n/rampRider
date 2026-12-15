import * as THREE from 'three';

/**
 * Allocation-free world-space helpers. They read matrixWorld directly, so callers must keep matrices current
 * (root.updateMatrixWorld(true) after posing, and every setter below refreshes the bone's subtree).
 */
const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export function wpos(o: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  return out.setFromMatrixPosition(o.matrixWorld);
}

export function wquat(o: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  o.matrixWorld.decompose(_p, out, _s);
  return out;
}

/** Give `b` the world rotation `q` (keeps its local position) and refresh its subtree. */
export function setWorldQuat(b: THREE.Object3D, q: THREE.Quaternion): void {
  wquat(b.parent!, _q).invert();
  b.quaternion.copy(_q).multiply(q);
  b.updateMatrixWorld(true);
}

/** Rotate `b` by the world-space rotation `r` (pre-multiplied) and refresh its subtree. */
export function rotWorld(b: THREE.Object3D, r: THREE.Quaternion): void {
  wquat(b, _q2);
  _q2.premultiply(r);
  setWorldQuat(b, _q2);
}

/** Set a bone's world position (via its parent) and refresh its subtree. */
export function setWorldPos(b: THREE.Object3D, p: THREE.Vector3): void {
  _p.copy(p);
  b.parent!.worldToLocal(_p);
  b.position.copy(_p);
  b.updateMatrixWorld(true);
}
