import workletUrl from './engine.worklet.ts?worker&url';
import { AudioSystem } from '../AudioSystem';
import type { Samples } from '../samples';
import { shiftClick } from '../cues';
import { ENGINE } from './engineConfig';
import { EngineModel, type EngineInput } from './engineModel';

/**
 * The bike's engine on the sfx bus: RPM model (main thread) → firing-pulse synth (AudioWorklet) → gentle compressor →
 * level → mono panner on the bike (inverse distance: a little louder in the close camera, quieter in the far one).
 * Gear shifts click. If the provided loops E1–E3 exist they are crossfaded by RPM on top of the synth (the synth stays,
 * at a lower level) instead of replacing it.
 */
const LOOP_REF = [1500, 6000, 10500];   // rpm each provided loop was recorded at (E1, E2, E3)

export class EngineSound {
  readonly model = new EngineModel(ENGINE);
  node: AudioWorkletNode | null = null;
  failed = false;
  private out: GainNode;
  private comp: DynamicsCompressorNode;
  readonly pan: PannerNode;
  private shifts = 0;
  private loops: { src: AudioBufferSourceNode; g: GainNode; base: number }[] = [];
  private synthLevel = 1;

  constructor(private sys: AudioSystem, private samples: Samples) {
    const ctx = sys.ctx!;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -20; this.comp.knee.value = 8; this.comp.ratio.value = 2.5; this.comp.attack.value = 0.004; this.comp.release.value = 0.15;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = sys.panner(5, 0.7);
    const trim = ctx.createGain(); trim.gain.value = 0.51; // cancels the compressor's automatic +5.8 dB makeup gain
    this.comp.connect(trim).connect(this.out).connect(this.pan).connect(sys.sfx);
    void this.init(ctx);
    if (['E1', 'E2', 'E3'].every((c) => samples.has(c))) void this.initLoops();
  }

  private async init(ctx: AudioContext): Promise<void> {
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      this.node = new AudioWorkletNode(ctx, 'rr-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
      this.node.connect(this.comp);
      this.sendConfig();
    } catch (e) {
      this.failed = true;
      console.warn('[audio] engine worklet unavailable', e);
    }
  }

  private async initLoops(): Promise<void> {
    const ctx = this.sys.ctx!;
    const clips = await Promise.all(['E1', 'E2', 'E3'].map((c) => this.samples.load(c)));
    if (clips.some((c) => !c.length)) return;
    for (const [c] of clips) {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = c.buf; src.loop = true; g.gain.value = 0;
      src.connect(g).connect(this.comp);
      src.start();
      this.loops.push({ src, g, base: c.gain });
    }
    this.synthLevel = 0.55;
  }

  /** Push ENGINE.dsp to the worklet (dev panel edits). */
  sendConfig(): void { this.node?.port.postMessage(JSON.parse(JSON.stringify(ENGINE.dsp))); }

  /**
   * Per frame. `level` 0..1: 1 riding, lower in menus, 0 off (the rider standing, pause). Position = the bike.
   */
  update(dt: number, inp: EngineInput, level: number, x: number, y: number, z: number): void {
    const m = this.model;
    m.update(dt, inp);
    const t = this.sys.now, n = this.node;
    if (n) {
      const P = n.parameters;
      P.get('rpm')!.setTargetAtTime(m.rpm, t, 0.012);
      P.get('throttle')!.setTargetAtTime(m.load, t, 0.02);
      P.get('cut')!.setValueAtTime(m.cut, t);
      P.get('bright')!.setTargetAtTime(ENGINE.brightness, t, 0.05);
      P.get('gain')!.setTargetAtTime(this.synthLevel, t, 0.05);
    }
    this.out.gain.setTargetAtTime(ENGINE.volume * level, t, level > 0 ? 0.08 : 0.15);
    AudioSystem.place(this.pan, x, y, z, t);
    if (m.shifts !== this.shifts) {
      this.shifts = m.shifts;
      if (level > 0.3) shiftClick(this.sys, this.pan);
    }
    if (this.loops.length) {
      // crossfade E1–E3 by rpm (log scale), each pitched to the current rpm
      const lr = Math.log(m.rpm);
      for (let i = 0; i < 3; i++) {
        const L = this.loops[i], ref = LOOP_REF[i];
        const w = Math.max(0, 1 - Math.abs(lr - Math.log(ref)) / Math.log(LOOP_REF[1] / LOOP_REF[0]));
        L.src.playbackRate.setTargetAtTime(Math.min(2, Math.max(0.5, m.rpm / ref)), t, 0.02);
        L.g.gain.setTargetAtTime(w * L.base * (0.6 + 0.4 * m.load), t, 0.04);
      }
    }
  }
}
