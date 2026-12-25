import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAPIER, Layer, RIDER_ALL, groups, type PhysicsWorld } from '../physics/world';
import { useVariantDepth } from '../scene/depthMaterials';
import type { BikeController } from '../bike/BikeController';
import type { Frame, Segment } from '../track/path';
import { drawLook, rgb, ROAD, UNDER, type Look, type RGB } from '../track/look';
import { FIXED_DT } from '../core/loop';
import { NEAR_MISS, type ObstacleSoundEvent } from './Obstacles';
import { capsules, MAX_CAPS, segSegDist2, type ObstacleSpec } from './kinds';
import {
  M, OUT, ballAt, crossbarAngle, crossbarPost, crossbarReach, deckRoll, deckWarn, drumX, fanPower, gateHalfGap, gateLamps, gateLeaf, gateOuter, gateWarn, hammersAngle, hammersPivot,
  isDeck, isFan, isMachine, pillarUp, pillarWarn, sliderAt, sliderHalf, sliderWarn, sliderX, tileDrop, tileWarn, type MachineSpec,
} from './machineKinds';
import * as V from './machineVisuals';
import { glassMaterial } from '../track/surfaces';

/**
 * The machines of the short levels at runtime (their own chunk: level 1 has none, so it never downloads them).
 * Same contract as Obstacles.ts: driven by the level clock, instanced (one draw per model + one for all static parts),
 * reused vectors only in the per-step and per-frame paths.
 *  - crash machines (slider, gate, hammers, crossbar, pillar, drum): kinematic colliders, judged by the CrashDirector;
 *  - ball: no contact with the bike in the physics engine; bump() pushes it away, and only a hard, square hit is a crash;
 *  - fans and trampolines: move the bike, never crash it;
 *  - decks (rocker, tilter, tile): kinematic pieces of road, on the track's own layer, so the wheels simply ride on them.
 */
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _m = new THREE.Matrix4();
const _v = new THREE.Vector3(), _l = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3(), _w = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _t = { x: 0, y: 0, z: 0 }, _r = { x: 0, y: 0, z: 0, w: 1 }, _b = [0, 0];
const caps = new Float32Array(MAX_CAPS * 7);
const GLOW = {
  go: new THREE.Color(0.25, 2.2, 0.75), stop: new THREE.Color(3.2, 0.3, 0.12), warn: new THREE.Color(3.0, 1.35, 0.08), idle: new THREE.Color(0.25, 1.7, 2.2), off: new THREE.Color(0.05, 0.07, 0.09),
};
const TILE_WARN = new THREE.Color(2.6, 0.75, 0.35), WHITE = new THREE.Color(1, 1, 1);
/** Ball: closing speed (m/s) from which the hit is a crash, and how hard a softer one pushes. */
export const BALL = { hard: 15, push: 0.55, min: 2.5, max: 6 };

interface Anchor { pos: THREE.Vector3; q: THREE.Quaternion; right: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; s: number; }
/** One moving model of a machine; `k` tells the parts of one machine apart. */
interface Mover { o: MachineSpec; a: Anchor; k: number; im: THREE.InstancedMesh; idx: number; body: RAPIER.RigidBody | null; }
interface Lamp { o: MachineSpec; k: number; }
interface Heavy { o: MachineSpec; a: Anchor; near: number; passed: boolean; touch: boolean; }
interface Fan { o: MachineSpec; a: Anchor; first: number; }
const STREAKS = 16;

/** Collects flat faces into a geometry for the track's own material: decks look exactly like the road. */
class DeckSink {
  pos: number[] = []; uv: number[] = []; col: number[] = [];
  face(p: THREE.Vector3[], c: RGB, out: THREE.Vector3, uv?: (q: THREE.Vector3) => [number, number]): void {
    const n = _v.subVectors(p[1], p[0]).cross(_w.subVectors(p[2], p[0])), flip = n.dot(out) < 0;
    for (let i = 1; i < p.length - 1; i++) for (const q of [p[0], p[flip ? i + 1 : i], p[flip ? i : i + 1]]) { this.pos.push(q.x, q.y, q.z); this.uv.push(...(uv ? uv(q) : [0.3, 0.3])); this.col.push(...c); }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}
/** Straight frames in a deck's own axes (x = left, z = forward), centred on it. */
function deckFrames(W: number, len: number): Frame[] {
  const n = Math.max(2, Math.round(len / 0.5));
  return Array.from({ length: n + 1 }, (_, i) => ({ s: (len * i) / n, seg: 0, u: i / n, pos: new THREE.Vector3(0, 0, -len / 2 + (len * i) / n), fwd: Z.clone(), right: X.clone().negate(), up: Y.clone(), width: W }));
}
function deckGeo(W: number, len: number, look: Look, kind: 'deck' | 'rails' | 'tile'): THREE.BufferGeometry {
  const g = new DeckSink(), h = len / 2, P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), tex = (q: THREE.Vector3): [number, number] => [q.x / 4, q.z / 4];
  if (kind === 'tile') {
    // a slab with a coloured rim: reads as "this piece is loose"
    const w = W / 2 - 0.12, d = h - 0.12, r = 0.34, A = rgb(look.a), T = 0.7;
    g.face([P(-w + r, 0.02, -d + r), P(w - r, 0.02, -d + r), P(w - r, 0.02, d - r), P(-w + r, 0.02, d - r)], ROAD, Y, tex);
    for (const s of [-1, 1]) {
      g.face([P(-w, 0.02, s * d), P(w, 0.02, s * d), P(w - r, 0.02, s * (d - r)), P(-w + r, 0.02, s * (d - r))], A, Y);
      g.face([P(s * w, 0.02, -d), P(s * w, 0.02, d), P(s * (w - r), 0.02, d - r), P(s * (w - r), 0.02, -d + r)], A, Y);
      g.face([P(-w, 0.02, s * d), P(w, 0.02, s * d), P(w * 0.94, -T, s * d * 0.94), P(-w * 0.94, -T, s * d * 0.94)], rgb(look.b), P(0, 0, s));
      g.face([P(s * w, 0.02, -d), P(s * w, 0.02, d), P(s * w * 0.94, -T, d * 0.94), P(s * w * 0.94, -T, -d * 0.94)], rgb(look.b), P(s, 0, 0));
    }
    g.face([P(-w * 0.94, -T, -d * 0.94), P(w * 0.94, -T, -d * 0.94), P(w * 0.94, -T, d * 0.94), P(-w * 0.94, -T, d * 0.94)], UNDER, P(0, -1, 0));
    return g.geometry();
  }
  const seg: Segment = { name: 'deck', len, width: W };
  drawLook({ face: (p, c, o) => { if (kind === 'deck' || p.some((q) => Math.abs(q.x) > W / 2 + 0.001)) g.face(p, c, o); } }, seg, deckFrames(W, len), look, { gapBefore: false, gapAfter: false });
  if (kind === 'deck') {
    g.face([P(-W / 2, 0, -h), P(W / 2, 0, -h), P(W / 2, 0, h), P(-W / 2, 0, h)], ROAD, Y, tex);
    const e = W / 2 + 1.46, T = -0.8;
    g.face([P(-e, T, -h), P(e, T, -h), P(e, T, h), P(-e, T, h)], UNDER, P(0, -1, 0));
    for (const s of [-1, 1]) g.face([P(-e, T, s * h), P(e, T, s * h), P(W / 2, 0, s * h), P(-W / 2, 0, s * h)], rgb(look.b, 0.8), P(0, 0, s));
    for (const s of [-1, 1]) for (const x of [-1, 1]) g.face([P(x * W / 2, 0, s * h), P(x * e, T, s * h), P(x * (W / 2 + 1.6), 0.45, s * h)], rgb(look.a, 0.8), P(0, 0, s));
  }
  return g.geometry();
}

/** One small mesh per shader variant of the machines and the glass road, for compiling them ahead of time (never drawn). */
export function shaderSamples(deckMat: THREE.Material): THREE.Group {
  const g = new THREE.Group(), box = V.paint(new THREE.BoxGeometry(1, 1, 1), 0xffffff);
  const add = (o: THREE.Mesh, shadow: boolean) => { o.castShadow = o.receiveShadow = shadow; if (shadow) useVariantDepth(o); g.add(o); };
  add(new THREE.Mesh(box, V.machineMaterial()), true); add(new THREE.InstancedMesh(box, V.machineMaterial(), 1), true);
  add(new THREE.InstancedMesh(box, deckMat, 1), true);
  const tile = new THREE.InstancedMesh(box, deckMat, 1), lamp = new THREE.InstancedMesh(box, V.glowMaterial(), 1);
  tile.setColorAt(0, WHITE); lamp.setColorAt(0, WHITE);
  add(tile, true); add(lamp, false); add(new THREE.InstancedMesh(box, V.airMaterial(), 1), false); add(new THREE.Mesh(box, glassMaterial()), false);
  return g;
}

export class Machines {
  readonly group = new THREE.Group();
  clock = 0;
  triangles = 0;
  nearest = Infinity;
  /** The bike hit a ball hard and square on in the last step. */
  hardHit = false;
  onNearMiss: ((clearance: number) => void) | null = null;
  onSound: ((e: ObstacleSoundEvent) => void) | null = null;
  readonly specs: MachineSpec[];
  private movers: Mover[] = [];
  private lamps: Lamp[] = [];
  private lampMesh: THREE.InstancedMesh | null = null;
  private heavy: Heavy[] = [];
  private fans: Fan[] = [];
  private balls: { o: MachineSpec; a: Anchor; cool: number }[] = [];
  private bouncers: { o: MachineSpec; a: Anchor; hit: number }[] = [];
  /** The bike was thrown up by a trampoline. */
  onBounce: (() => void) | null = null;
  private airMesh: THREE.InstancedMesh | null = null;
  private bodies: RAPIER.RigidBody[] = [];
  private se: ObstacleSoundEvent = { type: 'hit', kind: 'ball', speed: 0, x: 0, y: 0, z: 0 };
  private wasOn = -1;

  constructor(private physics: PhysicsWorld, private frames: Frame[], specs: ObstacleSpec[], private look: Look, deckMat: THREE.Material) {
    this.specs = specs.filter((o): o is MachineSpec => isMachine(o.kind));
    const World = physics.world, mat = V.machineMaterial();
    const OBST = groups(Layer.OBSTACLE, Layer.BIKE | RIDER_ALL | Layer.PROP), ROADL = groups(Layer.TRACK, 0xffff), SOFT = groups(Layer.PROP, RIDER_ALL);
    // ---- instanced models: collected first, so every mesh gets its exact size
    const pending = new Map<string, { geo: () => THREE.BufferGeometry; mat: THREE.Material; list: Mover[] }>();
    const add = (key: string, geo: () => THREE.BufferGeometry, o: MachineSpec, a: Anchor, k: number, body: RAPIER.RigidBody | null, m: THREE.Material = mat) => {
      let e = pending.get(key);
      if (!e) pending.set(key, (e = { geo, mat: m, list: [] }));
      const mv = { o, a, k, body, idx: e.list.length } as Mover;
      e.list.push(mv); this.movers.push(mv);
    };
    const statics: THREE.BufferGeometry[] = [], deckStatics: THREE.BufferGeometry[] = [];
    const fix = (g: THREE.BufferGeometry, a: Anchor, x = 0, y = 0, z = 0, yaw = 0, to = statics, pitch = 0) => {
      _p.copy(a.pos).addScaledVector(a.right, x).addScaledVector(a.up, y).addScaledVector(a.fwd, z);
      _q.copy(a.q).multiply(_qr.setFromAxisAngle(Y, yaw)); if (pitch) _q.multiply(_qr.setFromAxisAngle(X, pitch));
      to.push(g.applyMatrix4(_m.compose(_p, _q, _s)));
    };
    const kin = () => { const b = World.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()); this.bodies.push(b); return b; };
    const still = (a: Anchor) => { const b = World.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(a.pos.x, a.pos.y, a.pos.z).setRotation({ x: a.q.x, y: a.q.y, z: a.q.z, w: a.q.w })); this.bodies.push(b); return b; };
    const col = (d: RAPIER.ColliderDesc, b: RAPIER.RigidBody, g = OBST, fr = 0.4) => World.createCollider(d.setCollisionGroups(g).setFriction(fr).setRestitution(0.05), b);
    const alongZ = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
    const lampM: THREE.Matrix4[] = [];
    const lamp = (o: MachineSpec, a: Anchor, k: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
      _p.copy(a.pos).addScaledVector(a.right, x).addScaledVector(a.up, y).addScaledVector(a.fwd, z);
      lampM.push(new THREE.Matrix4().compose(_p, a.q, new THREE.Vector3(w, h, d))); this.lamps.push({ o, k });
    };
    const posts = (a: Anchor, W: number, h: number, d: number) => { const b = still(a); for (const s of [-1, 1]) col(RAPIER.ColliderDesc.cuboid(0.4, h / 2, d / 2).setTranslation(s * (W / 2 + OUT), h / 2, 0), b); };

    let no = 0;
    for (const o of this.specs) {
      const a = this.anchor(o.frame), W = o.width, n = no++;
      if (!isDeck(o.kind) && !isFan(o.kind)) this.heavy.push({ o, a, near: Infinity, passed: false, touch: false });
      switch (o.kind) {
        case 'slider': {
          const S = M.slider, H = S.h + 0.9, w = sliderHalf(o) * 2, body = kin();
          col(RAPIER.ColliderDesc.cuboid(w / 2, S.h / 2, S.t / 2).setTranslation(0, S.h / 2 + 0.12, 0), body);
          posts(a, W, H, 0.5);
          fix(V.portalGeo(W, H, 'slider'), a, 0, 0, 0);
          add(`slider${w.toFixed(1)}${n % 2}`, () => V.sliderPanelGeo(w, H, n % 2 ? V.C.blue : V.C.orange), o, a, 0, body);
          add('sliderSign', V.sliderSignGeo, o, a, 1, null);
          for (const s of [-1, 1]) lamp(o, a, s, s * W / 4, H + 0.42, 0, W / 2 - 0.5, 0.2, 0.34);
          break;
        }
        case 'gate': {
          const G = M.gate, H = G.h + 1.1, w = gateLeaf(o);
          posts(a, W, H, 1.6);
          fix(V.portalGeo(W, H, 'gate'), a);
          for (const s of [-1, 1]) {
            for (const leaf of [1, 2]) {                               // two leaves a side, one sliding behind the other
              const body = kin();
              col(RAPIER.ColliderDesc.cuboid(w / 2, G.h / 2, G.t / 2).setTranslation(w / 2, G.h / 2 + 0.1, 0), body);
              add(`door${w.toFixed(1)}_${leaf}`, () => V.doorGeo(w, leaf === 1), o, a, s * leaf, body);
            }
          }
          // the countdown on the beam: five lamps go out one by one until the doors shut
          for (let i = 0; i < 5; i++) lamp(o, a, i, (i - 2) * W * 0.145, H + 0.78, 0, W * 0.115, 0.42, 1.2);
          break;
        }
        case 'hammers': {
          const H = M.hammers, top = H.pivotY;
          posts(a, W, top, 0.5);
          fix(V.portalGeo(W, top + 0.35, 'hammers'), a);
          for (const s of [-1, 1]) {
            const body = kin();
            col(RAPIER.ColliderDesc.cylinder(H.headHalf, H.headR).setTranslation(0, -H.arm, 0).setRotation(alongZ), body);
            add('hammer' + s, () => V.hammerGeo(s > 0 ? V.C.orange : V.C.blue), o, a, s, body);
          }
          lamp(o, a, 0, 0, top + 0.95, 0, W * 0.4, 0.16, 0.3);
          break;
        }
        case 'crossbar': {
          const L = crossbarReach(o), px = crossbarPost(o), body = kin();
          col(RAPIER.ColliderDesc.capsule(L - 0.2, M.crossbar.armR).setTranslation(0, M.crossbar.armY, 0).setRotation(alongZ), body);
          col(RAPIER.ColliderDesc.cylinder(1.6, 0.55).setTranslation(-px, 1.6, 0), still(a));
          fix(V.towerGeo(), a, px);
          fix(new THREE.BoxGeometry(1.6, 0.3, 1.1).toNonIndexed(), a, px - o.side * 1.1, -0.45, 0, 0, statics); V.paint(statics[statics.length - 1], V.C.steel);
          add(`arms${L.toFixed(1)}`, () => V.armsGeo(L), o, a, 0, body);
          for (const y of [1.98, 3.42]) lamp(o, a, 2, px, y, 0, 0.98, 0.12, 0.98);
          break;
        }
        case 'pillar': {
          const P = M.pillar, body = kin();
          col(RAPIER.ColliderDesc.cuboid(P.half, P.h / 2, P.half).setTranslation(0, P.h / 2, 0), body);
          fix(V.socketGeo(), a, o.x);
          const c = [V.C.blue, V.C.purple, V.C.green][n % 3];
          add('pillar' + (n % 3), () => V.pillarGeo(c), o, a, 0, body);
          for (const s of [-1, 1]) lamp(o, a, 0, o.x + s * (P.half + 0.24), 0.05, 0, 0.14, 0.05, 1.3);
          break;
        }
        case 'drum': {
          const D = M.drum, body = kin();
          col(RAPIER.ColliderDesc.cylinder(D.half, D.r).setRotation(alongZ), body);
          fix(V.railsGeo(W), a, o.x);
          add('drum', V.drumGeo, o, a, 0, body);
          add('cradle', V.cradleGeo, o, a, 1, null);
          for (const s of [-1, 1]) for (const z of [-1, 1]) lamp(o, a, s * 3, s * (W / 2 + 0.55), 0.8, z * (D.half + 0.26), 0.26, 0.14, 0.5);
          break;
        }
        case 'ball': {
          const body = kin();
          col(RAPIER.ColliderDesc.ball(M.ball.r), body, SOFT);
          add('ball', V.ballGeo, o, a, 0, body);
          for (const x of [-1, 0, 1]) fix(V.bounceMarkGeo(), a, o.x + x * (W / 2 - 0.4 - (x ? 0.75 : 0)));
          this.balls.push({ o, a, cool: 0 });
          break;
        }
        case 'sidefan': {
          const F = M.sidefan, hub = F.r * 0.9 + 0.3, px = o.side * (W / 2 + F.r * 0.55 + OUT);
          // the ring's axis (+z) turned to blow across the road, away from its own side
          fix(V.fanStandGeo(F.r, hub), a, px, 0, 0, o.side * Math.PI / 2);
          fix(V.fanRingGeo(F.r), a, px, hub, 0, o.side * Math.PI / 2);
          add('blades' + F.r, () => V.fanBladesGeo(F.r), o, a, 0, null);
          lamp(o, a, 4, px, hub + F.r + 0.62, 0, 0.5, 0.2, 1.4);
          this.fans.push({ o, a, first: this.fans.length * STREAKS });
          break;
        }
        case 'bouncer': {
          const len = M.bouncer.len;
          fix(V.bouncerFrameGeo(W, len), a, o.x);
          add(`mat${W.toFixed(1)}`, () => V.bouncerMatGeo(W, len), o, a, 0, null);
          for (const s of [-1, 1]) lamp(o, a, 6, o.x + s * (W / 2 + 0.1), 0.12, 0, 0.16, 0.12, len - 0.5);
          this.bouncers.push({ o, a, hit: -9 });
          break;
        }
        case 'liftfan': {
          const F = M.liftfan;
          // a row of fans under the whole gap, so it is clear what carries the bike
          const L = o.len ?? 24, nf = Math.max(1, Math.round(L / F.every));
          for (let i = 0; i < nf; i++) {
            const z = L * ((i + 0.5) / nf - 0.5);
            fix(V.fanRingGeo(F.r), a, 0, -5, z, 0, statics, -Math.PI / 2);
            add('blades' + F.r, () => V.fanBladesGeo(F.r), o, a, z, null);
            for (const s of [-1, 1]) lamp(o, a, 4, s * (F.r + 0.5), -4.3, z, 0.3, 0.3, 2.2);
          }
          this.fans.push({ o, a, first: this.fans.length * STREAKS });
          break;
        }
        case 'rocker':
        case 'tilter': {
          const len = o.len ?? 20, body = kin();
          col(this.deckCollider(W, len), body, ROADL, 0.9);
          add(`deck${W.toFixed(1)}x${len.toFixed(1)}`, () => deckGeo(W, len, this.look, 'deck'), o, a, 0, body, deckMat);
          if (o.kind === 'rocker') for (const z of [-len / 2 + 0.6, len / 2 - 0.6]) fix(V.bearingGeo(W, look.a, look.b), a, 0, 0, z);
          else { fix(V.tilterBaseGeo(W, len), a); for (const s of [-1, 1]) for (const z of [-len * 0.36, 0, len * 0.36]) lamp(o, a, 5 * s, s * (W / 2 + OUT), 0.12, z, 0.34, 0.3, 2.4); }
          break;
        }
        case 'tile': {
          const len = o.len ?? 6, body = kin();
          col(RAPIER.ColliderDesc.cuboid(W / 2 - 0.1, 0.35, len / 2 - 0.1).setTranslation(0, -0.33, 0), body, ROADL, 0.9);
          add(`tile${W.toFixed(1)}x${len.toFixed(1)}`, () => deckGeo(W, len, this.look, 'tile'), o, a, 0, body, deckMat);
          break;
        }
      }
    }
    // the edges of a tile field: solid kerbs with the level's blocks, one pair per row
    const rows = new Map<number, { o: MachineSpec; half: number }>();
    for (const o of this.specs) if (o.kind === 'tile') { const r = rows.get(o.frame), half = Math.abs(o.x) + o.width / 2; if (!r || half > r.half) rows.set(o.frame, { o, half }); }
    for (const { o, half } of rows.values()) {
      const a = this.anchor(o.frame), len = o.len ?? 6, b = still(a);
      fix(deckGeo(half * 2, len, this.look, 'rails'), a, 0, 0, 0, 0, deckStatics);
      for (const s of [-1, 1]) col(RAPIER.ColliderDesc.cuboid(0.72, 0.4, len / 2).setTranslation(s * (half + 0.86), -0.1, 0).setRotation({ x: 0, y: 0, z: Math.sin(s * 0.16), w: Math.cos(0.16) }), b, ROADL, 0.6);
    }

    for (const [key, e] of pending) {
      const g = e.geo(), im = new THREE.InstancedMesh(g, e.mat, e.list.length);
      im.name = 'machine_' + key; im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
      useVariantDepth(im);
      for (const mv of e.list) mv.im = im;
      if (key.startsWith('tile')) for (let i = 0; i < e.list.length; i++) im.setColorAt(i, WHITE);
      this.group.add(im);
      this.triangles += (g.getAttribute('position').count / 3) * e.list.length;
    }
    const merged = (list: THREE.BufferGeometry[], m: THREE.Material, name: string) => {
      if (!list.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, m);
      mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; useVariantDepth(mesh);
      this.group.add(mesh); this.triangles += mesh.geometry.getAttribute('position').count / 3;
    };
    merged(statics, mat, 'machine_static'); merged(deckStatics, deckMat, 'machine_deck_static');
    if (lampM.length) {
      const im = new THREE.InstancedMesh(V.bevelBox(1, 1, 1, 0.12), V.glowMaterial(), lampM.length);
      im.name = 'machine_lamps'; lampM.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, GLOW.off); });
      im.computeBoundingSphere(); this.lampMesh = im; this.group.add(im);
    }
    if (this.fans.length) {
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 2.6), V.airMaterial(), this.fans.length * STREAKS);
      im.name = 'machine_air'; im.frustumCulled = false; im.renderOrder = 3; this.airMesh = im; this.group.add(im);
    }
    this.setKinematic(0, true);
    this.render(0);
  }

  private anchor(i: number): Anchor {
    const f = this.frames[i];
    const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_l.copy(f.right).negate(), f.up, f.fwd));
    return { pos: f.pos.clone(), q, right: f.right.clone(), up: f.up.clone(), fwd: f.fwd.clone(), s: f.s };
  }

  /** Deck collider: riding surface with the same raised edges as the road. */
  private deckCollider(W: number, len: number): RAPIER.ColliderDesc {
    const row: [number, number][] = [];
    for (const s of [-1, 1]) for (const t of s < 0 ? [1, 0.75, 0.5, 0.25, 0] : [0, 0.25, 0.5, 0.75, 1]) row.push([s * (W / 2 + 1.3 * t), 0.45 * t * t]);
    const pos: number[] = [], idx: number[] = [], n = row.length, nz = Math.ceil(len / 2);
    for (let k = 0; k <= nz; k++) for (const [x, y] of row) pos.push(x, y, -len / 2 + (len * k) / nz);
    for (let k = 0; k < nz; k++) for (let i = 0; i < n - 1; i++) { const a = k * n + i, b = a + n; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    return RAPIER.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx));
  }

  /** World pose of a mover at clock t → _p, _q. */
  private pose(m: Mover, t: number): void {
    const o = m.o, a = m.a;
    let x = 0, y = 0, z = 0;
    _qr.identity();
    switch (o.kind) {
      case 'slider': x = sliderX(o, t); if (m.k === 1) { y = 1.75; if (sliderAt(o, t) > 0) _qr.setFromAxisAngle(Z, 0); else _qr.setFromAxisAngle(Z, Math.PI); } break;
      case 'gate': {
        const outer = Math.abs(m.k) === 2;
        x = Math.sign(m.k) * (outer ? gateOuter(o, t) : gateHalfGap(o, t)); if (outer) z = M.gate.t + 0.06;
        if (m.k > 0) _qr.setFromAxisAngle(Y, Math.PI);
        break;
      }
      case 'bouncer': { x = o.x; const h = t - this.hitOf(o); y = h >= 0 && h < 1.2 ? 0.34 * Math.exp(-4 * h) * Math.sin(h * 26 + 0.4) : 0; break; }
      case 'hammers': x = m.k * hammersPivot(o); y = M.hammers.pivotY; _qr.setFromAxisAngle(Z, -m.k * hammersAngle(o, t)); break;
      case 'crossbar': x = crossbarPost(o); _qr.setFromAxisAngle(Y, -crossbarAngle(o, t)); break;
      case 'pillar': x = o.x; y = -(M.pillar.h + 0.12) * (1 - pillarUp(o, t)); break;
      case 'drum': x = drumX(o, t); y = M.drum.r + 0.03; if (m.k === 0) _qr.setFromAxisAngle(Z, x / M.drum.r); break;
      case 'ball': ballAt(o, t, _b); x = _b[0]; y = _b[1]; _qr.setFromAxisAngle(Z, x / M.ball.r); break;
      case 'sidefan': x = o.side * (o.width / 2 + M.sidefan.r * 0.55 + OUT); y = M.sidefan.r * 0.9 + 0.3; _qr.setFromAxisAngle(Y, o.side * Math.PI / 2); break;
      case 'liftfan': y = -5; z = m.k; _qr.setFromAxisAngle(X, -Math.PI / 2); break;
      case 'rocker': case 'tilter': _qr.setFromAxisAngle(Z, deckRoll(o, t)); break;
      case 'tile': x = o.x; y = -tileDrop(o, t); if (tileWarn(o, t)) { x += 0.04 * Math.sin(t * 61); y += 0.02 * Math.sin(t * 47); } break;
    }
    _p.copy(a.pos).addScaledVector(a.right, x).addScaledVector(a.up, y).addScaledVector(a.fwd, z);
    _q.copy(a.q).multiply(_qr);
    if (o.kind === 'sidefan' || o.kind === 'liftfan') _q.multiply(_qr.setFromAxisAngle(Z, t * 9));
  }

  private hitOf(o: MachineSpec): number { for (const b of this.bouncers) if (b.o === o) return b.hit; return -9; }

  private setKinematic(t: number, teleport = false): void {
    for (const m of this.movers) {
      if (!m.body) continue;
      this.pose(m, t);
      _t.x = _p.x; _t.y = _p.y; _t.z = _p.z; _r.x = _q.x; _r.y = _q.y; _r.z = _q.z; _r.w = _q.w;
      if (teleport) { m.body.setTranslation(_t, true); m.body.setRotation(_r, true); } else { m.body.setNextKinematicTranslation(_t); m.body.setNextKinematicRotation(_r); }
    }
  }

  /** Before the physics step: clock, bodies, wind. */
  preStep(dt: number, bike: BikeController | null): void {
    this.clock += dt;
    this.setKinematic(this.clock);
    if (bike && bike.mode !== 'crashed') for (const f of this.fans) this.blow(f, bike, dt);
  }

  private blow(f: Fan, bike: BikeController, dt: number): void {
    const { o, a } = f, P = bike.currPos, k = fanPower(o, this.clock);
    if (k <= 0) return;
    _v.subVectors(P, a.pos);
    const z = _v.dot(a.fwd), x = _v.dot(a.right), y = _v.dot(a.up);
    if (o.kind === 'liftfan') {
      // over the gap: the fall is caught and turned into a steady climb, whatever speed the bike came with
      if (bike.mode !== 'air' || Math.abs(z) > (o.len ?? 24) / 2 || Math.abs(x) > o.width / 2 + 2 || y < -9 || y > 7) return;
      const settle = 1 - 0.7 * Math.max(0, Math.min(1, (z / (o.len ?? 24) - 0.1) / 0.3));   // level again before the landing
      const v = bike.body.linvel(), want = (M.liftfan.rise * k + o.size) * settle, dv = Math.max(-0.1, Math.min(0.75, (want - v.y) * 0.09 + 0.26));
      // the stream is strongest in the middle: it gathers the bike in
      const side = -0.035 * x - 0.05 * (v.x * a.right.x + v.z * a.right.z);
      bike.body.setLinvel({ x: v.x + a.right.x * side, y: v.y + dv, z: v.z + a.right.z * side }, true);
      return;
    }
    const F = M.sidefan;
    if (Math.abs(z) > F.zone || Math.abs(x) > o.width / 2 + 1.5 || y > 6 || y < -2) return;
    // the tyres would cancel a sideways force completely: the gust shifts the bike instead, so the rider has to lean against it
    const push = -o.side * (F.push + o.size) * k * (1 - (z / F.zone) ** 2) * dt, p = bike.body.translation();
    bike.body.setTranslation({ x: p.x + a.right.x * push, y: p.y + a.right.y * push, z: p.z + a.right.z * push }, true);
  }

  postStep(bike: BikeController, crashed: boolean): void {
    const P = bike.currPos, Q = bike.currQuat, speed = bike.velocity.length();
    this.nearest = Infinity; this.hardHit = false;
    _d.set(0, 0, 0.75).applyQuaternion(Q);
    _l.set(0, 0.55, 0).applyQuaternion(Q).add(P);
    for (const h of this.heavy) {
      const a = h.a, dx = P.x - a.pos.x, dy = P.y - a.pos.y, dz = P.z - a.pos.z, along = dx * a.fwd.x + dy * a.fwd.y + dz * a.fwd.z;
      if (along < -14 || along > 14 || dx * dx + dy * dy + dz * dz > 900) {
        h.touch = false;
        if (h.near < Infinity && !h.passed && along > 0) this.finishPass(h, speed, crashed);
        if (along < -14) h.passed = false;
        continue;
      }
      const n = capsules(h.o, this.clock, caps, 0);
      let best = Infinity;
      for (let c = 0; c < n; c++) {
        const k = c * 7, R = a.right, U = a.up, F = a.fwd;
        const g = (i: number, ax: 'x' | 'y' | 'z') => a.pos[ax] + R[ax] * caps[k + i] + U[ax] * caps[k + i + 1] + F[ax] * caps[k + i + 2];
        const d2 = segSegDist2(_l.x - _d.x, _l.y - _d.y, _l.z - _d.z, _l.x + _d.x, _l.y + _d.y, _l.z + _d.z, g(0, 'x'), g(0, 'y'), g(0, 'z'), g(3, 'x'), g(3, 'y'), g(3, 'z'));
        best = Math.min(best, Math.sqrt(d2) - caps[k + 6] - 0.42);
      }
      const ball = h.o.kind === 'ball';
      if (!ball) this.nearest = Math.min(this.nearest, best);   // a ball is no crash machine: bump() decides
      const touch = best < 0.08;
      if (touch && !h.touch && !ball) this.sound(h.o, speed, P);
      h.touch = touch;
      if (crashed) { h.near = Infinity; h.passed = true; continue; }
      if (!h.passed) h.near = Math.min(h.near, best);
      if (along > 3 && !h.passed && h.near < Infinity) this.finishPass(h, speed, crashed);
    }
    if (!crashed) for (const b of this.balls) this.bump(b, bike, speed);
    if (!crashed && bike.mode === 'ground') for (const b of this.bouncers) this.bounce(b, bike);
  }

  /** Trampoline: both wheels on the mat → thrown up along the mat's normal; the speed along the road stays. */
  private bounce(b: { o: MachineSpec; a: Anchor; hit: number }, bike: BikeController): void {
    if (this.clock - b.hit < 1) return;
    const { o, a } = b;
    _v.subVectors(bike.currPos, a.pos);
    if (Math.abs(_v.dot(a.fwd)) > M.bouncer.len / 2 || Math.abs(_v.dot(a.right) - o.x) > o.width / 2 || Math.abs(_v.dot(a.up)) > 1) return;
    b.hit = this.clock;
    const lv = bike.body.linvel(), add = M.bouncer.v + o.size - (lv.x * a.up.x + lv.y * a.up.y + lv.z * a.up.z);
    const side = -0.7 * (lv.x * a.right.x + lv.y * a.right.y + lv.z * a.right.z);           // and straight on, not sideways
    bike.body.setLinvel({ x: lv.x + a.up.x * add + a.right.x * side, y: lv.y + a.up.y * add + a.right.y * side, z: lv.z + a.up.z * add + a.right.z * side }, true);
    this.onBounce?.();
  }

  /** Ball against bike: pushed away along the line between them; a hard square hit counts as a crash. */
  private bump(b: { o: MachineSpec; a: Anchor; cool: number }, bike: BikeController, speed: number): void {
    b.cool -= FIXED_DT;
    const a = b.a, r = M.ball.r;
    ballAt(b.o, this.clock, _b);
    _c.copy(a.pos).addScaledVector(a.right, _b[0]).addScaledVector(a.up, _b[1]);
    _v.subVectors(_c, _l);
    const u = Math.max(-1, Math.min(1, _v.dot(_d) / 0.5625));
    _v.addScaledVector(_d, -u);                                    // nearest point of the bike → ball
    const d = _v.length();
    if (d > r + 0.45 || b.cool > 0) return;
    _v.multiplyScalar(-1 / Math.max(0.01, d));                      // ball → bike
    const x0 = _b[0], y0 = _b[1];
    ballAt(b.o, this.clock - FIXED_DT, _b);
    _w.copy(bike.velocity).addScaledVector(a.right, -(x0 - _b[0]) / FIXED_DT).addScaledVector(a.up, -(y0 - _b[1]) / FIXED_DT);
    const closing = -_w.dot(_v);
    b.cool = 0.45;
    this.sound(b.o, Math.max(4, closing), _c);
    // hard = the bike rode into it: a ball that drops on a slow bike only knocks it aside
    const ridden = -bike.velocity.dot(_v), hit = ridden + 0.25 * Math.max(0, closing - ridden);
    if (hit > BALL.hard) { this.hardHit = true; return; }
    const push = Math.max(BALL.min, Math.min(BALL.max, closing * BALL.push + BALL.min));
    _v.addScaledVector(a.fwd, -_v.dot(a.fwd) * 0.7);                // mostly sideways: a bump costs the line, not the speed
    const lv = bike.body.linvel();
    bike.body.setLinvel({ x: lv.x + _v.x * push, y: lv.y + Math.max(0, Math.min(1.2, _v.y * push)), z: lv.z + _v.z * push }, true);
    // (the tyres would swallow a sideways kick in a few steps: move the bike clear of the ball as well)
    const p = bike.body.translation(), out = r + 0.47 - d;
    bike.body.setTranslation({ x: p.x + _v.x * out, y: p.y, z: p.z + _v.z * out }, true);
    void speed;
  }

  private sound(o: MachineSpec, speed: number, at: THREE.Vector3): void {
    if (!this.onSound) return;
    const e = this.se; e.kind = o.kind; e.speed = speed; e.x = at.x; e.y = at.y; e.z = at.z;
    this.onSound(e);
  }

  private finishPass(h: Heavy, speed: number, crashed: boolean): void {
    h.passed = true;
    const c = h.near; h.near = Infinity;
    if (!crashed && c > 0.02 && c < NEAR_MISS.clearance && speed > NEAR_MISS.minSpeed) this.onNearMiss?.(c);
  }

  touching(margin = 0.06): boolean { return this.nearest < margin; }

  private lampColor(l: Lamp, t: number, fast: boolean): THREE.Color {
    const o = l.o;
    switch (o.kind) {
      case 'slider': return sliderWarn(o, t) ? (fast ? GLOW.warn : GLOW.off) : Math.sign(sliderAt(o, t)) === l.k ? GLOW.stop : GLOW.go;
      case 'gate': { const n = gateLamps(o, t); return !n ? GLOW.stop : 4 - l.k >= n ? GLOW.off : gateWarn(o, t) ? (fast ? GLOW.warn : GLOW.off) : GLOW.go; }
      case 'pillar': return pillarWarn(o, t) ? (fast ? GLOW.stop : GLOW.off) : GLOW.go;
      case 'drum': return Math.sign(drumX(o, t) - o.x) === Math.sign(l.k) ? GLOW.stop : GLOW.go;
      case 'sidefan': case 'liftfan': return fanPower(o, t) > 0.05 ? GLOW.idle : GLOW.off;
      case 'tilter': { const w = deckWarn(o, t); return w === 0 ? GLOW.go : Math.sign(l.k) === w ? (fast ? GLOW.stop : GLOW.off) : GLOW.off; }
      default: return GLOW.idle;
    }
  }

  /** Per render frame, at the interpolated clock. */
  render(alphaBack: number): void {
    const t = this.clock - alphaBack, fast = (t * 6) % 1 < 0.5;
    for (const m of this.movers) {
      this.pose(m, t);
      m.im.setMatrixAt(m.idx, _m.compose(_p, _q, _s));
      m.im.instanceMatrix.needsUpdate = true;
      if (m.o.kind === 'tile') { m.im.setColorAt(m.idx, tileWarn(m.o, t) && fast ? TILE_WARN : WHITE); m.im.instanceColor!.needsUpdate = true; }
    }
    if (this.lampMesh) {
      // (lamps change a few times per second: the colours are uploaded only then)
      let sig = 7;
      for (let i = 0; i < this.lamps.length; i++) { const c = this.lampColor(this.lamps[i], t, fast); this.lampMesh.setColorAt(i, c); sig = (sig * 31 + ((c.r * 97 + c.g * 193) | 0)) | 0; }
      if (sig !== this.wasOn) { this.wasOn = sig; this.lampMesh.instanceColor!.needsUpdate = true; }
    }
    if (this.airMesh) {
      for (const f of this.fans) {
        const { o, a } = f, k = fanPower(o, t), lift = o.kind === 'liftfan';
        for (let i = 0; i < STREAKS; i++) {
          const h1 = (i * 0.618) % 1, h2 = (i * 0.754 + 0.31) % 1, u = (t * (lift ? 0.9 : 1.5) + (i * 0.37)) % 1, len = Math.max(0.001, k * Math.sin(u * Math.PI));
          if (lift) {
            _p.copy(a.pos).addScaledVector(a.right, (h1 - 0.5) * 6).addScaledVector(a.fwd, (h2 - 0.5) * (o.len ?? 24) * 0.8).addScaledVector(a.up, -5 + u * 10);
            _q.copy(a.q); _s.set(0.9, 1.2 * len, 1);
          } else {
            const span = o.width + 5;
            _p.copy(a.pos).addScaledVector(a.right, o.side * (o.width / 2 + 2.6 - u * span)).addScaledVector(a.up, 0.5 + h1 * 3.6).addScaledVector(a.fwd, (h2 - 0.5) * 5);
            _q.copy(a.q).multiply(_qr.setFromAxisAngle(Z, Math.PI / 2)); _s.set(1, len, 1);
          }
          this.airMesh.setMatrixAt(f.first + i, _m.compose(_p, _q, _s));
        }
      }
      _s.set(1, 1, 1);
      this.airMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Restart: clock back to 0. A respawn keeps the clock running. */
  reset(restart: boolean): void {
    if (restart) this.clock = 0;
    for (const h of this.heavy) { h.near = Infinity; h.passed = false; h.touch = false; }
    for (const b of this.balls) b.cool = 0;
    for (const b of this.bouncers) b.hit = -9;
    this.setKinematic(this.clock, true);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); });
    for (const b of this.bodies) this.physics.world.removeRigidBody(b);
    this.bodies.length = 0;
  }
}
