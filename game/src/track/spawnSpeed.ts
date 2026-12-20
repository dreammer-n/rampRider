import * as THREE from 'three';
import { sampleSegments, type Frame, type Segment } from './path';
import { rideFrames } from './rideModel';

/**
 * Rolling respawns (2026-12-20): a jump is fitted to the speed of a rider who comes flying down the road, so from a
 * standstill at the checkpoint before it the bike fell short every time (a respawn loop, or turning back for a longer
 * run-up). Every checkpoint with a jump ahead gets the lowest starting speed that reaches each lip before the next
 * checkpoint at ≥ LIP_FRAC of its planned speed (landings are fitted from 85 %, a mega's from 92 %).
 */
const LIP_FRAC = 0.96;
/** Metres past the checkpoint line where a respawn puts the bike (Progress: 14 frames of 0.5 m). */
const SPAWN_M = 7;
const V_MAX = 44, V_STEP = 2;

export function setSpawnSpeeds(segs: Segment[], jumps: { name: string; vLip: number }[]): void {
  const planned = new Map(jumps.map((j) => [`${j.name}_lip`, j.vLip]));
  const origin = new THREE.Vector3();
  for (let ci = 1; ci < segs.length; ci++) {
    if (!segs[ci].checkpoint) continue;
    let end = ci;                       // last lip before the next checkpoint
    for (let k = ci + 1; k < segs.length && !segs[k].checkpoint; k++) if (planned.has(segs[k].name)) end = k;
    if (end === ci) continue;
    const list = segs.slice(ci, end + 1), frames: Frame[] = [], gap: boolean[] = [], boost: boolean[] = [];
    const lips: { at: number; v: number }[] = [];
    sampleSegments(list, origin, 0).forEach((fs, k) => {
      const b = list[k].boost;
      let fired = b === undefined;
      fs.forEach((f, i) => {
        if (frames.length && i === 0) return;
        if (frames.length === 0 && f.s < SPAWN_M) return;
        const hit = !fired && f.u >= b!;
        if (hit) fired = true;
        frames.push(f); gap.push(list[k].section === 'none'); boost.push(hit);
      });
      const v = planned.get(list[k].name);
      if (v !== undefined) lips.push({ at: frames.length - 1, v });
    });
    const reaches = (v0: number): boolean => {
      let v = v0, from = 0;
      for (const l of lips) {
        const a = from;
        v = rideFrames(frames.slice(a, l.at + 1), v, (i) => gap[a + i], (i) => boost[a + i]).v;
        if (v < l.v * LIP_FRAC) return false;
        from = l.at;
      }
      return true;
    };
    let v0 = 0;
    while (v0 < V_MAX && !reaches(v0)) v0 += V_STEP;
    if (v0 > 0) segs[ci].spawnSpeed = Math.max(segs[ci].spawnSpeed ?? 0, v0);
  }
}
