import type * as THREE from 'three';
import { AudioSystem } from './AudioSystem';
import { Samples } from './samples';
import { Music } from './music';
import { Voice } from './voice';
import { ObstacleSounds } from './obstacleSounds';
import { SurfaceSounds } from './surfaceSounds';
import { EngineSound } from './engine/EngineSound';
import { playUi, type UiSoundName } from './uiSounds';
import { checkpoint, finishHit, ring } from './cues';
import { crashPlaceholder, landingPlaceholder } from './placeholders';

/**
 * Background music: on since the provided tracks exist (assets/sounds/bgMenu.mp3 = MU3 menus, bgGame.mp3 = MU1 race).
 * Seamless loops and levels: music.ts / codes.ts. Set to false to silence all music.
 */
const MUSIC_ON = true;
import { tone, type Synth } from './synth';
import { events } from '../core/events';
import type { Obstacles } from '../obstacles/Obstacles';
import type { BikeController } from '../bike/BikeController';
import type { CrashReason } from '../gameplay/CrashDirector';

/**
 * Game ↔ audio (Milestone 6). Owns the audio system and every sound source, listens to the game events and is updated
 * once per rendered frame with what it can't get from events (bike, camera, screen). See docs/AUDIO.md.
 */
export interface AudioFrame {
  camera: THREE.Camera;
  bike: BikeController;
  /** throttle the engine hears (raw input during the countdown: revving at the line) */
  throttle: number;
  crashed: boolean;
  /** 'ride' racing (incl. countdown / finish roll-out), 'pause' user pause screen, 'menu' title / garage / levels / results */
  scene: 'ride' | 'pause' | 'menu';
  /** the rider stands beside the bike (garage / results): engine off */
  standing: boolean;
  /** music for this moment */
  music: string | null;
  /** track height under the bike (falling-off detection) */
  trackY: number;
}

/** a looping provided file, or its quiet noise placeholder (C3 scrape, E9 wind) */
class Loop {
  private g: GainNode;
  private f: BiquadFilterNode | null = null;
  private started = false;
  constructor(private sys: AudioSystem, private samples: Samples, readonly code: string, dest: AudioNode, private ph: { type: BiquadFilterType; f: number; q: number; gain: number }) {
    this.g = sys.ctx!.createGain();
    this.g.gain.value = 0;
    this.g.connect(dest);
  }
  set(level: number): void {
    const ctx = this.sys.ctx!;
    if (!this.started && level > 0.01) {
      this.started = true;
      const src = ctx.createBufferSource();
      src.loop = true;
      const go = () => {
        const clip = this.samples.pick(this.code);
        if (clip) { src.buffer = clip.buf; const k = ctx.createGain(); k.gain.value = clip.gain; src.connect(k).connect(this.g); }
        else {
          this.samples.placeholder(this.code);
          src.buffer = this.sys.noise;
          this.f = ctx.createBiquadFilter(); this.f.type = this.ph.type; this.f.frequency.value = this.ph.f; this.f.Q.value = this.ph.q;
          const k = ctx.createGain(); k.gain.value = this.ph.gain;
          src.connect(this.f).connect(k).connect(this.g);
        }
        src.start();
      };
      if (this.samples.has(this.code)) void this.samples.load(this.code).then(go); else go();
    }
    this.g.gain.setTargetAtTime(level, ctx.currentTime, 0.12);
    if (this.f) this.f.frequency.setTargetAtTime(this.ph.f * (0.7 + 0.6 * level), ctx.currentTime, 0.12);
  }
}

const VOICE_CODES = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10', 'V11', 'V12', 'V13', 'V14', 'V15', 'V16'];

export class GameAudio {
  readonly sys = new AudioSystem();
  samples!: Samples;
  music!: Music;
  voice!: Voice;
  engine: EngineSound | null = null;
  obst: ObstacleSounds | null = null;
  private roll: SurfaceSounds | null = null;
  private boostN = 0;
  private boostAt = 0;
  private wind: Loop | null = null;
  private scrapeLoop: Loop | null = null;
  private ringN = 0;
  private groundT = 0;
  private airFlags = { whoa: false, scream: false };
  private wasAir = false;
  private scene: AudioFrame['scene'] = 'menu';
  private scrape = { active: false, speed: 0 };
  /** debug (audio panel): engine throttle override, and rev it as if in the air (free) */
  debugThrottle: number | null = null;
  debugFree = false;
  /** debug: silence the engine (level measurements of other sounds) */
  debugEngineOff = false;

  /** a checkpoint that sits on the finish line gets no chime (the finish has its own sound) */
  isFinishCheckpoint: (index: number) => boolean = () => false;

  constructor() {
    this.samples = new Samples(this.sys);
    this.music = new Music(this.sys, this.samples);
    this.voice = new Voice(this.sys, this.samples);
    this.sys.onReady(() => {
      this.engine = new EngineSound(this.sys, this.samples);
      this.obst = new ObstacleSounds(this.sys, this.samples);
      this.roll = new SurfaceSounds(this.sys);
      // wind only from the provided file (no noise placeholder: kept clean)
      if (this.samples.has('E9')) this.wind = new Loop(this.sys, this.samples, 'E9', this.sys.sfx, { type: 'bandpass', f: 520, q: 0.5, gain: 0.5 });
      else this.samples.placeholder('E9');
      if (this.samples.has('C3')) this.scrapeLoop = new Loop(this.sys, this.samples, 'C3', this.sys.sfx, { type: 'bandpass', f: 1900, q: 1.2, gain: 0.45 });
      else this.samples.placeholder('C3');
      this.voice.preload(VOICE_CODES);
      for (const c of ['A1', 'A3', 'E7', 'E8', 'C1', 'U1']) if (this.samples.has(c)) void this.samples.load(c);
      this.music.resume();
      if (MUSIC_ON) this.music.preload('MU1');   // race music decoded while the menus play: no wait at GO
    });
    this.listen();
  }

/**
   * Menu / HUD sound. Every tap (click, back, tab / toggle) is the provided click (U1): back softer and lower, tab lighter
   * and higher. The rest (slider tick, purchase, unlock, error, medals) is code-generated. The very first tap is the one that starts the audio: it is held for a moment and played as soon as
   * the context runs, so the first button press is heard too.
   */
  ui(name: UiSoundName): void {
    const tap = name === 'click' || name === 'back' || name === 'tab';
    // not running yet, or the click file is still decoding (the first tap): hold it for a moment
    if (!this.sys.ready || (tap && this.samples.has('U1') && !this.samples.pick('U1'))) {
      if (this.sys.ctx) void this.samples.load('U1');
      this.pendingUi = name; this.pendingAt = performance.now(); return;
    }
    this.playUiNow(name);
  }

  private pendingUi: UiSoundName | null = null;
  private pendingAt = 0;

  private playUiNow(name: UiSoundName): void {
    const tap = name === 'click' || name === 'back' || name === 'tab';
    if (tap) {
      // the provided click only (silent if the file is missing)
      const back = name === 'back', tab = name === 'tab';
      this.samples.play('U1', this.sys.sfx, back ? 0.6 : tab ? 0.45 : 1, back ? 0.82 : tab ? 1.15 : 0.97 + Math.random() * 0.06);
      return;
    }
    playUi(this.sys, name);
  }

  /** The current level's obstacles (rebuilt per level). */
  setObstacles(o: Obstacles | null): void {
    if (o) o.onSound = (e) => this.obst?.event(e);
  }

  /** Settings sliders. */
  setVolumes(music: number, sfx: number): void { this.sys.setVolumes(music, sfx); }

  /** Results screen: the dance, the clap, maybe a line. */
  results(medal: 'gold' | 'silver' | 'bronze' | null, newBest: boolean): void {
    this.play('A3', this.sys.sfx, null, 0.6);
    if (medal === 'gold') this.voice.say('V11', { priority: 3, cooldown: 0 });
    else if (newBest) this.voice.say('V10', { priority: 3, cooldown: 0 });
  }

  /** a provided one-shot, or its code placeholder (null: silent until the file exists, only logged) */
  private play(code: string, dest: AudioNode, ph: ((sys: AudioSystem, dest: AudioNode) => number) | null, delay = 0): void {
    if (!this.sys.ready) return;
    const go = () => {
      if (!this.samples.play(code, dest)) { this.samples.placeholder(code); ph?.(this.sys, dest); }
    };
    if (delay > 0) setTimeout(go, delay * 1000); else go();
  }

  private listen(): void {
    const say = (c: string, o?: Parameters<Voice['say']>[1]) => this.voice.say(c, o);
    events.on('ring', () => { ring(this.sys, this.ringN++); });
    // track cash pickup (M8): a short, quiet paper-flick blip, kept under the ring so pickups never get noisy
    events.on('cash', () => { if (this.sys.ready && this.scene === 'ride') { const s = this.synth(); tone(s, this.sys.sfx, this.sys.now, 1480, 1980, 0.06, 0.035, { type: 'triangle' }); } });
    events.on('checkpoint', (e) => { if (this.scene === 'ride' && e.index > 0 && !this.isFinishCheckpoint(e.index)) checkpoint(this.sys); });
    events.on('finish', () => {
      finishHit(this.sys);
      this.play('A1', this.sys.sfx, null, 0.15);
      say('V14', { priority: 3, cooldown: 0 });
    });
    events.on('countdown', () => { if (this.sys.ready) { const s = this.synth(); tone(s, this.sys.sfx, this.sys.now, 660, 660, 0.12, 0.12, { type: 'triangle' }); } });
    events.on('go', () => {
      if (this.sys.ready) { const s = this.synth(); tone(s, this.sys.sfx, this.sys.now, 990, 990, 0.35, 0.14, { type: 'triangle' }); tone(s, this.sys.fx, this.sys.now, 1320, 1320, 0.4, 0.06); }
      say('V8', { priority: 1, chance: 0.6, cooldown: 30 });
    });
    events.on('boost', () => {
      if (!this.sys.ready) return;
      const s = this.synth(), t = this.sys.now;
      tone(s, this.sys.sfx, t, 70, 140, 0.3, 0.18);   // soft low lift, no whoosh
      // pads in a row (turbo road) climb a scale
      this.boostN = t - this.boostAt < 1.6 ? Math.min(7, this.boostN + 1) : 0; this.boostAt = t;
      if (this.boostN) { const f = 330 * Math.pow(2, [0, 2, 4, 7, 9, 12, 14, 16][this.boostN] / 12); tone(s, this.sys.sfx, t, f, f * 1.06, 0.22, 0.09, { type: 'triangle' }); }
    });
    // trampoline: a rubbery spring
    events.on('bounce', () => {
      if (!this.sys.ready) return;
      const s = this.synth(), t = this.sys.now;
      tone(s, this.sys.sfx, t, 120, 420, 0.28, 0.22, { type: 'sine' });
      tone(s, this.sys.sfx, t + 0.03, 240, 760, 0.22, 0.07, { type: 'triangle' });
    });
    events.on('land', (e) => {
      if (!this.sys.ready || this.scene !== 'ride' || e.impact < 2) return;
      const code = e.impact > 9 ? 'E8' : 'E7';
      const pan = this.engine?.pan ?? this.sys.sfx;
      if (!this.samples.play(code, pan, Math.min(1.2, 0.4 + e.impact / 14))) { this.samples.placeholder(code); landingPlaceholder(this.sys, pan, e.impact); }
      // her effort on a real impact (grunt / hah); same priority as the celebrations, so a grunt and a 'woho' never overlap
      if (e.impact >= 5) say('V16', { priority: 2, chance: 0.5, cooldown: 3 });
    });
    // the rider's reactions with the on-bike celebrations (provided files; not every time, so they stay fresh)
    events.on('celebrate', (e) => {
      // the celebration's own lines (catalog `voice`, e.g. dance → V13 then V10), else the generic cheer
      if (e.voice?.length) {
        say(e.voice[0], { priority: 2, cooldown: 3 });
        if (e.voice[1]) setTimeout(() => say(e.voice![1], { priority: 2, cooldown: 3 }), 1400);
      } else if (e.reason !== 'finish') say(e.reason === 'bigair' ? 'V6' : 'V5', { priority: 2, chance: 0.6, cooldown: 5 });
    });
    events.on('combo', (e) => { if (e.banked && e.points >= 300) say('V9', { chance: 0.35, cooldown: 12 }); });
    events.on('nearMiss', () => say('V13', { chance: 0.4, cooldown: 10 }));
    events.on('respawn', (e) => {
      this.airFlags.whoa = this.airFlags.scream = false;
      this.engine?.model.reset();
      if (e.reason === 'crash') say('V12', { chance: 0.35, cooldown: 20 });
    });
    events.on('scrape', (e) => { this.scrape.active = e.active; this.scrape.speed = e.speed; });
    events.on('crash', (e) => this.crash(e.reason as CrashReason, e.speed));
  }

  /** Crash start. */
  private crash(reason: CrashReason, speed: number): void {
    if (this.scene !== 'ride') return;
    const pan = this.engine?.pan ?? this.sys.sfx;
    if (speed > 6 || reason === 'obstacle') this.play('C1', pan, crashPlaceholder);
    this.voice.say('V1', { priority: 3, cooldown: 1 });   // oof (screams are only for falling off the track)
  }

  private synth(): Synth { return { ctx: this.sys.ctx!, noise: this.sys.noise }; }

  /** Per rendered frame. */
  update(dt: number, f: AudioFrame): void {
    this.scene = f.scene;
    this.music.play(MUSIC_ON ? f.music : null);
    const sys = this.sys;
    if (!sys.ctx) return;
    // the first tap's click: play it once the context runs and the file is decoded (or give up after 0.6 s)
    if (this.pendingUi && sys.ready) {
      const age = performance.now() - this.pendingAt;
      if (age > 600) this.pendingUi = null;
      else if (this.samples.pick('U1') || !this.samples.has('U1')) { this.playUiNow(this.pendingUi); this.pendingUi = null; }
    }
    sys.setListener(f.camera);
    const b = f.bike, p = b.currPos, ride = f.scene === 'ride';
    // ---- engine
    const dbg = this.debugThrottle !== null;
    const level = this.debugEngineOff ? 0 : dbg ? 1 : f.scene === 'pause' || f.standing ? 0 : ride ? 1 : 0.7;
    this.engine?.update(dt, {
      throttle: dbg ? this.debugThrottle! : f.throttle, wheelOmega: dbg ? 0 : b.wheels[1].spinRate,
      grounded: dbg ? !this.debugFree : b.mode !== 'air' && b.wheels[1].contact, locked: !dbg && b.wheels[1].locked, crashed: dbg ? false : f.crashed,
    }, level, p.x, p.y + 0.5, p.z);
    // ---- rings: consecutive in one jump climb; reset after a moment on the ground
    if (b.mode === 'air') this.groundT = 0;
    else if ((this.groundT += dt) > 0.3) this.ringN = 0;
    // ---- voice in the air: losing balance (sideways roll is never a trick), falling off the track
    if (ride && !f.crashed && b.mode === 'air') {
      if (!this.airFlags.whoa && b.airTime > 0.5 && Math.abs(b.rollAngle) > 0.9) { this.airFlags.whoa = true; this.voice.say('V3', { priority: 2, cooldown: 4 }); }
      if (!this.airFlags.scream && b.velocity.y < -10 && p.y < f.trackY - 6) { this.airFlags.scream = true; this.voice.say('V4', { priority: 4, cooldown: 3 }); }
    } else if (b.mode !== 'air') this.airFlags.whoa = false;
    // a short effort sound on a big take-off (sometimes)
    const air = b.mode === 'air';
    if (ride && air && !this.wasAir && !f.crashed && b.velocity.y > 4 && b.speed > 12) this.voice.say('V15', { priority: 1, chance: 0.5, cooldown: 4 });
    this.wasAir = air;
    this.roll?.update(b.surface, ride && !f.crashed && b.mode === 'ground' ? b.speed : 0);
    // ---- loops: wind by speed and air (only with the E9 file), crashed-bike scrape; obstacle listener
    const sp = b.velocity.length();
    this.wind?.set(ride ? Math.min(0.5, 0.5 * Math.pow(sp / 36, 2) + (b.mode === 'air' ? 0.08 : 0)) : 0);
    this.scrapeLoop?.set(ride && this.scrape.active ? Math.min(0.8, this.scrape.speed / 12) : 0);
    if (this.obst) {
      const cp = f.camera.position;
      this.obst.setListener(cp.x, cp.y, cp.z);
    }
  }

  /**
   * Debug (audio panel, recording script): play any sound now. Obstacle sounds are placed `dist` m in front of the camera.
   * names: ui:<name>, ring:<n>, checkpoint, finish, boost, land:<impact>, crash:<speed>, voice:<code>, music:<code|off>,
   * code:<A1|A3|…>, obst:<kind>:<impact|hit|pass>:<speed>
   */
  test(name: string, cam: THREE.Camera, dist = 8): void {
    const [k, a, b, c] = name.split(':');
    switch (k) {
      case 'ui': this.ui(a as UiSoundName); break;
      case 'ring': ring(this.sys, +a || 0); break;
      case 'checkpoint': checkpoint(this.sys); break;
      case 'finish': events.emit('finish', { time: 0, medal: null }); break;
      case 'boost': events.emit('boost', {}); break;
      case 'land': { const sc = this.scene; this.scene = 'ride'; events.emit('land', { impact: +a || 6 }); this.scene = sc; break; }
      case 'crash': { const sc = this.scene; this.scene = 'ride'; this.crash('impact', +a || 12); this.scene = sc; break; }
      case 'voice': this.voice.say(a, { priority: 9, cooldown: 0 }); break;
      case 'music': if (MUSIC_ON) this.music.play(a === 'off' ? null : a); break;
      case 'code': this.play(a, this.sys.sfx, a === 'A1' || a === 'A3' ? null : crashPlaceholder); break;
      case 'obst': {
        const p = cam.position, q = cam.quaternion;
        // a point `dist` m ahead of the camera (forward = −Z), no allocation worth caring about in a debug path
        const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
        this.obst?.event({ type: (b as 'impact' | 'hit') || 'impact', kind: a as never, speed: +c || 6, x: p.x + fx * dist, y: p.y - 1, z: p.z + fz * dist });
        break;
      }
      default: break;
    }
  }

  /** Debug overlay line. */
  debugLine(): string {
    const ctx = this.sys.ctx, m = this.engine?.model;
    if (!ctx) return 'audio: waiting for the first tap';
    const ph = [...this.samples.placeholders].join(' ');
    return `audio ${ctx.state} ${(ctx.sampleRate / 1000).toFixed(0)}k  rpm ${m ? Math.round(m.rpm) : '-'} g${m?.gear ?? '-'}${m?.limiter ? ' LIM' : ''}  ` +
      `voices ${this.obst?.busy() ?? 0}/6  music ${this.music.code ?? '-'}  say ${this.voice.last || '-'}` +
      (ph ? `\nplaceholder: ${ph}` : '') + (this.samples.unknown.length ? `\nunknown files: ${this.samples.unknown.join(' ')}` : '');
  }
}
