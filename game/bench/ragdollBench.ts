/**
 * Dev-only benchmark (Milestone 2): the rider ragdoll in Rapier (the game's own Ragdoll class) vs cannon-es (a port of
 * the rider test page's cone-twist + hinge build). Both read the same rd_* data. N riders are thrown at 25 m/s into a
 * floor with steps; 360 steps at 60 Hz. Reports physics ms per step (mean / p95) and the worst joint separation.
 * Open /bench/ragdoll.html on the dev server; scripts/bench.mjs runs it headless with CPU throttling.
 */
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import riderUrl from '@assets/export/rider_female_01.glb?url';
import helmetUrl from '@assets/export/helmet_retro_01.glb?url';
import { PhysicsWorld, RAPIER, Layer, groups } from '../src/physics/world';
import { RiderRig } from '../src/rider/RiderRig';
import { Ragdoll } from '../src/rider/Ragdoll';
import { wpos, wquat } from '../src/rider/boneMath';

const STEPS = 360, DT = 1 / 60;
const STEPS_Z = [8, 14, 20, 26];
const out = document.getElementById('out')!;
const lines: string[] = [];
const log = (s: string) => { lines.push(s); out.textContent = lines.join('\n'); };

interface Result { engine: string; riders: number; meanMs: number; p95Ms: number; worstJointCm: number; }

function stats(t: number[]) {
  const s = [...t].sort((a, b) => a - b);
  return { mean: t.reduce((a, b) => a + b, 0) / t.length, p95: s[Math.floor(s.length * 0.95)] };
}

async function load() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const [r, h] = await Promise.all([loader.loadAsync(riderUrl), loader.loadAsync(helmetUrl)]);
  return { r, h };
}

function placeRig(rig: RiderRig, x: number) {
  rig.root.position.set(x, 0.3, 0);
  rig.root.quaternion.identity();
  rig.applyPose(); // ride_sit, updates matrices
}

// ---------------------------------------------------------------- Rapier (game code)
async function runRapier(rig: RiderRig, riders: number, sub = 1): Promise<Result> {
  const physics = await PhysicsWorld.create();
  const W = physics.world;
  W.timestep = DT / sub;
  const ground = groups(Layer.TRACK, 0xffff);
  W.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 120).setTranslation(0, -0.5, 40).setCollisionGroups(ground));
  for (const z of STEPS_Z) W.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.4, 1).setTranslation(0, 0.4, z).setCollisionGroups(ground));
  const dolls: Ragdoll[] = [];
  for (let i = 0; i < riders; i++) {
    const d = new Ragdoll(physics, rig);
    placeRig(rig, i * 2.5);
    d.start(new THREE.Vector3(0, -2, 25), new THREE.Vector3(3, 0, 0), new THREE.Vector3(i * 2.5, 1, 0));
    dolls.push(d);
  }
  const times: number[] = [];
  let worst = 0;
  const idx = (b: THREE.Bone) => rig.boneList.indexOf(b);
  const a = new THREE.Vector3();
  for (let s = 0; s < STEPS; s++) {
    for (const d of dolls) d.preStep();
    const t0 = performance.now();
    for (let k = 0; k < sub; k++) W.step();
    times.push(performance.now() - t0);
    for (const d of dolls) {
      d.postStep(DT);
      for (const rb of d.list) {
        if (!rb.parent) continue;
        a.copy(rig.restPos[idx(rb.bone)]).applyQuaternion(rb.parent.currQ).add(rb.parent.currP);
        worst = Math.max(worst, a.distanceTo(rb.currP));
      }
    }
  }
  W.free();
  const st = stats(times);
  return { engine: `rapier @${60 * sub} Hz`, riders, meanMs: st.mean, p95Ms: st.p95, worstJointCm: worst * 100 };
}

// ---------------------------------------------------------------- cannon-es (test page port)
const GR = 2, GW = 1;
function eulerMid(lim: { x: number[]; y: number[]; z: number[]; order?: string }) {
  const m = (r: number[]) => THREE.MathUtils.degToRad((r[0] + r[1]) / 2);
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(m(lim.x), m(lim.y), m(lim.z), (lim.order ?? 'XYZ') as THREE.EulerOrder));
}
const half = (lim: Record<string, number[]>, k: string) => THREE.MathUtils.degToRad((lim[k][1] - lim[k][0]) / 2);

function buildCannon(world: CANNON.World, rig: RiderRig, vel: THREE.Vector3) {
  rig.root.updateMatrixWorld(true);
  const bodies: Record<string, { body: CANNON.Body; ctr: THREE.Vector3 }> = {};
  const rag = rig.boneList.filter((b) => b.userData.rd_ragdoll);
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const b of rag) {
    const u = b.userData;
    wpos(b, p); wquat(b, q);
    const ctr = new THREE.Vector3().fromArray(u.rd_center ?? [0, 0, 0]);
    const pos = ctr.clone().applyQuaternion(q).add(p);
    const body = new CANNON.Body({ mass: u.rd_mass, collisionFilterGroup: GR, collisionFilterMask: GW, linearDamping: 0.05, angularDamping: 0.35 });
    if (u.rd_shape === 'capsule') {
      const r = u.rd_radius, l = u.rd_length;
      body.addShape(new CANNON.Cylinder(r, r, l, 8));
      body.addShape(new CANNON.Sphere(r), new CANNON.Vec3(0, l / 2, 0));
      body.addShape(new CANNON.Sphere(r), new CANNON.Vec3(0, -l / 2, 0));
    } else if (u.rd_shape === 'box') {
      const e = u.rd_half_extents, r = u.rd_box_rotation ?? [1, 0, 0, 0];
      body.addShape(new CANNON.Box(new CANNON.Vec3(e[0], e[1], e[2])), new CANNON.Vec3(), new CANNON.Quaternion(r[1], r[2], r[3], r[0]));
    } else body.addShape(new CANNON.Sphere(u.rd_radius));
    body.position.set(pos.x, pos.y, pos.z);
    body.quaternion.set(q.x, q.y, q.z, q.w);
    body.velocity.set(vel.x, vel.y + 1.6, vel.z);
    world.addBody(body);
    bodies[b.name] = { body, ctr };
  }
  const pairs: { a: CANNON.Body; b: CANNON.Body; pA: CANNON.Vec3; pB: CANNON.Vec3 }[] = [];
  for (const b of rag) {
    const pb = b.parent!;
    if (!bodies[pb.name]) continue;
    const lim = JSON.parse(b.userData.rd_limits ?? '{}');
    if (lim.space === 'free_root') continue;
    const A = bodies[pb.name].body, B = bodies[b.name].body;
    wpos(b, p);
    const piv = new CANNON.Vec3(p.x, p.y, p.z);
    const pA = A.pointToLocalFrame(piv), pB = B.pointToLocalFrame(piv);
    const rq = rig.rest[rig.boneList.indexOf(b)];
    const axisA = new THREE.Vector3(0, 1, 0).applyQuaternion(rq.clone().multiply(eulerMid(lim)));
    const ang = Math.max(half(lim, 'x'), half(lim, 'z'), 0.03), tw = Math.max(half(lim, 'y'), 0.03);
    world.addConstraint(new CANNON.ConeTwistConstraint(A, B, {
      pivotA: pA, pivotB: pB, axisA: new CANNON.Vec3(axisA.x, axisA.y, axisA.z), axisB: new CANNON.Vec3(0, 1, 0),
      angle: ang, twistAngle: tw, maxForce: 1e5, collideConnected: false,
    }));
    if (half(lim, 'y') < 0.01 && half(lim, 'z') < 0.01 && half(lim, 'x') > 0.1) {
      const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(rq);
      world.addConstraint(new CANNON.HingeConstraint(A, B, { pivotA: pA, pivotB: pB, axisA: new CANNON.Vec3(ax.x, ax.y, ax.z), axisB: new CANNON.Vec3(1, 0, 0), maxForce: 1e5, collideConnected: false }));
    }
    pairs.push({ a: A, b: B, pA, pB });
  }
  return pairs;
}

function runCannon(rig: RiderRig, riders: number, substep: number): Result {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = false;
  const ground = new CANNON.Body({ mass: 0, collisionFilterGroup: GW, collisionFilterMask: GR });
  ground.addShape(new CANNON.Box(new CANNON.Vec3(40, 0.5, 120)), new CANNON.Vec3(0, -0.5, 40));
  for (const z of STEPS_Z) ground.addShape(new CANNON.Box(new CANNON.Vec3(40, 0.4, 1)), new CANNON.Vec3(0, 0.4, z));
  world.addBody(ground);
  const pairs: ReturnType<typeof buildCannon> = [];
  for (let i = 0; i < riders; i++) {
    placeRig(rig, i * 2.5);
    pairs.push(...buildCannon(world, rig, new THREE.Vector3(0, -2, 25)));
  }
  const times: number[] = [];
  let worst = 0;
  const wa = new CANNON.Vec3(), wb = new CANNON.Vec3();
  for (let s = 0; s < STEPS; s++) {
    const t0 = performance.now();
    world.step(substep, DT, 10);
    times.push(performance.now() - t0);
    for (const p of pairs) {
      p.a.pointToWorldFrame(p.pA, wa); p.b.pointToWorldFrame(p.pB, wb);
      worst = Math.max(worst, wa.distanceTo(wb));
    }
  }
  const st = stats(times);
  return { engine: `cannon-es @${Math.round(1 / substep)} Hz`, riders, meanMs: st.mean, p95Ms: st.p95, worstJointCm: worst * 100 };
}

async function main() {
  const { r, h } = await load();
  const rig = new RiderRig(r, h, 1);
  const results: Result[] = [];
  // warm-up (JIT, WASM)
  await runRapier(rig, 1); runCannon(rig, 1, 1 / 120);
  for (const n of [1, 4]) {
    results.push(await runRapier(rig, n));
    results.push(await runRapier(rig, n, 2));
    results.push(runCannon(rig, n, 1 / 120)); // what the test page used
    results.push(runCannon(rig, n, 1 / 60));
  }
  for (const x of results) {
    log(`${x.engine.padEnd(18)} riders ${x.riders}  ${x.meanMs.toFixed(3)} ms/step mean  ${x.p95Ms.toFixed(3)} p95  worst joint gap ${x.worstJointCm.toFixed(1)} cm`);
  }
  (window as unknown as { __bench: Result[] }).__bench = results;
}

main().catch((e) => log('ERROR ' + (e?.stack ?? e)));
