import * as THREE from 'three';
import type { BikeController } from '../bike/BikeController';
import { splitVoid, type Track } from './TrackBuilder';

/**
 * The road helps a little (2026-12-25), on the ground only and only ever toward the road:
 *  - edges: a bike that drifts onto the coloured blocks is eased back in. Riding out at an angle still ends in a fall.
 *  - split road: a rider who heads straight for the open middle is eased into the lane they are heading for (not just
 *    the nearer one: that would fight a rider who is crossing over), starting a little before the lanes part.
 */
const EDGE = { rate: 4.5, max: 3.6, lane: 6.5 };                         // 1/s per metre outside the riding width; m/s, more on the narrow lanes of a split road
const FORK = { ahead: [0, 14, 28, 42, 56, 70], clear: 1.5, rate: 7, max: 8, heading: 0.35 };  // frames (0.5 m) looked ahead; m beside the hole; 1/s; m/s; s
const _d = new THREE.Vector3();

export function roadGuide(track: Track, frame: number, bike: BikeController, dt: number): void {
  if (bike.mode !== 'ground' || bike.speed < 3) return;
  const F = track.frames, f = F[frame];
  if (f.loop) return;
  const x = _d.subVectors(bike.currPos, f.pos).dot(f.right), out = Math.abs(x) - f.width / 2 + 0.2;
  let v = out > 0 ? -Math.sign(x) * Math.min(track.segments[f.seg]?.split ? EDGE.lane : EDGE.max, out * EDGE.rate) : 0, half = 0;
  for (const a of FORK.ahead) { const g = F[Math.min(F.length - 1, frame + a)], s = track.segments[g.seg]; if (s?.split) half = Math.max(half, splitVoid(s, g.u) / 2); }
  if (half > 0.05) {
    // once the road has parted there is no crossing over any more
    const open = !!track.segments[f.seg]?.split && splitVoid(track.segments[f.seg], f.u) > 1;
    const side = x + (open ? 0 : bike.velocity.dot(f.right) * FORK.heading) < 0 ? -1 : 1, miss = half + FORK.clear - side * x;
    if (miss > 0) v = side * Math.min(FORK.max, miss * FORK.rate);
  }
  if (v === 0) return;
  const k = v * dt, p = bike.body.translation();
  bike.body.setTranslation({ x: p.x + f.right.x * k, y: p.y + f.right.y * k, z: p.z + f.right.z * k }, true);
}
