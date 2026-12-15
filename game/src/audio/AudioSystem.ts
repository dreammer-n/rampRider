import * as THREE from 'three';

/**
 * Web Audio core (docs/AUDIO.md "Mix"):
 *   music ─► duck ─┐
 *   sfx  ──────────┼─► master ─► gentle compressor ─► limiter ─► speakers
 *   voice ─────────┘
 *   fx send (short "air" reverb for UI / ring / checkpoint) ─► sfx
 * - No sound before the first user interaction: the AudioContext is created / resumed on the first tap, click or key.
 *   Until then every play call is a no-op (`ready` false).
 * - Platform rules: audio off (Bridge), platform pause and ads mute the master and suspend the context; nothing plays.
 * - Voice ducks the music by ~3 dB while a line plays.
 * - Levels: each bus is set so that the default slider positions give the mix targets (voice ≈ −15 dBFS RMS, music
 *   and engine ≈ −21 dBFS, i.e. 6 dB under voice); sliders scale from there. Voice follows the SFX slider.
 * - 3D: the listener follows the camera (`setListener` per frame); positional sounds use `panner()` (equal-power,
 *   inverse distance).
 */
export type BusName = 'music' | 'sfx' | 'voice';

const DEFAULT_MUSIC = 0.7, DEFAULT_SFX = 0.85;
const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3();

export class AudioSystem {
  ctx: AudioContext | null = null;
  master!: GainNode;
  music!: GainNode;
  sfx!: GainNode;
  voice!: GainNode;
  fx!: GainNode;
  noise!: AudioBuffer;
  /** debug: a node every output also feeds (recording tap); null in normal sessions */
  tap: GainNode | null = null;
  private duck!: GainNode;
  private musicVol = DEFAULT_MUSIC;
  private sfxVol = DEFAULT_SFX;
  private platformOn = true;
  private paused = false;
  private adOpen = false;
  private readyCbs: ((ctx: AudioContext) => void)[] = [];
  private suspendTimer = 0;
  private duckUntil = 0;

  constructor() {
    const unlock = () => {
      this.unlock();
      if (this.ctx?.state === 'running') for (const e of EVENTS) removeEventListener(e, unlock, true);
    };
    const EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'];
    for (const e of EVENTS) addEventListener(e, unlock, true);
  }

  get ready(): boolean { return !!this.ctx && this.ctx.state === 'running' && this.audible; }
  get audible(): boolean { return this.platformOn && !this.paused && !this.adOpen; }
  get now(): number { return this.ctx?.currentTime ?? 0; }

  /** Runs once the context exists (after the first interaction). */
  onReady(cb: (ctx: AudioContext) => void): void {
    if (this.ctx) cb(this.ctx); else this.readyCbs.push(cb);
  }

  private unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.build(this.ctx);
      // a context made inside a tap starts running: if the host has audio off (or the game is paused / an ad is open)
      // it must start silent and suspended, not play until the next state change
      if (!this.audible) {
        this.master.gain.value = 0;
        void this.ctx.suspend();
      }
      for (const cb of this.readyCbs) cb(this.ctx);
      this.readyCbs.length = 0;
    }
    if (this.ctx.state !== 'running' && this.audible) void this.ctx.resume();
  }

  private build(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.25;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -2.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
    this.master = ctx.createGain();
    this.master.gain.value = this.audible ? 1 : 0;
    // DynamicsCompressorNode adds automatic makeup gain (measured: +4.0 dB here, +1.4 dB on the limiter);
    // undo it so the compressors only catch peaks instead of raising the whole mix
    const trimC = ctx.createGain(); trimC.gain.value = 0.63;
    const trimL = ctx.createGain(); trimL.gain.value = 0.85;
    this.master.connect(comp).connect(trimC).connect(lim).connect(trimL).connect(ctx.destination);
    if (new URLSearchParams(location.search).has('audiorec')) { this.tap = ctx.createGain(); trimL.connect(this.tap); }
    this.duck = ctx.createGain();
    this.music = ctx.createGain();
    this.sfx = ctx.createGain();
    this.voice = ctx.createGain();
    this.music.connect(this.duck).connect(this.master);
    this.sfx.connect(this.master);
    this.voice.connect(this.master);
    // shared noise (2 s white) for every noise-based sound
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // short bright "air" reverb (generated impulse response, 1.1 s)
    const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * 1.1), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const x = ir.getChannelData(c);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3.2) * 0.6;
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.fx = ctx.createGain();
    this.fx.gain.value = 0.35;
    this.fx.connect(conv).connect(this.sfx);
    this.applyVolumes();
  }

  /** Settings sliders (0..1). */
  setVolumes(music: number, sfx: number): void {
    this.musicVol = music; this.sfxVol = sfx;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const curve = (v: number, def: number) => (v <= 0.001 ? 0 : Math.pow(v / def, 1.6));
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(0.9 * curve(this.musicVol, DEFAULT_MUSIC), t, 0.03);
    this.sfx.gain.setTargetAtTime(curve(this.sfxVol, DEFAULT_SFX), t, 0.03);
    this.voice.gain.setTargetAtTime(curve(this.sfxVol, DEFAULT_SFX), t, 0.03);
  }

  /** Platform audio on/off (Bridge), platform pause (visibility / Bridge), ads. */
  setPlatformAudio(on: boolean): void { this.platformOn = on; this.applyState(); }
  setPlatformPaused(on: boolean): void { this.paused = on; this.applyState(); }
  setAdOpen(on: boolean): void { this.adOpen = on; this.applyState(); }

  private applyState(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    clearTimeout(this.suspendTimer);
    const t = ctx.currentTime;
    if (this.audible) {
      if (ctx.state !== 'running') void ctx.resume();
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(1, t, 0.04);
    } else {
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(0, t, 0.015);
      this.suspendTimer = window.setTimeout(() => { if (!this.audible) void ctx.suspend(); }, 120);
    }
  }

  /** Voice → music −3 dB for `sec` seconds (overlapping lines extend it). */
  duckMusic(sec: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, g = this.duck.gain;
    if (t > this.duckUntil) { g.cancelScheduledValues(t); g.setTargetAtTime(0.708, t, 0.06); }
    this.duckUntil = Math.max(this.duckUntil, t + sec);
    g.setTargetAtTime(1, this.duckUntil, 0.25);
  }

  /** Per frame: the listener at the camera. */
  setListener(cam: THREE.Camera): void {
    const ctx = this.ctx;
    if (!ctx) return;
    cam.getWorldPosition(_p);
    _f.set(0, 0, -1).applyQuaternion(cam.quaternion);
    _u.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const L = ctx.listener;
    if (L.positionX) {
      const t = ctx.currentTime;
      L.positionX.setTargetAtTime(_p.x, t, 0.02); L.positionY.setTargetAtTime(_p.y, t, 0.02); L.positionZ.setTargetAtTime(_p.z, t, 0.02);
      L.forwardX.setTargetAtTime(_f.x, t, 0.02); L.forwardY.setTargetAtTime(_f.y, t, 0.02); L.forwardZ.setTargetAtTime(_f.z, t, 0.02);
      L.upX.setTargetAtTime(_u.x, t, 0.02); L.upY.setTargetAtTime(_u.y, t, 0.02); L.upZ.setTargetAtTime(_u.z, t, 0.02);
    } else {
      L.setPosition(_p.x, _p.y, _p.z);
      L.setOrientation(_f.x, _f.y, _f.z, _u.x, _u.y, _u.z);
    }
  }

  /** A positional source: equal-power panning, inverse distance (full level within `ref` m). */
  panner(ref = 6, rolloff = 1): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = 10000;
    return p;
  }

  /** Move a panner (no allocation): glide for moving sources, jump (`now`) for a fresh one-shot. */
  static place(p: PannerNode, x: number, y: number, z: number, t: number, now = false): void {
    if (!p.positionX) { p.setPosition(x, y, z); return; }
    if (now) { p.positionX.setValueAtTime(x, t); p.positionY.setValueAtTime(y, t); p.positionZ.setValueAtTime(z, t); }
    else { p.positionX.setTargetAtTime(x, t, 0.02); p.positionY.setTargetAtTime(y, t, 0.02); p.positionZ.setTargetAtTime(z, t, 0.02); }
  }
}
