import * as THREE from 'three';
import type { BikeController } from '../bike/BikeController';
import { events } from '../core/events';
import type { PoseName } from '../rider/RiderRig';
import { EARN } from './economyConfig';

/**
 * Stunts, landing judge and combos (GAME_DESIGN "Stunts and scoring", M4).
 *
 * - Rotations: the bike's angular velocity is integrated about its own pitch / yaw / roll axes while airborne. A flip
 *   counts per full pitch rotation (with FLIP_TOL of slack: the bike also pitches with the jump's arc), a spin per full
 *   yaw rotation, a barrel roll per full roll rotation.
 * - Rider stunt poses (STUNTS, data-driven): hold STUNT in the air (+ a direction picks the trick). The pose blends in
 *   and out with the pose system; flip / spin input is off while posing. A pose still held at touchdown earns nothing.
 * - Airtime, wheelie distance, near misses and stunt rings score too.
 * - Landing judge (touchdowns after ≥ JUDGE_AIR s of air): angle between the bike's up axis and the surface normal,
 *   wheel contact order (both wheels within BOTH_WINDOW s) and the impact speed → PERFECT / GOOD. A wheel landing is
 *   never a CRASH (bike/righting.ts); landing on the rider is (CrashDirector).
 * - Combo: tricks in one airtime chain; total = Σ points × number of tricks (×1.5 on a PERFECT landing). A clean landing
 *   banks it into the stunt score (+1 coin per 100 points, +5 coins and a speed bonus for a PERFECT); a crash loses it.
 */
export interface StuntDef {
  id: string;
  name: string;                      // on-screen text
  pose: PoseName;
  input: 'none' | 'up' | 'down' | 'left' | 'right';   // direction held with STUNT (up = GAS / W, down = BRAKE / S)
  base: number;                      // points for a minimum hold
  perSec: number;                    // points per second held (full pose)
  minHold: number;                   // s at full pose for the trick to count
}

/** Rider stunt poses. More (heel clicker, cliffhanger, seat grab) are added here once their poses exist in the GLB. */
export const STUNTS: StuntDef[] = [
  { id: 'nohands', name: 'NO-HANDER', pose: 'ride_air_nohands', input: 'none', base: 150, perSec: 250, minHold: 0.3 },
  { id: 'superman', name: 'SUPERMAN', pose: 'ride_air_superman', input: 'up', base: 250, perSec: 400, minHold: 0.35 },
];

export const SCORE = {
  backflip: 500, frontflip: 600, spin: 300, barrel: 500, ring: 300,
  nearMiss: 150, closeCall: 250, closeCallBelow: 0.4,     // m clearance
  wheeliePerM: 10, wheelieMinSec: 1.0,
  airPerSec: 100, airFrom: 1.0,                            // points per s of air beyond airFrom
  perfectMult: 1.5, perfectBoost: 3,   // cash per point and per PERFECT: economyConfig.ts EARN
};
export const JUDGE = {
  air: 0.45,                  // s of air before a touchdown is judged
  perfectDeg: 12,             // bike up vs surface normal
  perfectImpact: 14,          // m/s into the surface
  bothWindow: 0.15,           // s between the two wheels' touchdowns
  flipTol: 75 * Math.PI / 180, // slack: the jump's arc pitches the bike ~55° nose-down on the mega, against a backflip
  spinTol: 50 * Math.PI / 180,
  poseRate: 9,                // 1/s pose blend (in and out)
  poseInputW: 0.5,            // pose weight below which flip / spin input works again (hands about back on the bars)
};

const TAU = Math.PI * 2;
const _w = new THREE.Vector3(), _a = new THREE.Vector3();

interface Trick { id: string; name: string; count: number; points: number; }
const NUM = ['', '', 'DOUBLE ', 'TRIPLE ', 'QUAD '];

export type Grade = 'perfect' | 'good' | 'crash';

export class Stunts {
  score = 0;              // banked stunt score this run
  coins = 0;              // coins earned from stunts this run
  bestCombo = 0;
  /** Active stunt pose (index into STUNTS) and its blend weight. */
  pose = -1;
  poseW = 0;
  lastGrade: Grade | null = null;
  /** Bumped whenever the live combo changes (the HUD rebuilds its text only then). */
  rev = 0;
  private tricks: Trick[] = [];
  private pitch = 0; private yaw = 0; private roll = 0;
  private held = 0;           // s at full pose
  private wasAir = false;
  private airT = 0;
  private judging = -1;       // s since touchdown while waiting for the second wheel (−1 = idle)
  private touchAngle = 0; private touchImpact = 0; private touchAir = 0;
  private firstWheels = 0;    // bitmask at touchdown
  private wheelieT = 0; private wheelieD = 0;
  private stuntWas = false;
  private textBuf: string[] = [];

  constructor(private bike: BikeController) {}

  /** Restart: everything back to zero. */
  reset(): void { this.score = this.coins = this.bestCombo = 0; this.clearAir(); this.lastGrade = null; }

  /** Respawn: the running combo and pose are dropped (the score stays). */
  respawn(): void { this.clearAir(); }

  private clearAir(): void {
    this.tricks.length = 0; this.rev++;
    this.pitch = this.yaw = this.roll = this.held = this.airT = 0;
    this.pose = -1; this.poseW = 0; this.judging = -1; this.wasAir = false;
    this.wheelieT = this.wheelieD = 0;
  }

  /** True while the rider is posing (until the hands are about back on the bars): the caller mutes air pitch / yaw input. */
  get posing(): boolean { return this.pose >= 0 || this.poseW > JUDGE.poseInputW; }

  /** Pose name and weight for the pose selector. */
  get poseName(): PoseName | null { return this.pose >= 0 ? STUNTS[this.pose].pose : this.lastPose; }
  private lastPose: PoseName | null = null;

  /** Combo text so far (e.g. "BACKFLIP + SUPERMAN ×2"), empty when there is none. */
  comboText(): string {
    const T = this.tricks;
    if (!T.length) return '';
    this.textBuf.length = 0;
    for (const t of T) this.textBuf.push(t.count > 1 && t.id !== 'spin' ? NUM[Math.min(4, t.count)] + t.name : t.name);
    const n = this.mult;
    return this.textBuf.join(' + ') + (n > 1 ? ` ×${n}` : '');
  }

  private get mult(): number { return Math.max(1, this.tricks.length); }
  private get sum(): number { let s = 0; for (const t of this.tricks) s += t.points; return s; }

  private find(id: string): Trick | undefined {
    for (const t of this.tricks) if (t.id === id) return t;
    return undefined;
  }

  private add(id: string, name: string, count: number, points: number): void {
    let t = this.find(id);
    if (!t) { t = { id, name, count, points }; this.tricks.push(t); this.rev++; }
    else if (t.count !== count || t.points !== points || t.name !== name) { t.count = count; t.points = points; t.name = name; this.rev++; }
  }

  /** Stunt ring flown through. */
  ring(): void {
    if (this.bike.mode === 'air') { const t = this.find('ring'); this.add('ring', 'RING', (t?.count ?? 0) + 1, ((t?.count ?? 0) + 1) * SCORE.ring); }
    else this.bankNow('RING', SCORE.ring);
  }

  /** Passed close to a heavy obstacle. */
  nearMiss(clearance: number): void {
    const close = clearance < SCORE.closeCallBelow;
    const name = close ? 'CLOSE CALL' : 'NEAR MISS', pts = close ? SCORE.closeCall : SCORE.nearMiss;
    if (this.bike.mode === 'air') this.add('near' + this.tricks.length, name, 1, pts);
    else this.bankNow(name, pts);
  }

  private bankNow(text: string, points: number): void {
    const coins = Math.floor(points / EARN.stuntPointsPerCoin);
    this.score += points; this.coins += coins;
    events.emit('combo', { text, points, coins, banked: true });
  }

  /**
   * Fixed step, after physics + crash rules. `stuntHeld` / `dir` from the input (dir: up/down/left/right/none),
   * `crashed` from the CrashDirector.
   */
  step(dt: number, stuntHeld: boolean, dir: StuntDef['input'], crashed: boolean): void {
    const b = this.bike;
    if (crashed) {
      if (this.tricks.length || this.judging >= 0 || this.pose >= 0) {
        const text = this.comboText();
        if (text || this.judging >= 0) events.emit('combo', { text: text ? text + ' · CRASH' : 'CRASH', points: 0, coins: 0, banked: false });
        if (this.judging >= 0) { this.lastGrade = 'crash'; events.emit('landing', { grade: 'crash', angle: this.touchAngle, impact: this.touchImpact, air: this.touchAir, tricks: this.tricks.length }); }
      }
      this.clearAir();
      return;
    }
    const air = b.mode === 'air';

    // ---- landing judge
    if (this.wasAir && !air) this.touchdown();
    if (this.judging >= 0) {
      this.judging += dt;
      const both = b.wheels[0].contact && b.wheels[1].contact;
      if (both || this.judging >= JUDGE.bothWindow) this.judge(both && this.judging <= JUDGE.bothWindow + 1e-6);
    }

    // ---- airborne: rotations, poses
    if (air) {
      // a new airtime; a bounce while the last landing is still being judged keeps its tricks (judge() resets them)
      if (!this.wasAir && this.judging < 0) { this.pitch = this.yaw = this.roll = 0; this.airT = 0; this.tricks.length = 0; this.rev++; }
      this.airT += dt;
      b.angularVelocity(_w);
      const q = b.currQuat;
      _a.set(-1, 0, 0).applyQuaternion(q); this.pitch += _w.dot(_a) * dt;   // world right = −X (bike +X = left): + = nose up
      _a.set(0, 1, 0).applyQuaternion(q); this.yaw += _w.dot(_a) * dt;
      _a.set(0, 0, 1).applyQuaternion(q); this.roll += _w.dot(_a) * dt;
      const flips = Math.floor((Math.abs(this.pitch) + JUDGE.flipTol) / TAU);
      if (flips > 0) {
        const back = this.pitch > 0;
        this.add('flip', back ? 'BACKFLIP' : 'FRONTFLIP', flips, flips * (back ? SCORE.backflip : SCORE.frontflip));
      }
      const spins = Math.floor((Math.abs(this.yaw) + JUDGE.spinTol) / TAU);
      if (spins > 0) this.add('spin', String(spins * 360), spins, spins * SCORE.spin);
      const rolls = Math.floor((Math.abs(this.roll) + JUDGE.flipTol) / TAU);
      if (rolls > 0) this.add('barrel', 'BARREL ROLL', rolls, rolls * SCORE.barrel);
      // stunt pose: picked when STUNT goes down in the air, held while it stays down
      if (stuntHeld && !this.stuntWas && this.airT > 0.15 && this.pose < 0) {
        let k = STUNTS.findIndex((s) => s.input === dir);
        if (k < 0) k = STUNTS.findIndex((s) => s.input === 'none');
        this.pose = k; this.held = 0; this.lastPose = STUNTS[k].pose;
      }
    }
    if (this.pose >= 0 && !air) { this.pose = -1; this.held = 0; }          // held into the ground: rides on, no points
    else if (this.pose >= 0 && !stuntHeld) this.releasePose();
    this.stuntWas = stuntHeld;
    const target = this.pose >= 0 ? 1 : 0;
    this.poseW += (target - this.poseW) * (1 - Math.exp(-JUDGE.poseRate * dt));
    if (this.poseW < 0.01 && this.pose < 0) { this.poseW = 0; }
    if (this.pose >= 0 && this.poseW > 0.8) this.held += dt;

    // ---- ground: wheelie
    if (!air) {
      if (b.wheelie) { this.wheelieT += dt; this.wheelieD += Math.max(0, b.speed) * dt; }
      else if (this.wheelieT > 0) {
        if (this.wheelieT >= SCORE.wheelieMinSec) this.bankNow(`WHEELIE ${Math.round(this.wheelieD)} M`, Math.round(this.wheelieD * SCORE.wheeliePerM));
        this.wheelieT = this.wheelieD = 0;
      }
    }
    this.wasAir = air;
  }

  private releasePose(): void {
    const d = STUNTS[this.pose];
    if (this.held >= d.minHold) {
      const t = this.find(d.id);
      const pts = Math.round(d.base + d.perSec * this.held) + (t?.points ?? 0);
      this.add(d.id, d.name, (t?.count ?? 0) + 1, pts);
    }
    this.pose = -1;
    this.held = 0;
  }

  private touchdown(): void {
    const b = this.bike;
    if (this.airT < JUDGE.air) { this.tricks.length = 0; this.rev++; return; }
    this.judging = 0;
    this.touchAngle = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(b.lastLandingUpDot, -1, 1)));
    this.touchImpact = b.lastLandingImpact;
    this.touchAir = this.airT;
    this.firstWheels = (b.wheels[0].contact ? 1 : 0) | (b.wheels[1].contact ? 2 : 0);
  }

  private judge(bothInTime: boolean): void {
    this.judging = -1;
    const perfect = bothInTime && this.touchAngle <= JUDGE.perfectDeg && this.touchImpact <= JUDGE.perfectImpact;
    const grade: Grade = perfect ? 'perfect' : 'good';
    this.lastGrade = grade;
    events.emit('landing', { grade, angle: this.touchAngle, impact: this.touchImpact, air: this.touchAir, tricks: this.tricks.length });
    // airtime bonus (points only, no multiplier step)
    const airPts = Math.max(0, Math.round((this.touchAir - SCORE.airFrom) * SCORE.airPerSec));
    const sum = this.sum, n = this.tricks.length;
    let total = sum * this.mult + airPts;
    if (perfect) total = Math.round(total * SCORE.perfectMult);
    let coins = Math.floor(total / EARN.stuntPointsPerCoin);
    if (perfect) { coins += EARN.perfect; this.bike.boost(SCORE.perfectBoost, 44); }
    let text = this.comboText();
    if (!text && airPts > 0) text = `BIG AIR ${this.touchAir.toFixed(1)}S`;
    text = text ? `${text} · ${perfect ? 'PERFECT' : 'GOOD'}` : perfect ? 'PERFECT' : 'GOOD';
    this.score += total; this.coins += coins;
    if (n > 0) this.bestCombo = Math.max(this.bestCombo, total);
    events.emit('combo', { text, points: total, coins, banked: true });
    this.tricks.length = 0; this.rev++;
    this.pitch = this.yaw = this.roll = this.airT = 0; // a bounce after the judge starts from zero
    void this.firstWheels;
  }

  /** Scales the rider's landing absorption by how the bike came down (flat & square: softer; off-angle: harder). */
  static absorbFactor(upDot: number): number {
    const deg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(upDot, -1, 1)));
    return deg <= JUDGE.perfectDeg ? 0.85 : 1 + 0.6 * Math.min(1, (deg - JUDGE.perfectDeg) / 38);
  }

  /** Weight of the stunt pose for the pose selector (0 when none). */
  get poseWeight(): number { return this.poseW; }
}
