import { events } from '../core/events';
import type { LevelConfig } from '../track/generator';
import type { Track } from '../track/TrackBuilder';
import type { Gates } from '../track/gates';

/**
 * Race flow for one level (GAME_DESIGN "Core loop"): a short 3-2-1-GO countdown at the start gate (1.5 s, bike held; the
 * very first ride of a new player has none: it starts when they press gas, `waitForGas`), timer in game
 * time (keeps running through crashes and respawns), checkpoint splits, finish line, medal by time.
 */
export type RaceState = 'countdown' | 'running' | 'finished';
export type Medal = 'gold' | 'silver' | 'bronze' | null;

export const COUNTDOWN = 1.5;
const LAMP = COUNTDOWN / 3;     // three red lamps, then green

export class Race {
  state: RaceState = 'countdown';
  time = 0;
  countdown = COUNTDOWN;
  finishedFor = 0;              // seconds since the finish
  readonly splits: number[] = [];
  private lastLamp = -1;
  /** first ride of a new player: no countdown, the clock starts on the first press of gas (see gas()) */
  waitForGas = false;

  constructor(readonly level: LevelConfig, private track: Track, private gates: Gates | null) { this.reset(); }

  /** Restart: countdown again, timer and splits cleared, checkpoint lights off. */
  reset(): void {
    // the test track is a free-ride sandbox for the test scripts: no countdown, no finish
    this.state = this.level.test ? 'running' : 'countdown';
    this.time = 0;
    this.countdown = this.level.test ? 0 : COUNTDOWN;
    this.finishedFor = 0;
    this.splits.length = 0;
    this.lastLamp = -1;
    this.waitForGas = false;
    for (let i = 1; i < this.track.checkpoints.length; i++) this.gates?.setPassed(i, false);
  }

  /** Controls are ignored while counting down. */
  get holding(): boolean { return this.state === 'countdown'; }

  /** Gas pressed: starts a waitForGas ride (GO at once). */
  gas(): void {
    if (this.state !== 'countdown' || !this.waitForGas) return;
    this.waitForGas = false;
    this.countdown = 0;
  }

  /** Fixed step (game time). `frame` = the bike's track frame, `crashed` = rider off the bike. */
  step(dt: number, frame: number, crashed: boolean): void {
    if (this.state === 'countdown') {
      if (this.waitForGas) return;
      this.countdown -= dt;
      const lamp = this.countdown > 0 ? Math.min(3, 4 - Math.ceil(this.countdown / LAMP)) : 4;
      if (lamp !== this.lastLamp) {
        this.lastLamp = lamp;
        this.gates?.setLamps(lamp);
        if (lamp < 4) events.emit('countdown', { n: 4 - lamp });
      }
      if (this.countdown <= 0) { this.state = 'running'; events.emit('go', {}); }
      return;
    }
    if (this.state === 'running') {
      this.time += dt;
      if (this.lastLamp === 4 && this.time > 1.2) { this.gates?.setLamps(0); this.lastLamp = 0; }
      const fin = this.track.finishFrame;
      if (fin >= 0 && frame >= fin && frame < fin + 60 && !crashed) {
        this.state = 'finished';
        events.emit('finish', { time: this.time, medal: this.medal(this.time) });
      }
      return;
    }
    this.finishedFor += dt;
  }

  /** A checkpoint was reached (index into track.checkpoints). */
  checkpoint(i: number): void {
    if (this.state !== 'running' || i <= 0) return;
    this.gates?.setPassed(i, true);
    while (this.splits.length < i - 1) this.splits.push(0);   // one that was missed: no split
    this.splits[i - 1] = this.time;
  }

  medal(t: number): Medal {
    const m = this.level.medals;
    if (!(m.bronze > 0)) return null;
    return t <= m.gold ? 'gold' : t <= m.silver ? 'silver' : t <= m.bronze ? 'bronze' : null;
  }
}

/** m:ss.cc */
export function formatTime(t: number): string {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
