// Offline engine render (no browser): the same DSP and RPM model as the game, driven by a scripted ride with simple
// bike dynamics (bikeConfig numbers): idle → full throttle through the gears → jump (free revs) → landing → off throttle
// (decel pops) → brake to a stop. Writes a WAV and prints level / brightness / firing-rate checks per segment.
// usage: node scripts/engine_offline.ts [out.wav]
import { writeFileSync } from 'node:fs';
import { ENGINE } from '../src/audio/engine/engineConfig.ts';
import { EngineDsp } from '../src/audio/engine/engineDsp.ts';
import { EngineModel } from '../src/audio/engine/engineModel.ts';

const SR = 48000, BLOCK = 128, OUT = process.argv[2] ?? 'engine_offline.wav';
if (process.argv[3]) Object.assign(ENGINE.dsp, JSON.parse(process.argv[3]));
const dsp = new EngineDsp(SR, ENGINE.dsp);
const model = new EngineModel(ENGINE);
type Seg = { name: string; t0: number; t1: number; thr: (t: number) => number; air?: boolean; brake?: boolean };
const SEGS: Seg[] = [
  { name: 'idle', t0: 0, t1: 3, thr: () => 0 },
  { name: 'full throttle (gears)', t0: 3, t1: 13, thr: () => 1 },
  { name: 'air: free revs', t0: 13, t1: 15.5, thr: (t) => ((t - 13) % 0.9 < 0.5 ? 1 : 0), air: true },
  { name: 'landing, throttle', t0: 15.5, t1: 17.5, thr: () => 1 },
  { name: 'off throttle (decel)', t0: 17.5, t1: 20.5, thr: () => 0 },
  { name: 'brake to stop + idle', t0: 20.5, t1: 24, thr: () => 0, brake: true },
];
const T = SEGS[SEGS.length - 1].t1, N = Math.round(T * SR);
const out = new Float32Array(N), block = new Float32Array(BLOCK);
const rpmTrace: number[] = [], gearTrace: number[] = [];
let v = 0, shifts = 0;
const dt = BLOCK / SR;
for (let i = 0; i < N; i += BLOCK) {
  const t = i / SR, seg = SEGS.find((s) => t >= s.t0 && t < s.t1) ?? SEGS[SEGS.length - 1];
  const thr = seg.thr(t);
  // longitudinal dynamics (ground): engine force, drag, rolling resistance, engine braking, brakes
  if (!seg.air) {
    let a = 10 * thr * Math.max(0, 1 - v / 36) - 0.0035 * v * v - 0.15 - (thr === 0 ? 0.6 : 0);
    if (seg.brake) a -= 12;
    v = Math.max(0, v + a * dt);
  }
  const spin = !seg.air && thr > 0 && v < 4 ? 6 : 0;          // a little wheelspin at the launch
  model.update(dt, { throttle: thr, wheelOmega: (v + spin) / 0.339, grounded: !seg.air, locked: false, crashed: false });
  if (model.shifts !== shifts) { shifts = model.shifts; }
  dsp.rpm = model.rpm; dsp.throttle = model.load; dsp.cut = model.cut; dsp.bright = ENGINE.brightness; dsp.gain = ENGINE.volume;
  dsp.render(block);
  out.set(block.subarray(0, Math.min(BLOCK, N - i)), i);
  if ((i / BLOCK) % 40 === 0) { rpmTrace.push(Math.round(model.rpm)); gearTrace.push(model.gear); }
}

// ---- analysis
const db = (x: number) => (20 * Math.log10(Math.max(1e-9, x))).toFixed(1);
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k], br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi; re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
function centroid(a: Float32Array): number {
  const n = 8192; let num = 0, den = 0;
  for (let s = 0; s + n <= a.length; s += n / 2) {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = a[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    fft(re, im);
    for (let k = 1; k < n / 2; k++) { const m = Math.hypot(re[k], im[k]); num += m * (k * SR) / n; den += m; }
  }
  return den ? num / den : 0;
}
/** dominant periodicity (Hz) between 8 and 140 Hz by autocorrelation of the envelope */
function period(a: Float32Array): number {
  const env = new Float32Array(Math.floor(a.length / 48));
  for (let i = 0; i < env.length; i++) { let m = 0; for (let k = 0; k < 48; k++) m = Math.max(m, Math.abs(a[i * 48 + k])); env[i] = m; }
  const fs = SR / 48; let best = 0, bestLag = 0;
  const mean = env.reduce((s, x) => s + x, 0) / env.length;
  for (let lag = Math.floor(fs / 140); lag < fs / 8; lag++) {
    let s = 0; for (let i = 0; i + lag < env.length; i++) s += (env[i] - mean) * (env[i + lag] - mean);
    if (s > best) { best = s; bestLag = lag; }
  }
  return bestLag ? fs / bestLag : 0;
}
let peakAll = 0;
for (const x of out) peakAll = Math.max(peakAll, Math.abs(x));
console.log(`peak ${db(peakAll)} dBFS (${peakAll.toFixed(3)})  shifts ${shifts}`);
for (const s of SEGS) {
  const a = out.subarray(Math.round(s.t0 * SR), Math.round(s.t1 * SR));
  let ss = 0, pk = 0; for (const x of a) { ss += x * x; pk = Math.max(pk, Math.abs(x)); }
  const rms = Math.sqrt(ss / a.length);
  const mid = Math.round(((s.t0 + s.t1) / 2) / (40 * BLOCK / SR));
  console.log(`${s.name.padEnd(24)} rms ${db(rms)} dBFS  peak ${db(pk)}  centroid ${centroid(a).toFixed(0)} Hz  pulse ${period(a.subarray(0, Math.min(a.length, SR))).toFixed(1)} Hz  rpm@mid ${rpmTrace[mid]} g${gearTrace[mid]}`);
}
console.log('rpm trace (every ~107 ms):', rpmTrace.join(' '));
console.log('gear trace:', gearTrace.join(''));

// ---- WAV (16-bit mono)
const buf = Buffer.alloc(44 + N * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28);
buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 2, 40);
for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i])) * 32767), 44 + i * 2);
writeFileSync(OUT, buf);
console.log('wrote', OUT);
