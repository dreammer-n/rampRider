import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { RiderRig } from '../rider/RiderRig';
import { Animator, parseClips } from '../rider/Animator';
import type { MenuCamera } from '../camera/MenuCamera';
import { itemById, type CelebrationParams, type Item, type ItemType } from '../gameplay/catalog';
import type { Slot } from '../gameplay/save';
import type { Medal } from '../gameplay/Race';
import { RIDER } from '../rider/riderConfig';
import { events } from '../core/events';

/**
 * Where the rider's idle and celebration clips play (GAME_DESIGN "Celebrations"):
 *   title / level select : standing beside the parked bike, stand_idle (like the garage)
 *   garage               : standing beside the bike, stand_idle ⇄ stand_confident; tapping a celebration previews it;
 *                          a thumbs up after buying an outfit / helmet / bike
 *   in the race          : the equipped on-bike celebration after a jump / stunt landing (RIDER.celebrate: a landed
 *                          trick, big air or a perfect landing; cooldown; cut if she takes off again). ARMS UP only in a
 *                          wheelie or nearly stopped, else FIST PUMP; FIST PUMP becomes the standing-on-the-pegs variant
 *                          when she stands. Emits 'celebrate' (voice line hook for M6 audio).
 *   results              : standing beside the bike, the equipped standing celebration (a dance), then stand_idle
 * Standing, the rider is NOT a child of the bike: she is placed in the world at the bike's stand_point (upright, yaw
 * only, low-pass filtered), and is stood up again if a respawn (menu parking) puts her back on the bike.
 * Clips load lazily (after the first ride starts); until then every screen simply keeps the ride pose on the bike.
 */
export type ShowScene = 'ride' | 'title' | 'levels' | 'garage' | 'results';

/** The rider stands at the bike's stand_point (left side, turned toward a front-left camera). */
const STAND_FOCUS = new THREE.Vector2(0.78, -0.3);     // fallback = stand_point in bike space (left, forward)
const RESULTS_ANGLE = -0.38;                           // menu orbit angle facing her (0 = straight ahead of the bike)
const GARAGE_IDLES = ['stand_idle', 'stand_confident'];
const GARAGE_IDLE_SWAP = 8;                            // s between garage idle changes
/** item types shown on the bike (camera frames the bike), the rest on her standing */
const BIKE_TYPES: ItemType[] = ['bike', 'rims', 'plate', 'newbike', 'trail'];

export interface ShowCtx { wheelie: boolean; speed: number; pegs: boolean; air: boolean; }
export interface LandingInfo { grade: 'perfect' | 'good' | 'crash'; air: number; tricks: number; points: number; }

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _f = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class RiderShow {
  anim: Animator | null = null;
  private scene: ShowScene = 'ride';
  private medal: Medal = null;
  private standPos = new THREE.Vector3();
  private standQuat = new THREE.Quaternion();
  private standFocus = STAND_FOCUS.clone();
  private garageT = 0;
  private garageIdle = 0;
  private garageCat: ItemType = 'suit';
  private sinceCel = 99;       // s since the last landing celebration (cooldown)
  private riding = false;      // a landing celebration is playing in the race
  /** world anchor for the standing rider (child of the scene, follows the bike's stand_point smoothly) */
  private anchor = new THREE.Group();
  private anchorSnap = true;
  private standLocal = new THREE.Matrix4();

  constructor(private rider: RiderRig, private cam: MenuCamera, private equipped: () => Record<Slot, string>, standPoint: THREE.Object3D | null,
    private standParent: THREE.Object3D, world: THREE.Object3D) {
    this.anchor.name = 'rider_stand_anchor';
    world.add(this.anchor);
    if (standPoint) {
      // stand_point relative to the rider root's parent (the bike's lean pivot): rider rest frame = bike frame
      standParent.updateMatrixWorld(true);
      const m = new THREE.Matrix4().copy(standParent.matrixWorld).invert().multiply(standPoint.matrixWorld);
      m.decompose(this.standPos, this.standQuat, new THREE.Vector3());
      this.standLocal.copy(m);
      this.standFocus.set(this.standPos.x, this.standPos.z);
    }
  }

  get ready(): boolean { return !!this.anim; }
  /** she stands beside the bike (garage / results): the engine is off */
  get standing(): boolean { return this.anim?.mode === 'stand'; }
  /** which screen the show is set up for */
  get where(): ShowScene { return this.scene; }
  /** a landing celebration is playing on the bike */
  get celebrating(): boolean { return this.riding && !!this.anim?.busy; }

  /** rider_female_01_anims.glb arrived: bind the clips and show whatever the current screen wants. */
  load(gltf: GLTF): void {
    this.anim = new Animator(parseClips(gltf, this.rider), this.rider);
    this.rider.anim = this.anim;
    this.enter(this.scene, this.medal);
  }

  // ---------------------------------------------------------------- screens
  ride(): void { this.enter('ride'); }
  title(): void { this.enter('title'); }
  levels(): void { this.enter('levels'); }
  garage(): void { this.enter('garage'); }
  results(medal: Medal): void { this.enter('results', medal); }

  private enter(scene: ShowScene, medal: Medal = null): void {
    this.scene = scene; this.medal = medal; this.riding = false;
    const a = this.anim;
    if (!a) { this.cam.focus.set(0, 0); return; }
    if (scene === 'ride') { this.place(false); a.clear(); this.cam.focus.set(0, 0); return; }
    if (scene === 'title' || scene === 'levels') {
      if (a.mode !== 'stand' || this.rider.root.parent !== this.anchor) { this.place(true); a.clear(); a.setMode('stand'); }
      a.idle('stand_idle'); this.cam.focus.set(0, 0); return;
    }
    if (scene === 'garage') {
      this.garageTab(this.garageCat);
      // coming from the results the dance is still looping: back to the garage idle
      const idle = GARAGE_IDLES[this.garageIdle];
      if (a.mode === 'stand' && !GARAGE_IDLES.includes(a.current ?? '')) { a.idle(idle); a.play(idle, { fade: 0.3 }); }
      return;
    }
    // results: cut to standing beside the bike, play the standing celebration, then idle
    this.place(true);
    a.clear();
    a.setMode('stand');
    const cel = this.standCel(medal);
    const clip = cel?.clip ?? 'stand_dance';
    a.play(clip, { fade: 0 });
    events.emit('celebrate', { clip, reason: 'finish', points: 0, voice: cel?.voice });
    a.idle('stand_idle');
    this.cam.focus.set(this.standFocus.x * 0.6, this.standFocus.y * 0.5);
    this.cam.snapFocus();
    this.cam.angle = RESULTS_ANGLE;
  }

  /** Garage tab changed: celebrations and outfits are shown on her standing; the bike tab frames the bike. */
  garageTab(cat: ItemType): void {
    this.garageCat = cat;
    const a = this.anim;
    if (!a || this.scene !== 'garage') return;
    if (a.mode !== 'stand' || this.rider.root.parent !== this.anchor) { this.place(true); a.clear(); a.setMode('stand'); }
    if (!a.busy) a.idle(GARAGE_IDLES[this.garageIdle], 0.3);
    this.cam.focus.copy(BIKE_TYPES.includes(cat) ? new THREE.Vector2(0, 0) : this.standFocus);
  }

  /** Garage: tapping a celebration plays it once on the turntable (on the bike or beside it), then back to idle. */
  preview(it: Item): void {
    const a = this.anim, p = it.params as CelebrationParams;
    if (!a || this.scene !== 'garage') return;
    if (p.kind === 'bike') {
      if (a.mode !== 'bike') { this.place(false); a.clear(); }
      a.idle('sit_idle', 0);
      a.play(p.clip, { loop: false });
      this.cam.focus.set(0, 0);
    } else {
      if (a.mode !== 'stand') { this.place(true); a.clear(); a.setMode('stand'); }
      a.idle(GARAGE_IDLES[this.garageIdle], 0);
      a.play(p.clip, { loop: false });
      this.cam.focus.copy(this.standFocus);
    }
  }

  /** Garage: something new was bought: a thumbs up if she's standing and free. */
  react(): void {
    const a = this.anim;
    if (!a || this.scene !== 'garage' || a.mode !== 'stand' || a.busy) return;
    a.play('stand_thumbs_up', { loop: false, fade: 0.25 });
  }

  // ---------------------------------------------------------------- riding
  /**
   * A judged landing in the race. Plays the equipped on-bike celebration for a landed trick, big air or a perfect
   * landing (cooldown between them) and returns the clip played, else null.
   */
  landing(l: LandingInfo, c: ShowCtx): string | null {
    const a = this.anim, cfg = RIDER.celebrate;
    if (!a || !cfg.onLanding || this.scene !== 'ride' || a.mode !== 'bike' || l.grade === 'crash' || c.air) return null;
    if (this.sinceCel < cfg.cooldown || a.busy) return null;
    const reason = l.tricks >= cfg.minTricks ? 'stunt' : l.air >= cfg.minAir ? 'bigair'
      : l.grade === 'perfect' && l.air >= cfg.perfectAir ? 'perfect' : null;
    if (!reason) return null;
    let p = itemById(this.equipped().cel_bike)?.params as CelebrationParams | undefined;
    if (!p) return null;
    // ARMS UP takes both hands off the bars: only in a wheelie or nearly stopped, otherwise the one-hand FIST PUMP
    if (p.clip === 'cel_arms_up' && !(c.wheelie || Math.abs(c.speed) < cfg.stoppedBelow)) p = itemById('cel_fist_pump')?.params as CelebrationParams | undefined;
    if (!p) return null;
    const clip = (c.pegs && p.alt?.pegs) || p.clip;
    if (!a.play(clip, { loop: false, fade: 0.2, speed: cfg.speed })) return null;
    this.sinceCel = 0;
    this.riding = true;
    events.emit('celebrate', { clip, reason, points: l.points, voice: p.voice });
    return clip;
  }

  /** Crash: the ragdoll owns the bones; drop every clip at once. */
  crash(): void { this.anim?.clear(); this.riding = false; }

  update(dt: number, c: ShowCtx): void {
    const a = this.anim;
    if (!a) return;
    this.sinceCel += dt;
    if (this.riding) {
      // took off again (or the race ended): hands back on the bars
      if (!a.busy) this.riding = false;
      else if (c.air || this.scene !== 'ride') { a.stop(0.2); this.riding = false; }
    }
    if (a.mode === 'stand') {
      // a respawn (menus park the bike on the deck through one) puts her back on the bike: stand her up again
      if (this.rider.root.parent !== this.anchor) { this.anchor.add(this.rider.root); this.rider.root.position.set(0, 0, 0); this.rider.root.quaternion.identity(); this.anchorSnap = true; }
      this.follow(dt);
    }
    if (this.scene === 'garage' && a.mode === 'stand') {
      this.garageT += dt;
      if (this.garageT > GARAGE_IDLE_SWAP && !a.busy) {
        this.garageT = 0;
        this.garageIdle = (this.garageIdle + 1) % GARAGE_IDLES.length;
        a.idle(GARAGE_IDLES[this.garageIdle], 0.5);
      }
    }
  }

  /** Debug (anim test panel): play any clip where it belongs (upper clips on the bike, full clips beside it). */
  debugPlay(name: string, speed = 1, loop = false): boolean {
    const a = this.anim, c = a?.clips.get(name);
    if (!a || !c) return false;
    const stand = c.meta.layer === 'full';
    if (stand !== (a.mode === 'stand')) { this.place(stand); a.clear(); a.setMode(stand ? 'stand' : 'bike'); }
    if (this.scene !== 'ride') a.idle(stand ? 'stand_idle' : 'sit_idle', 0);
    this.cam.focus.copy(stand ? this.standFocus : new THREE.Vector2(0, 0));
    return a.play(name, { speed, loop });
  }

  /** Debug: the next landing may celebrate at once. */
  debugSkipCooldown(): void { this.sinceCel = 99; }

  /** Debug: back on the bike with no clip (the plain ride pose). */
  debugClear(): void { const a = this.anim; if (!a) return; this.place(false); a.clear(); this.cam.focus.set(0, 0); }

  /** The finished-race celebration: a one-off override (results "try a new celebration"), else the equipped one. */
  private standCel(_medal: Medal): CelebrationParams | undefined {
    const o = this.override;
    this.override = null;
    return (itemById(o ?? this.equipped().cel_stand)?.params as CelebrationParams | undefined);
  }
  /** Next results celebration plays this item instead of the equipped one (once). */
  override: string | null = null;

  /** Results: play a standing celebration now (try-a-celebration offer), then back to stand_idle. */
  playStanding(it: Item): void {
    const a = this.anim, p = it.params as CelebrationParams;
    if (!a || a.mode !== 'stand') return;
    a.play(p.clip, { loop: false, fade: 0.25 });
    events.emit('celebrate', { clip: p.clip, reason: 'finish', points: 0, voice: p.voice });
  }

  /**
   * Standing anchor = the bike's stand_point in the world, kept upright (yaw only) and low-pass filtered, so the bike's
   * suspension settling / cosmetic lean after a finish never moves her (or her springs) and she stays vertical on slopes.
   */
  private follow(dt: number): void {
    this.standParent.updateWorldMatrix(true, false);
    _m.multiplyMatrices(this.standParent.matrixWorld, this.standLocal).decompose(_p, _q, _s);
    _f.set(0, 0, 1).applyQuaternion(_q); _f.y = 0;
    if (_f.lengthSq() < 1e-6) return;
    const yaw = Math.atan2(_f.x, _f.z);
    _q.setFromAxisAngle(UP, yaw);
    const an = this.anchor;
    // snap when placed or when the bike was moved (menus park it elsewhere), else follow smoothly
    if (this.anchorSnap || an.position.distanceToSquared(_p) > 2.25) { an.position.copy(_p); an.quaternion.copy(_q); this.anchorSnap = false; this.rider.springs.reset(); }
    else {
      const k = 1 - Math.exp(-dt / 0.35);
      an.position.lerp(_p, k);
      an.quaternion.slerp(_q, k);
    }
    an.updateMatrixWorld(true);
  }

  /** Rider root on the bike (no offset) or at the stand_point; springs restart so the move doesn't fling them. */
  private place(stand: boolean): void {
    const r = this.rider.root;
    if (stand) { this.anchor.add(r); this.anchorSnap = true; this.follow(0); }
    else if (r.parent !== this.standParent) this.standParent.add(r);
    r.position.set(0, 0, 0); r.quaternion.identity();
    r.updateMatrixWorld(true);
    this.rider.springs.reset();
    this.anim?.setMode(stand ? 'stand' : 'bike');
  }
}
