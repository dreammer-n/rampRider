import { planLine, type Plan } from '../obstacles/cleanLine';
import type { ObstacleSpec } from '../obstacles/kinds';
import type { LevelElements } from '../track/elements';
import type { Track } from '../track/TrackBuilder';

/**
 * Test driver add-on (debug / validator only): rides the clean line through obstacle sections like a player who
 * reads the obstacles. From 80 m before a section (sections right after one another count as one) it plans (cleanLine.planLine) from the bike's real position, level
 * clock and speed, and re-plans every 0.25 s; the autopilot steers to the planned lane and holds the planned speed.
 */
export class ObstaclePilot {
  private plan: Plan | null = null;
  private planFor = -1;
  private sinceReplan = 9;
  private sections: { f0: number; f1: number; obs: ObstacleSpec[] }[];
  speed = 99;

  constructor(private track: Track, el: LevelElements) {
    const all = el.sections.map((s) => ({ f0: s.f0, f1: s.f1, obs: el.obstacles.filter((o) => o.frame >= s.f0 && o.frame <= s.f1 && o.kind !== 'cone' && o.kind !== 'barrel' && o.kind !== 'crate') })).filter((s) => s.obs.length).sort((a, b) => a.f0 - b.f0);
    this.sections = [];
    for (const s of all) {
      const p = this.sections[this.sections.length - 1];
      if (p && s.f0 - p.f1 < 80) { p.f1 = Math.max(p.f1, s.f1); p.obs.push(...s.obs); } else this.sections.push(s);
    }
  }

  /** Per step: returns the lateral target function for the autopilot; sets `speed`. */
  update(frame: number, clock: number, speed: number, lateral: number, dt: number): ((j: number) => number) | undefined {
    const sec = this.sections.find((s) => frame >= s.f0 - 160 && frame <= s.f1);
    this.speed = 99;
    if (!sec || !sec.obs.length) { this.plan = null; this.planFor = -1; return undefined; }
    this.sinceReplan += dt;
    if (this.planFor !== sec.f0 || this.sinceReplan > 0.25 || !this.plan) {
      // keep the speed already chosen (a little faster if that works too): planning from the current speed every time
      // slowed the rider down again and again
      const v0 = this.plan && this.planFor === sec.f0 ? Math.min(this.plan.v * 1.15, speed + 4) : speed;
      this.plan = planLine(this.track.frames, frame, Math.min(sec.f1, frame + 360), sec.obs, clock, Math.max(8, v0), lateral) ?? this.plan;
      this.planFor = sec.f0;
      this.sinceReplan = 0;
    }
    const p = this.plan;
    if (!p) return undefined;
    this.speed = p.v;
    return (j: number) => p.lanes[Math.max(0, Math.min(p.lanes.length - 1, j - p.j0))];
  }
}

