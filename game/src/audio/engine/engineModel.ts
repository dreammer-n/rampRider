import type { ENGINE } from './engineConfig';

type EngineCfg = typeof ENGINE;

export interface EngineInput {
  throttle: number;        // 0..1
  wheelOmega: number;      // rad/s rear wheel spin (wheelspin included)
  grounded: boolean;       // rear wheel on the ground
  locked: boolean;         // rear wheel locked by the brake (skid): the clutch is in
  crashed: boolean;
}

/**
 * Engine RPM from the bike (no allocation per update):
 *  - on the ground: rear wheel speed × the gear's overall ratio, smoothed (drivetrain inertia); wheelspin raises it;
 *  - 1st gear below `clutchRpm`: the clutch slips, so the engine sits between the slip rpm (idle → `launchRpm` with
 *    throttle) and the wheel rpm;
 *  - in the air the rear wheel spins freely: the engine free-revs (rises with throttle, falls without) and drops to the
 *    wheel speed again on landing;
 *  - automatic 6-speed: upshift between `upShiftLow` (light throttle) and `upShiftHigh` (full), downshift below
 *    `downShift`; an upshift cuts the ignition for `shiftCut` s (the short dip) and every shift counts in `shifts`
 *    (the click);
 *  - rev limiter: above `limitRpm` the ignition is cut in short bursts (the bounce).
 * Locked rear wheel (hard braking skid): the clutch is pulled, the engine falls toward idle and the gearbox holds its
 * gear until the wheel rolls again (no down-up gear hops on a short lock).
 * Crashed: throttle off, back to 1st, rpm settles to idle.
 */
export class EngineModel {
  rpm: number;
  gear = 1;
  load = 0;
  cut = 0;
  /** counts every gear change (the sound plays a click when it changes) */
  shifts = 0;
  limiter = false;
  private cutT = 0;
  private limT = 0;
  private airT = 0;
  private downT = 0;

  private E: EngineCfg;

  constructor(E: EngineCfg) { this.E = E; this.rpm = E.idleRpm; }

  reset(): void { this.rpm = this.E.idleRpm; this.gear = 1; this.load = 0; this.cut = 0; this.cutT = this.limT = this.airT = this.downT = 0; this.limiter = false; }

  update(dt: number, inp: EngineInput): void {
    const E = this.E;
    const thr = inp.crashed ? 0 : Math.min(1, Math.max(0, inp.throttle));
    this.load += (thr - this.load) * (1 - Math.exp(-dt / E.loadTau));
    this.cutT = Math.max(0, this.cutT - dt);
    this.downT = Math.max(0, this.downT - dt);
    const idle = E.idleRpm, top = E.gears.length;

    if (inp.crashed) {
      if (this.gear !== 1) { this.gear = 1; this.shifts++; }
      this.approach(idle, E.freeFall * 0.6, E.freeFall * 0.6, dt);
    } else if (!inp.grounded) {
      // free revving: throttle opens it up to (and into) the limiter
      this.airT += dt;
      const target = idle + thr * (E.limitRpm + 400 - idle);
      this.approach(target, E.freeRise, E.freeFall, dt);
    } else if (inp.locked) {
      this.approach(idle + thr * (E.launchRpm - idle) * 0.5, E.freeRise, E.freeFall, dt);
    } else {
      const landing = this.airT > 0.15;
      if (this.airT > 0) this.airT = landing ? -E.landTau * 3 : 0;   // a short window of fast drop after landing
      if (this.airT < 0) this.airT = Math.min(0, this.airT + dt);
      const wheelRpm = (Math.abs(inp.wheelOmega) * 60) / (2 * Math.PI);
      let wr = wheelRpm * E.gears[this.gear - 1];
      if (wr > E.limitRpm * 1.15 && this.gear < top) {
        // a wheel speed no drivetrain could reach in this gear (respawn / placed with speed): straight to the matching
        // gear, one shift, no run of clicks
        let g = this.gear;
        while (g < top && wheelRpm * E.gears[g - 1] > E.upShiftHigh) g++;
        this.gear = g; this.shifts++;
        wr = wheelRpm * E.gears[g - 1];
        this.rpm = Math.min(E.limitRpm, wr);
      }
      if (this.gear === 1 && wr < E.clutchRpm) {
        const slip = idle + thr * (E.launchRpm - idle);
        const k = wr / E.clutchRpm;                      // 0: clutch slipping fully … 1: engaged
        wr = Math.max(wr, slip + (wr - slip) * k * k);
      }
      wr = Math.max(idle, wr);
      const tau = this.airT < 0 ? E.landTau : E.rpmTau;
      this.rpm += (wr - this.rpm) * (1 - Math.exp(-dt / tau));
      // automatic gearbox (downshift on the wheel-driven target, so the smoothing after a skid or landing cannot
      // trigger one)
      const up = E.upShiftLow + (E.upShiftHigh - E.upShiftLow) * this.load;
      if (this.gear < top && this.cutT <= 0 && this.rpm > up && thr > 0.05) {
        this.gear++; this.shifts++;
        this.cutT = E.shiftCut;
      } else if (this.gear > 1 && this.downT <= 0 && wr * E.gears[this.gear - 2] / E.gears[this.gear - 1] < E.upShiftLow * 0.92 && wr < E.downShift) {
        this.gear--; this.shifts++;
        this.downT = 0.22;
      }
    }

    // rev limiter: short ignition-cut bursts, the rpm bounces under the limit
    if (this.rpm > E.limitRpm) this.limT = 0.07;
    this.limiter = this.limT > 0;
    if (this.limT > 0) {
      this.limT -= dt;
      if (this.limT > 0.03) this.rpm -= 5200 * dt;
    }
    this.cut = this.cutT > 0 || this.limT > 0.03 ? 1 : 0;
    this.rpm = Math.max(idle * 0.9, Math.min(E.limitRpm + 250, this.rpm));
  }

  private approach(target: number, rise: number, fall: number, dt: number): void {
    const d = target - this.rpm;
    this.rpm += d > 0 ? Math.min(d, rise * dt * (0.35 + 0.65 * Math.min(1, d / 3000))) : Math.max(d, -fall * dt);
  }
}
