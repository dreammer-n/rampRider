import * as THREE from 'three';
import { POWERUP, type PowerupId } from '../gameplay/economyConfig';
import type { SaveData } from '../gameplay/save';

/**
 * One run's power-ups (M8 phase 3) and the "last safe state" used by revive and shield.
 * - Chosen on the pre-run strip, taken from stock when the run starts (flow.ride), active until the run ends (finish,
 *   exit to the menu); a RESTART from the pause menu keeps what is still unused.
 * - COIN MAGNET, DOUBLE CASH: no effect on times. REVIVE TOKEN, SHIELD, NITRO START change times: once one of them (or
 *   a rewarded revive) is used the run is a BOOSTED RUN: it counts for finishing and cash, not for medals, best times
 *   or the leaderboard.
 * - Safe state: sampled every SAFE_EVERY s while riding upright on the ground; a revive / shield puts the bike back at
 *   the newest sample that is at least SAFE_AGE s old (the moment just before the crash).
 */
const SAFE_EVERY = 0.2, SAFE_AGE = 0.5, SLOTS = 8;
export interface SafeState { pos: THREE.Vector3; fwd: THREE.Vector3; up: THREE.Vector3; speed: number; t: number; }

export class RunMods {
  /** picked on the strip for the next run */
  readonly selected = new Set<PowerupId>();
  /** active this run */
  magnet = false;
  double = false;
  reviveToken = false;
  shield = false;
  nitro = false;
  /** a time-affecting power-up or a revive was used this run */
  boosted = false;
  /** a revive (token or rewarded) was used this run (one per run) */
  revived = false;
  private safe: SafeState[] = Array.from({ length: SLOTS }, () => ({ pos: new THREE.Vector3(), fwd: new THREE.Vector3(), up: new THREE.Vector3(), speed: 0, t: -1 }));
  private head = -1;
  private clock = 0;
  private lastSample = -9;

  constructor(private save: () => SaveData) {}

  get anyActive(): boolean { return this.magnet || this.double || this.reviveToken || this.shield || this.nitro; }

  /** Pre-run strip: toggle a power-up the player has in stock. */
  toggle(id: PowerupId): boolean {
    if (this.selected.has(id)) { this.selected.delete(id); return false; }
    if ((this.save().powerups[id] ?? 0) <= 0) return false;
    this.selected.add(id);
    return true;
  }

  /** A new run starts (RIDE / NEXT / RETRY / level select): selected power-ups are taken from stock. */
  startRun(): PowerupId[] {
    this.endRun();
    const s = this.save(), used: PowerupId[] = [];
    for (const id of this.selected) {
      if ((s.powerups[id] ?? 0) <= 0) continue;
      s.powerups[id]--;
      used.push(id);
      if (id === 'magnet') this.magnet = true;
      else if (id === 'double') this.double = true;
      else if (id === 'revive') this.reviveToken = true;
      else if (id === 'shield') this.shield = true;
      else if (id === 'nitro') this.nitro = true;
    }
    this.selected.clear();
    return used;
  }

  /** Pause RESTART: the same run again – effects not used yet stay, nothing is taken from stock. */
  restartAttempt(): void { this.boosted = this.revived = false; this.resetSafe(); }

  /** The run ended (finish, exit to the menu, another level). */
  endRun(): void {
    this.magnet = this.double = this.reviveToken = this.shield = this.nitro = false;
    this.boosted = this.revived = false;
    this.resetSafe();
  }

  /** A time-affecting effect was used. */
  markBoosted(id: PowerupId | 'revive_ad'): void { if (id === 'revive_ad' || POWERUP[id].boosted) this.boosted = true; }

  resetSafe(): void { this.head = -1; for (const s of this.safe) s.t = -1; this.lastSample = -9; }

  /** Fixed step while riding. */
  sample(dt: number, ok: boolean, pos: THREE.Vector3, quat: THREE.Quaternion, speed: number): void {
    this.clock += dt;
    if (!ok || this.clock - this.lastSample < SAFE_EVERY) return;
    this.lastSample = this.clock;
    this.head = (this.head + 1) % SLOTS;
    const s = this.safe[this.head];
    s.pos.copy(pos); s.fwd.set(0, 0, 1).applyQuaternion(quat); s.up.set(0, 1, 0).applyQuaternion(quat); s.speed = speed; s.t = this.clock;
  }

  /** The newest safe state at least SAFE_AGE s old, or null. */
  lastSafe(): SafeState | null {
    if (this.head < 0) return null;
    let best: SafeState | null = null;
    for (const s of this.safe) if (s.t >= 0 && this.clock - s.t >= SAFE_AGE && (!best || s.t > best.t)) best = s;
    return best ?? this.safe[this.head];
  }
}
