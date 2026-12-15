import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Idle / celebration clips for the rider (rider_female_01_anims.glb, lazy-loaded after the first ride starts).
 *
 * Two modes, never mixed:
 *  - 'bike'  : upper-body clips (layer "upper") layered over the live ride pose. Each masked bone gets the clip's
 *              delta from the pose it was authored on (q_base⁻¹·q_clip), so pelvis, legs and feet stay from the ride
 *              pose and the clip follows leans and absorb. A hand's grip IK fades out only inside the clip's
 *              free-hand window for that side, so the other hand stays on its grip.
 *  - 'stand' : full-body clips (layer "full"); the rider root sits at the bike's stand_point.
 * Sampling is Catmull-Rom between the 30 fps keys (velocity stays continuous on 60–144 Hz screens; plain linear
 * blending changed speed 30 times a second, which read as trembling). Mocap clips (source "Mixamo…") also get a light
 * binomial filter at load to take out the retarget's frame-to-frame noise.
 * Clips crossfade (0.25 s); a one-shot hands over to `then` or to the idle clip before its end. Springs, correctives
 * and LOD stay with RiderRig. Clip metadata (layer, loop, mask, base, free windows) comes from the GLB (rig node
 * extras `rr_anims`), not from code.
 */
export interface ClipMeta {
  layer: 'upper' | 'full';
  loop: boolean;
  kind: string;
  base?: string;
  mask?: string[];
  free?: { L?: [number, number]; R?: [number, number] };
  seconds: number;
  source?: string;
}

/** Load-time noise filter passes ([1 2 1]/4) for mocap clips. */
const MOCAP_SMOOTH_PASSES = 2;
const _qa = new THREE.Quaternion();

const FPS = 30;

export class AnimClip {
  readonly frames: number;
  readonly dur: number;
  /** per rider bone (boneList order): frames × 4 quaternions, or null when the clip leaves the bone alone */
  readonly q: (Float32Array | null)[];
  /** pelvis position track (full clips) */
  pos: Float32Array | null = null;
  /** upper clips: inverse of the base ride pose per bone (delta = baseInv · clip) */
  readonly baseInv: (THREE.Quaternion | null)[];
  readonly bones: number[] = [];
  readonly free: ([number, number] | null)[];

  constructor(readonly name: string, readonly meta: ClipMeta, dur: number, nBones: number) {
    this.dur = dur;
    this.frames = Math.round(dur * FPS) + 1;
    this.q = new Array(nBones).fill(null);
    this.baseInv = new Array(nBones).fill(null);
    this.free = [meta.free?.L ?? null, meta.free?.R ?? null];
  }

  /** Neighbour key index: wraps on loops (the last key equals the first), clamps on one-shots. */
  private key(f: number): number {
    const n = this.frames;
    if (f >= 0 && f < n) return f;
    if (!this.meta.loop) return f < 0 ? 0 : n - 1;
    return f < 0 ? f + n - 1 : f - n + 1;
  }

  /** Bone i at time t (s): Catmull-Rom over the 30 fps keys (quaternions hemisphere-aligned to the segment start). */
  sample(i: number, t: number, out: THREE.Quaternion): THREE.Quaternion {
    const a = this.q[i]!;
    const f = THREE.MathUtils.clamp(t * FPS, 0, this.frames - 1);
    const f1 = Math.min(Math.floor(f), this.frames - 2), u = f - f1;
    const o0 = this.key(f1 - 1) * 4, o1 = f1 * 4, o2 = (f1 + 1) * 4, o3 = this.key(f1 + 2) * 4;
    const s0 = dot4(a, o1, o0) < 0 ? -1 : 1, s2 = dot4(a, o1, o2) < 0 ? -1 : 1, s3 = dot4(a, o1, o3) < 0 ? -1 : 1;
    const u2 = u * u, u3 = u2 * u;
    const w0 = (-u3 + 2 * u2 - u) * 0.5 * s0, w1 = (3 * u3 - 5 * u2 + 2) * 0.5, w2 = (-3 * u3 + 4 * u2 + u) * 0.5 * s2, w3 = (u3 - u2) * 0.5 * s3;
    return out.set(a[o0] * w0 + a[o1] * w1 + a[o2] * w2 + a[o3] * w3, a[o0 + 1] * w0 + a[o1 + 1] * w1 + a[o2 + 1] * w2 + a[o3 + 1] * w3,
      a[o0 + 2] * w0 + a[o1 + 2] * w1 + a[o2 + 2] * w2 + a[o3 + 2] * w3, a[o0 + 3] * w0 + a[o1 + 3] * w1 + a[o2 + 3] * w2 + a[o3 + 3] * w3).normalize();
  }

  samplePos(t: number, out: THREE.Vector3): THREE.Vector3 {
    const a = this.pos!;
    const f = THREE.MathUtils.clamp(t * FPS, 0, this.frames - 1);
    const f1 = Math.min(Math.floor(f), this.frames - 2), u = f - f1;
    const o0 = this.key(f1 - 1) * 3, o1 = f1 * 3, o2 = (f1 + 1) * 3, o3 = this.key(f1 + 2) * 3;
    const u2 = u * u, u3 = u2 * u;
    const w0 = (-u3 + 2 * u2 - u) * 0.5, w1 = (3 * u3 - 5 * u2 + 2) * 0.5, w2 = (-3 * u3 + 4 * u2 + u) * 0.5, w3 = (u3 - u2) * 0.5;
    return out.set(a[o0] * w0 + a[o1] * w1 + a[o2] * w2 + a[o3] * w3, a[o0 + 1] * w0 + a[o1 + 1] * w1 + a[o2 + 1] * w2 + a[o3 + 1] * w3,
      a[o0 + 2] * w0 + a[o1 + 2] * w1 + a[o2 + 2] * w2 + a[o3 + 2] * w3);
  }

  /**
   * Load time: [1 2 1]/4 filter on every track (quaternions hemisphere-aligned, renormalised). Loops wrap so the seam
   * stays closed; one-shots keep their first and last keys.
   */
  smooth(passes: number): void {
    const n = this.frames, tmp = new Float32Array(n * 4);
    const run = (a: Float32Array, k: number) => {
      for (let p = 0; p < passes; p++) {
        for (let f = 0; f < n; f++) {
          const lo = this.key(f - 1), hi = this.key(f + 1);
          if (!this.meta.loop && (f === 0 || f === n - 1)) { for (let c = 0; c < k; c++) tmp[f * k + c] = a[f * k + c]; continue; }
          const sl = k === 4 && dot4(a, f * 4, lo * 4) < 0 ? -1 : 1, sh = k === 4 && dot4(a, f * 4, hi * 4) < 0 ? -1 : 1;
          for (let c = 0; c < k; c++) tmp[f * k + c] = (a[lo * k + c] * sl + 2 * a[f * k + c] + a[hi * k + c] * sh) * 0.25;
          if (k === 4) { _qa.fromArray(tmp, f * 4).normalize().toArray(tmp, f * 4); }
        }
        if (this.meta.loop) for (let c = 0; c < k; c++) tmp[(n - 1) * k + c] = tmp[c];
        a.set(tmp.subarray(0, n * k));
      }
    };
    for (const i of this.bones) run(this.q[i]!, 4);
    if (this.pos) run(this.pos, 3);
  }
}

/** What the animator needs from RiderRig (kept narrow so the rig stays the owner of bones and IK). */
export interface AnimRig {
  readonly boneList: THREE.Bone[];
  readonly rest: THREE.Quaternion[];
  readonly restPos: THREE.Vector3[];
  /** ride pose table: bone quaternion of pose `name`, or null */
  poseQuat(name: string, bone: number): THREE.Quaternion | null;
  /** grip IK weight per hand [L, R] (1 = on the grip) */
  readonly handIK: Float32Array;
}

/** Parse the anims GLB into clips bound to the rider's bones by name (load time only). */
export function parseClips(gltf: GLTF, rig: AnimRig): Map<string, AnimClip> {
  let metaAll: Record<string, ClipMeta> = {};
  gltf.scene.traverse((o) => { if (o.userData.rr_anims) metaAll = JSON.parse(o.userData.rr_anims); });
  const index = new Map(rig.boneList.map((b, i) => [b.name, i]));
  const pelvis = index.get('pelvis')!;
  const out = new Map<string, AnimClip>();
  for (const ac of gltf.animations) {
    const meta = metaAll[ac.name];
    if (!meta) continue;
    const clip = new AnimClip(ac.name, meta, ac.duration, rig.boneList.length);
    for (const tr of ac.tracks) {
      const dot = tr.name.lastIndexOf('.');
      const bi = index.get(tr.name.slice(0, dot)), prop = tr.name.slice(dot + 1);
      if (bi === undefined) continue;
      const n = prop === 'quaternion' ? 4 : 3;
      const it = n === 4 ? new THREE.QuaternionLinearInterpolant(tr.times, tr.values, 4)
        : new THREE.LinearInterpolant(tr.times, tr.values, 3);
      const arr = new Float32Array(clip.frames * n);
      for (let f = 0; f < clip.frames; f++) {
        const v = it.evaluate(Math.min(f / FPS, clip.dur));
        for (let k = 0; k < n; k++) arr[f * n + k] = v[k];
      }
      if (prop === 'quaternion') clip.q[bi] = arr;
      else if (prop === 'position' && bi === pelvis) clip.pos = arr;
    }
    for (let i = 0; i < clip.q.length; i++) if (clip.q[i]) clip.bones.push(i);
    if (/mixamo/i.test(meta.source ?? '')) clip.smooth(MOCAP_SMOOTH_PASSES);
    if (meta.layer === 'upper' && meta.base) {
      for (const i of clip.bones) {
        const qb = rig.poseQuat(meta.base, i) ?? rig.rest[i];
        clip.baseInv[i] = qb.clone().invert();
      }
    }
    out.set(ac.name, clip);
  }
  return out;
}

function dot4(a: Float32Array, i: number, j: number): number {
  return a[i] * a[j] + a[i + 1] * a[j + 1] + a[i + 2] * a[j + 2] + a[i + 3] * a[j + 3];
}

class Channel {
  clip: AnimClip | null = null;
  t = 0;
  speed = 1;
  w = 0;
  target = 0;
  fade = 0.25;
  loop = false;
  then: string | null = null;
  reset(): void { this.clip = null; this.w = this.target = 0; this.t = 0; this.then = null; }
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _id = new THREE.Quaternion();
const _p = new THREE.Vector3(), _p2 = new THREE.Vector3();
const smooth = (x: number) => { const c = THREE.MathUtils.clamp(x, 0, 1); return c * c * (3 - 2 * c); };
const HAND_FADE = 0.18; // s, grip IK fade at the edges of a free-hand window

export interface PlayOpts { speed?: number; fade?: number; loop?: boolean; then?: string | null; }

export class Animator {
  mode: 'bike' | 'stand' = 'bike';
  private a = new Channel();   // current
  private b = new Channel();   // fading out
  private idleName: string | null = null;
  /** fired when a one-shot (non-loop) clip ends (debug / choreography) */
  onEnd: ((name: string) => void) | null = null;

  private pelvis: number;
  constructor(readonly clips: Map<string, AnimClip>, private rig: AnimRig) {
    this.pelvis = rig.boneList.findIndex((b) => b.name === 'pelvis');
  }

  get current(): string | null { return this.a.clip && this.a.target > 0 ? this.a.clip.name : null; }
  /** A one-shot is playing (not the idle loop). */
  get busy(): boolean { return !!this.a.clip && this.a.target > 0 && this.a.clip.name !== this.idleName; }
  /** Standing mode with a pose to show (RiderRig skips the ride pose / IK then). */
  get standing(): boolean { return this.mode === 'stand' && (!!this.a.clip || !!this.b.clip); }
  /** debug: current weights */
  get weights(): string {
    const f = (c: Channel) => (c.clip ? `${c.clip.name} ${c.w.toFixed(2)} @${c.t.toFixed(2)}` : '-');
    return `${this.mode}  A ${f(this.a)}  B ${f(this.b)}  IK L ${this.rig.handIK[0].toFixed(2)} R ${this.rig.handIK[1].toFixed(2)}`;
  }

  has(name: string): boolean { return this.clips.has(name); }

  /** Switch mode with a cut (the camera / screen changes with it); channels are cleared. */
  setMode(m: 'bike' | 'stand'): void {
    if (m === this.mode) return;
    this.mode = m;
    this.a.reset(); this.b.reset();
    this.rig.handIK.fill(1);
    if (this.idleName) this.play(this.idleName, { fade: 0 });
  }

  /** Loop played whenever nothing else is (null = none: the plain ride pose / nothing). */
  idle(name: string | null, fade = 0.3): void {
    this.idleName = name && this.fits(name) ? name : null;
    if (!this.busy) {
      if (this.idleName) { if (this.a.clip?.name !== this.idleName) this.play(this.idleName, { fade }); }
      else this.stop(fade);
    }
  }

  private fits(name: string): boolean {
    const c = this.clips.get(name);
    return !!c && (c.meta.layer === 'full') === (this.mode === 'stand');
  }

  play(name: string, o: PlayOpts = {}): boolean {
    const clip = this.clips.get(name);
    if (!clip || !this.fits(name)) return false;
    const fade = o.fade ?? 0.25;
    // current → fading-out slot (keeps its time); a restart of the same clip crossfades into itself
    if (this.a.clip) { const t = this.b; this.b = this.a; this.a = t; this.b.target = 0; this.b.fade = Math.max(fade, 1e-3); }
    const c = this.a;
    c.clip = clip; c.t = 0; c.speed = o.speed ?? 1; c.fade = Math.max(fade, 1e-3);
    c.loop = o.loop ?? clip.meta.loop; c.then = o.then ?? null;
    c.target = 1; c.w = fade <= 0 ? 1 : 0;
    if (fade <= 0) this.b.reset();
    return true;
  }

  stop(fade = 0.25): void {
    if (this.a.clip) { this.a.target = 0; this.a.fade = Math.max(fade, 1e-3); this.a.then = null; }
    if (fade <= 0) { this.a.reset(); this.b.reset(); this.rig.handIK.fill(1); }
  }

  /** Cut everything (crash, ride start). */
  clear(): void { this.a.reset(); this.b.reset(); this.idleName = null; this.rig.handIK.fill(1); }

  private tick(c: Channel, dt: number): void {
    if (!c.clip) return;
    const k = dt / c.fade;
    c.w = c.target > c.w ? Math.min(c.target, c.w + k) : Math.max(c.target, c.w - k);
    c.t += dt * c.speed;
    if (c.loop) { if (c.t >= c.clip.dur) c.t %= c.clip.dur; }
    else if (c.t > c.clip.dur) c.t = c.clip.dur;
  }

  update(dt: number): void {
    this.tick(this.a, dt);
    this.tick(this.b, dt);
    if (this.b.clip && this.b.w <= 0) this.b.reset();
    const a = this.a;
    if (a.clip && !a.loop && a.target > 0 && a.t >= a.clip.dur - a.fade * a.speed) {
      const name = a.clip.name, next = a.then ?? (this.idleName !== name ? this.idleName : null);
      if (!next || !this.play(next, { fade: a.fade })) { a.target = 0; }
      this.onEnd?.(name);
    }
    if (a.clip && a.target === 0 && a.w <= 0) a.reset();
  }

  /** bike mode: masked deltas over the ride pose already in the bones + per-hand grip IK weights. */
  applyUpper(): boolean {
    const r = this.rig;
    r.handIK.fill(1);
    if (this.mode !== 'bike') return false;
    const ub = this.upper(this.b), ua = this.upper(this.a);
    return ub || ua;
  }

  private upper(c: Channel): boolean {
    const r = this.rig, clip = c.clip;
    if (!clip || c.w <= 1e-4 || clip.meta.layer !== 'upper') return false;
    {
      const w = smooth(c.w);
      for (const i of clip.bones) {
        const inv = clip.baseInv[i];
        if (!inv) continue;
        _q.multiplyQuaternions(inv, clip.sample(i, c.t, _q2));
        if (w < 1) _q.slerpQuaternions(_id, _q, w);
        r.boneList[i].quaternion.multiply(_q);
      }
      for (let s = 0; s < 2; s++) {
        const win = clip.free[s];
        if (!win) continue;
        const f = smooth((c.t - win[0]) / HAND_FADE) * smooth((win[1] - c.t) / HAND_FADE) * w;
        r.handIK[s] = Math.min(r.handIK[s], 1 - f);
      }
    }
    return true;
  }

  /** stand mode: the full-body pose (crossfade between the two slots); bones without a channel go to rest. */
  applyFull(): void {
    const r = this.rig, A = this.a, B = this.b;
    const wa = A.clip ? smooth(A.w) : 0, wb = B.clip ? smooth(B.w) : 0;
    // A fading in over B; with only one slot, it is the pose
    const u = !B.clip ? 1 : !A.clip ? 0 : wa / Math.max(1e-4, wa + wb * (1 - wa));
    for (let i = 0; i < r.boneList.length; i++) {
      const bone = r.boneList[i];
      const qa = A.clip?.q[i] ? A.clip.sample(i, A.t, _q) : _q.copy(r.rest[i]);
      if (u < 1) {
        const qb = B.clip?.q[i] ? B.clip.sample(i, B.t, _q2) : _q2.copy(r.rest[i]);
        bone.quaternion.slerpQuaternions(qb, qa, u);
      } else bone.quaternion.copy(qa);
      if (i === this.pelvis) {
        const pa = A.clip?.pos ? A.clip.samplePos(A.t, _p) : _p.copy(r.restPos[i]);
        if (u < 1) {
          const pb = B.clip?.pos ? B.clip.samplePos(B.t, _p2) : _p2.copy(r.restPos[i]);
          bone.position.lerpVectors(pb, pa, u);
        } else bone.position.copy(pa);
      } else bone.position.copy(r.restPos[i]);
    }
    r.handIK.fill(0);
  }
}
