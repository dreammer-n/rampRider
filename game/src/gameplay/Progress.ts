import * as THREE from 'three';
import type { BikeController } from '../bike/BikeController';
import { events } from '../core/events';
import type { Track } from '../track/TrackBuilder';

/**
 * Tracks where the bike is on the track, the last checkpoint reached on the ground, and decides when to respawn
 * (R key, falling below the track; crashes are run by CrashDirector, which calls respawn('crash')).
 */
const FALL_BELOW = 25;     // metres under the nearest track point
const SPAWN_IN = 14;       // frames (0.5 m each) past the checkpoint line

export class Progress {
  frame = 0;
  checkpoint = 0;          // index into track.checkpoints

  constructor(private track: Track, private bike: BikeController) {}

  /** Level change: new track, back to the start. */
  setTrack(track: Track): void { this.track = track; this.frame = 0; this.checkpoint = 0; }

  respawn(reason: 'manual' | 'fell' | 'crash', cpIndex = this.checkpoint): void {
    const cp = this.track.checkpoints[cpIndex];
    const at = Math.min(this.track.frames.length - 1, cp.frame + SPAWN_IN);
    const f = this.track.frames[at];
    this.bike.teleport(f.pos, f.fwd, f.up, cp.speed);   // the mega deck respawns rolling: from a standstill the jump falls short
    this.frame = at;
    events.emit('respawn', { reason });
  }

  /** M8 revive / shield: back to a recorded safe state (position, heading, speed) near the crash. */
  reviveAt(pos: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3, speed: number): void {
    this.bike.teleport(pos, fwd, up, speed);
    this.frame = this.track.nearest(pos, this.frame);
    events.emit('respawn', { reason: 'revive' });
  }

  update(wantRespawn: boolean, posOverride?: THREE.Vector3): void {
    const bike = this.bike;
    const pos = posOverride ?? bike.currPos;
    this.frame = this.track.nearest(pos, this.frame);
    const f = this.track.frames[this.frame];

    if (bike.mode === 'ground') {
      const cps = this.track.checkpoints;
      for (let i = this.checkpoint + 1; i < cps.length; i++) {
        if (this.frame >= cps[i].frame && this.frame < cps[i].frame + 40) {
          this.checkpoint = i;
          events.emit('checkpoint', { index: i });
        }
      }
    }

    if (wantRespawn) return this.respawn('manual');
    if (pos.y < f.pos.y - (this.track.segments[f.seg]?.fallBelow ?? FALL_BELOW)) return this.respawn('fell');
  }

  /** Distance travelled along the track (m). */
  get distance(): number { return this.track.frames[this.frame].s; }

  /** Signed lateral offset from the centreline (+ = right). */
  lateral(out = new THREE.Vector3()): number {
    const f = this.track.frames[this.frame];
    return out.subVectors(this.bike.currPos, f.pos).dot(f.right);
  }
}
