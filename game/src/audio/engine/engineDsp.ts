import type { EngineDspConfig } from './engineConfig';

/**
 * Single-cylinder four-stroke engine voice, sample by sample (runs inside the AudioWorklet, engine.worklet.ts; also
 * rendered offline by scripts/engine_offline.ts for level calibration). No imports at runtime: the worklet bundle is
 * this file alone.
 *
 * Firing-pulse synthesis: one exhaust pulse per firing (RPM / 120 Hz). Each pulse is a short pressure bump (half sine,
 * then a smaller rarefaction) with random timing / amplitude jitter, so it sounds mechanical rather than like an
 * oscillator. The pulses excite
 *  - a small bank of resonances (body thump, the pipe's tone, some bark) and
 *  - a comb filter for the exhaust pipe (round trip 2L / c, inverted reflection at the open end),
 * then a soft saturation (harmonics, never clips), a load-dependent low-pass (off throttle duller, on throttle opens
 * up) and a DC blocker. Quiet extra layers: intake honk at the half cycle, a valve-train tick each crank turn, and a
 * touch of broadband noise. Off throttle at high rpm, occasional soft deceleration pops (late "afterfire" pulses).
 * The rev limiter and gear shifts arrive as `cut` (ignition off: pulses skipped).
 */
class Bandpass {
  private b0 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  set(f: number, q: number, sr: number): void {
    const w = (2 * Math.PI * f) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    this.b0 = al / a0; this.b2 = -al / a0; this.a1 = (-2 * Math.cos(w)) / a0; this.a2 = (1 - al) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

const IDLE_RPM = 1500;

export class EngineDsp {
  // ---- inputs (set before each render call)
  rpm = IDLE_RPM;
  throttle = 0;
  cut = 0;
  bright = 1;
  gain = 1;

  private cfg!: EngineDspConfig;
  private res: Bandpass[] = [];
  private resG = new Float32Array(5);
  private intakeBp = new Bandpass();
  private pipe: Float32Array;
  private pipeW = 0;
  private pipeD = 1;
  private pipeLp = 0;

  private seed = 0x2545f491;
  private phase = 0;
  private jit = 1;
  private halfDone = false;
  private tick1 = false;
  // exhaust pulse (samples since start, width, amplitude)
  private pt = 1e9; private pw = 1; private pa = 0;
  // deceleration pop (negative = waiting)
  private popT = 1e9; private popW = 1; private popA = 0;
  // intake honk / mechanical tick envelopes
  private inT = 1e9; private inA = 0;
  private mT = 1e9; private mA = 0;
  // filters
  private lp1 = 0; private lp2 = 0; private nLp = 0;
  private dcX = 0; private dcY = 0;
  private rpmS = IDLE_RPM;
  private loadS = 0;

  private sr: number;

  constructor(sr: number, cfg: EngineDspConfig) {
    this.sr = sr;
    this.pipe = new Float32Array(Math.ceil(sr * 0.03));
    this.configure(cfg);
  }

  configure(cfg: EngineDspConfig): void {
    this.cfg = cfg;
    this.res = cfg.resF.map((f, i) => { const b = new Bandpass(); b.set(f, cfg.resQ[i], this.sr); return b; });
    this.intakeBp.set(520, 3, this.sr);
    this.pipeD = Math.max(1, Math.min(this.pipe.length - 1, Math.round(((2 * cfg.pipeLen) / 343) * this.sr)));
  }

  private rnd(): number {
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  render(o: Float32Array): void {
    const c = this.cfg, sr = this.sr, n = o.length;
    // per-block values
    this.rpmS += (this.rpm - this.rpmS) * 0.5;
    this.loadS += (this.throttle - this.loadS) * 0.35;
    const rpm = this.rpmS, load = this.loadS, bright = this.bright;
    const fire = rpm / 120;
    const hi = Math.min(1, Math.max(0, (rpm - IDLE_RPM) / 10000));
    const idle = 1 - Math.min(1, Math.max(0, (rpm - IDLE_RPM) / 2000));
    const pwMs = (c.pulseMsIdle + (c.pulseMsHigh - c.pulseMsIdle) * Math.sqrt(hi)) * (1 - 0.22 * load) / Math.max(0.5, bright);
    const pw = Math.max(4, (pwMs / 1000) * sr);
    const amp = (c.idleAmp + (1 - c.idleAmp) * load) * Math.pow(12.5 / Math.max(fire, 1), 0.25);
    const decel = load < 0.05 && rpm > 3800;
    const fc = Math.min(sr * 0.45, (c.lpLow + (c.lpHigh - c.lpLow) * (0.12 + 0.88 * load) * (0.65 + 0.35 * hi)) * bright);
    const lpa = 1 - Math.exp((-2 * Math.PI * fc) / sr);
    const nla = 1 - Math.exp((-2 * Math.PI * 2200) / sr);
    const opn = (0.45 + 0.85 * load) * bright;
    for (let k = 0; k < 5; k++) this.resG[k] = c.resG[k] * (k < 2 ? 1 : opn);
    const jitAmt = c.jitterHigh + (c.jitterIdle - c.jitterHigh) * idle;
    const inAmp = c.intake * (0.25 + 0.75 * load);
    const mAmp = c.mech * (0.35 + 0.9 * hi);
    const nAmp = c.noise * (0.4 + 0.8 * load);
    const cut = this.cut > 0.5;
    const r0 = this.res[0], r1 = this.res[1], r2 = this.res[2], r3 = this.res[3], r4 = this.res[4];
    const g0 = this.resG[0], g1 = this.resG[1], g2 = this.resG[2], g3 = this.resG[3], g4 = this.resG[4];
    const pipe = this.pipe, L = pipe.length, D = this.pipeD, fb = c.pipeFb, drive = c.drive, tnorm = 1 / Math.tanh(drive);
    const out = c.out * this.gain;
    const dcR = 1 - (2 * Math.PI * 25) / sr;

    for (let i = 0; i < n; i++) {
      // ---- events on the four-stroke cycle (phase 0 = firing, 0.5 = intake; one crank turn = half a cycle)
      this.phase += (fire * this.jit) / sr;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.halfDone = false; this.tick1 = false;
        this.jit = 1 + (this.rnd() * 2 - 1) * jitAmt;
        if (!cut) {
          let a = amp * (1 + (this.rnd() * 2 - 1) * c.ampJitter);
          if (this.rnd() < c.weakChance * idle) a *= 0.45;      // lumpy idle: now and then a weak firing
          this.pt = 0; this.pw = pw; this.pa = a;
        }
        if (decel && this.rnd() < c.popChance) {
          // afterfire: a late, sharp, softer pulse a third of a cycle later
          this.popT = -Math.round((0.33 / fire) * sr); this.popW = Math.max(3, sr * 0.0006); this.popA = 0.22 + 0.2 * this.rnd();
        }
        this.mT = 0; this.mA = mAmp;
      }
      if (!this.tick1 && this.phase >= 0.25) { this.tick1 = true; this.mT = 0; this.mA = mAmp * 0.7; }
      if (!this.halfDone && this.phase >= 0.5) { this.halfDone = true; this.inT = 0; this.inA = inAmp; }

      // ---- excitation: exhaust pulse (+ a little noise in it), pop
      let e = 0;
      const wn = this.rnd() * 2 - 1;
      if (this.pt < this.pw * 2.6) {
        const x = this.pt / this.pw;
        const s = x < 1 ? Math.sin(Math.PI * x) : -0.35 * Math.sin((Math.PI * (x - 1)) / 1.6);
        e = this.pa * (s + wn * c.rasp * (x < 1 ? 1 : 0.3) * (0.3 + load));
        this.pt++;
      }
      if (this.popT < this.popW * 2) {
        if (this.popT >= 0) {
          const x = this.popT / this.popW;
          e += this.popA * (x < 1 ? Math.sin(Math.PI * x) : -0.4 * Math.sin(Math.PI * (x - 1))) + this.popA * 0.4 * wn;
        }
        this.popT++;
      }

      // ---- resonances + pipe comb
      const r = g0 * r0.run(e) + g1 * r1.run(e) + g2 * r2.run(e) + g3 * r3.run(e) + g4 * r4.run(e) + e * 0.12;
      this.pipeLp += (pipe[(this.pipeW - D + L) % L] - this.pipeLp) * 0.4;
      const p = r - fb * this.pipeLp;
      pipe[this.pipeW] = p;
      this.pipeW = (this.pipeW + 1) % L;

      // ---- quiet layers: intake honk (half cycle), mechanical ticks (each crank turn), broadband noise
      let layers = 0;
      if (this.inT < sr * 0.03) { layers += this.intakeBp.run(wn * this.inA * Math.exp(-this.inT / (sr * 0.008))); this.inT++; }
      else this.intakeBp.run(0);
      if (this.mT < sr * 0.002) { layers += wn * this.mA * (1 - this.mT / (sr * 0.002)); this.mT++; }
      this.nLp += (wn - this.nLp) * nla;
      layers += this.nLp * nAmp;

      // ---- saturation, load low-pass (2 poles), DC blocker
      let y = Math.tanh((p * c.pre + layers) * drive) * tnorm;
      this.lp1 += (y - this.lp1) * lpa;
      this.lp2 += (this.lp1 - this.lp2) * lpa;
      y = this.lp2;
      const dc = y - this.dcX + dcR * this.dcY;
      this.dcX = y; this.dcY = dc;
      o[i] = dc * out;
    }
  }
}
