import type { LevelElements } from '../track/elements';
import type { Track } from '../track/TrackBuilder';

/**
 * Tutorial hints (levels with `tutorial: true`, i.e. level 1): one short line shortly before the first of each element
 * (ramp, gap, obstacle kinds, boost pad, mega ramp). Shown once per run, never during the countdown. Key names follow
 * the active input (touch buttons or keyboard).
 */
interface Hint { frame: number; text: (touch: boolean) => string; }

/** Hint display time, minimum time before a queued hint replaces it, and how far (frames ≈ 0.45 m) past its spot a hint is dropped. */
const SHOW_MS = 3200, MIN_MS = 2400, STALE_FRAMES = 200;

const SECTION_TEXT: Record<string, string> = {
  slalom: 'CONES AHEAD · STEER AROUND THEM',
  chicane: 'CONCRETE BARRIERS · WEAVE THROUGH',
  wall: 'BARREL WALL · AIM FOR THE GAP',
  crates: 'CARGO CRATES · KEEP TO THE OPEN SIDE',
  hammer: 'HAMMER · RIDE THROUGH WHEN IT SWINGS AWAY',
  spinner: 'SPINNING BAR · TIME YOUR PASS',
  pusher: 'PUSHER WALL · STAY ON THE FAR SIDE',
  roller: 'SPIKED ROLLER · DODGE IT',
  blocked: 'LANE BLOCKED · TAKE THE OPEN SIDE',
  narrow: 'NARROW GAP · LINE UP EARLY',
  alternating: 'BARRIERS LEFT AND RIGHT · WEAVE',
  curveCones: 'CONES ON THE INSIDE · TAKE IT WIDE',
  jumpOver: 'USE THE RAMP · FLY OVER THE BARRELS',
  split: 'THE ROAD SPLITS · PICK A LANE',
  crusher: 'CRUSHER · GO WHEN THE LIGHTS ARE GREEN',
};

export class Tutorial {
  private hints: Hint[] = [];
  private next = 0;
  private el = document.getElementById('hint')!;
  private until = 0;
  private shownAt = 0;

  constructor(track: Track, el: LevelElements) {
    const segFirst = new Map<string, number>();
    for (let i = 0; i < track.frames.length; i++) {
      const name = track.segments[track.frames[i].seg]?.name;
      if (name && !segFirst.has(name)) segFirst.set(name, i);
    }
    const firstOf = (re: RegExp) => { for (const [n, f] of segFirst) if (re.test(n)) return f; return -1; };
    const add = (frame: number, text: (touch: boolean) => string) => { if (frame > 0) this.hints.push({ frame: Math.max(1, frame), text }); };

    add(firstOf(/^wave1$/) - 30, () => 'RINGS · FLY THROUGH THEM FOR POINTS');
    add(firstOf(/^(kicker|jump)\d+(_run)?$/), () => 'RAMP AHEAD · KEEP THE GAS ON');
    add(firstOf(/^gap\d+_run$/), () => 'GAP JUMP · LAND ON BOTH WHEELS FOR A PERFECT');
    const seen = new Set<string>();
    for (const s of el.sections) {
      const kind = s.kinds.split(/[+×]/)[0];
      if (seen.has(kind) || !SECTION_TEXT[kind]) continue;
      seen.add(kind);
      add(s.f0 - 90, () => SECTION_TEXT[kind]);
    }
    if (el.boosts.length) add(el.boosts[0].frame - 60, () => 'TURBO ROAD · HOLD ON');
    add(firstOf(/^mega\d+_climb$/), () => 'MEGA RAMP · RELEASE, THEN PRESS GAS TO FLIP');
    add(firstOf(/^mega\d+_drop$/), (t) => `HOLD ${t ? 'STUNT' : 'SPACE'} IN THE AIR TO STRIKE A POSE · LET GO BEFORE LANDING`);
    this.hints.sort((a, b) => a.frame - b.frame);
  }

  reset(): void { this.next = 0; this.el.hidden = true; this.until = 0; }

  /** Per render frame while the race is running. */
  update(frame: number, touch: boolean, running: boolean, nowMs: number /* race clock (ms) */): void {
    if (this.until && nowMs > this.until) { this.el.hidden = true; this.until = 0; }
    if (!running) return;
    // hints close together queue up: each stays at least MIN_MS before the next replaces it
    if (this.until && nowMs < this.shownAt + MIN_MS) return;
    while (this.next < this.hints.length && frame >= this.hints[this.next].frame) {
      const h = this.hints[this.next++];
      // skip hints the rider has already ridden well past (respawns, fast riders)
      if (frame - h.frame > STALE_FRAMES) continue;
      // what it is (hazard tape) / what to do (big text below); hint strings are static, never user text
      const [what, todo] = h.text(touch).split(' · ');
      this.el.innerHTML = `<span class="h1"><span>${what}</span></span>${todo ? `<span class="h2">${todo}</span>` : ''}`;
      this.el.hidden = false;
      this.shownAt = nowMs;
      this.until = nowMs + SHOW_MS;
      break;
    }
  }
}
