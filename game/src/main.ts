import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// first load: the *_lite files (256 px textures, quantised + meshopt geometry; bike and helmet show their LOD1 mesh up
// close too, scripts/optimize_glb.mjs). After gameReady the full bike and helmet (geometry + textures) and the
// rider's full textures stream in and swap in place (scene/modelStream.ts)
import bikeUrl from '@assets/export/opt/bike_1_lite.glb?url';
import riderUrl from '@assets/export/opt/rider_female_01_lite.glb?url';
import helmetUrl from '@assets/export/opt/helmet_retro_01_lite.glb?url';
import bikeFullUrl from '@assets/export/opt/bike_1_full.glb?url';
import riderTexUrl from '@assets/export/opt/rider_female_01_tex.glb?url';
import helmetFullUrl from '@assets/export/opt/helmet_retro_01_full.glb?url';
import { streamModel } from './scene/modelStream';
// idle / celebration clips: a separate file, fetched only after the first ride has started (not in the first-30-s download)
import animsUrl from '@assets/export/rider_female_01_anims.glb?url';

import { initPlatform } from './platform';
import { GameLoop } from './core/loop';
import { events } from './core/events';
import { Input } from './input';
import { PhysicsWorld } from './physics/world';
import { createTrackMaterials } from './track/materials';
import { buildTrack, type Track } from './track/TrackBuilder';
import { buildGates, type Gates } from './track/gates';
import { LEVELS, levelById, nextLevel, segmentsFor } from './levels';
import { roadGuide } from './track/roadGuide';
import type { GeneratedLevel, LevelConfig } from './track/generator';
import { Race, formatTime } from './gameplay/Race';
import { SaveStore, recordFinish, type FinishRecord, type Settings } from './gameplay/save';
import { TrackCash } from './gameplay/TrackCash';
import { Trail } from './fx/Trail';
import { RunMods } from './app/runMods';
import { RevivePrompt, REVIVE_GAS_AFTER } from './ui/revivePrompt';
import { analytics } from './debug/analytics';
import { loadReport, loadTimings, mark } from './debug/loadReport';
import * as rules from './gameplay/rewards';
import { addAdView, buyWithCoins, itemById } from './gameplay/catalog';
import { NITRO, REWARDED } from './gameplay/economyConfig';
import { payout } from './gameplay/economy';
import { nearestGoal, splitGap } from './gameplay/goals';
import { RaceUi } from './ui/raceUi';
import { BikeController, BIKE, type BikeControls } from './bike/BikeController';
import { BikeVisual } from './bike/BikeVisual';
import { ChaseCamera, type RoadView } from './camera/ChaseCamera';
import { LOOP_RELIEF } from './track/rideModel';
import { isMachine } from './obstacles/machineKinds';
import { buildScenery } from './track/scenery';
import { checkSection } from './obstacles/cleanLine';
import type { Machines as MachinesT } from './obstacles/Machines';
import { createEnvironment } from './scene/environment';
import { keepPrograms, programsReady, startCompile } from './scene/depthMaterials';
import { DebugOverlay } from './debug/overlay';
import { Progress } from './gameplay/Progress';
import { loopGuide } from './track/rideModel';
import { autopilot } from './debug/autopilot';
import { RiderRig, POSES, type BikeIKRefs } from './rider/RiderRig';
import { Ragdoll, RAGDOLL_ITERS } from './rider/Ragdoll';
import { selectPose } from './rider/poseSelect';
import { CrashDirector } from './gameplay/CrashDirector';
import { Sparks } from './fx/Sparks';
import { RIDER } from './rider/riderConfig';
import { Obstacles } from './obstacles/Obstacles';
import { Pickups } from './gameplay/Pickups';
import { Stunts, JUDGE, type StuntDef } from './gameplay/Stunts';
import { StuntUi } from './ui/stuntUi';
import { BOOST, flattenFrames } from './track/elements';
import { P } from './rider/RiderRig';
import { ObstaclePilot } from './debug/obstaclePilot';
import { FIXED_DT } from './core/loop';
import { Tutorial } from './ui/tutorial';
import { loadFonts } from './ui/fonts';
import { MenuCamera } from './camera/MenuCamera';
import type { ResultData } from './ui/screens/ResultsScreen';
import { Flow } from './app/flow';
import { QualityManager } from './app/quality';
import { Hud, ControlHints } from './ui/hud';
import { Appearance } from './rider/appearance';
import { TiltSteer } from './input/tilt';
import { RiderShow } from './app/riderShow';
import { GameAudio, type AudioFrame } from './audio/GameAudio';
import { uiSound } from './ui/screens/Screen';
import { setInputBlocked } from './input/adBlock';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const BIKE_BYTES = 208080, RIDER_BYTES = 275232, HELMET_BYTES = 60396;
const LOD_DIST = 25; // metres from the camera: rider and bike switch to LOD1
/** deck built before a level starts; the rest is built a few ms per frame while riding (TrackBuilder.buildMore) */
/** the loader's fade-out (index.html #loading transition) */
const LOADER_FADE_MS = 120;
const FIRST_TRACK_M = 600, TRACK_SLICE_MS = 4, TRACK_AHEAD_M = 250;

async function fetchWithProgress(url: string, approx: number, onProgress: (f: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = Number(res.headers.get('content-length')) || approx;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  return new Blob(parts as BlobPart[]).arrayBuffer();
}

/** lets pending downloads, decodes and a repaint of the loading line run between two pieces of boot work */
const breathe = () => new Promise<void>((r) => setTimeout(r));

mark('jsEvaluated');   // every static import parsed and run

async function boot() {
  const t0 = performance.now();
  mark('boot');
  // Bridge first: nothing loads or shows (beyond the empty loader frame) before it is initialised (Playgama required steps)
  const platform = await initPlatform();
  mark('bridgeReady');
  // a player who leaves (or switches away) before the game is ready: how far the loading got
  let loaded = false;
  const onHide = () => {
    if (loaded || document.visibilityState !== 'hidden') return;
    document.removeEventListener('visibilitychange', onHide, true);
    platform.track('load_interrupted', loadTimings());
  };
  document.addEventListener('visibilitychange', onHide, true);   // capture: before Bridge sends its last batch
  $('loading').classList.remove('pre');
  // the riding HUD is drawn once behind the loading screen: the browser compiles its own shaders for it while the models
  // download, not in the first second of the ride (0.15-0.4 s frozen on a laptop). flow.start() shows or hides it for real
  for (const id of ['hud', 'icons']) $(id).hidden = false;
  const fontsReady = loadFonts();
  // ---- audio (M6): nothing plays before the first tap; the platform owns audio on/off, pause and ads
  const audio = new GameAudio();
  audio.sys.setPlatformAudio(platform.isAudioEnabled());
  platform.onAudioEnabledChange((on) => audio.sys.setPlatformAudio(on));
  platform.onPause(() => audio.sys.setPlatformPaused(true));
  platform.onResume(() => audio.sys.setPlatformPaused(false));
  uiSound.play = (s) => audio.ui(s);

  const loadBar = $('loadBar'), loadMsg = $('loadMsg'), loadPct = $('loadPct');
  const progress = { bike: 0, rider: 0, helmet: 0, physics: 0 };
  const showProgress = () => {
    const tot = BIKE_BYTES + RIDER_BYTES + HELMET_BYTES;
    const glb = (progress.bike * BIKE_BYTES + progress.rider * RIDER_BYTES + progress.helmet * HELMET_BYTES) / tot;
    const p = glb * 0.8 + progress.physics * 0.2;
    loadBar.style.width = `${(p * 100).toFixed(0)}%`;
    loadPct.textContent = `${Math.min(99, Math.round(p * 100))}%`;
    platform.loadingProgress(p);
  };

  // ---- renderer
  const coarse = matchMedia('(pointer: coarse)').matches;
  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse || devicePixelRatio < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;   // high-key look (env reference); the fog colour is solved for this value
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  // shader error checks read back every program's status (a sync GPU stall per shader): dev builds only
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  // scene + sky first: the small sky downloads and its environment light is made while the models download
  const scene = new THREE.Scene();
  const env = createEnvironment(renderer, scene, 1024);
  const skyReady = env.preload().then(() => mark('skyReady'));

  const trail = new Trail();
  scene.add(trail.mesh);

  // ---- load physics, bike, rider and helmet in parallel
  loadMsg.textContent = 'LOADING';
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const glb = (url: string, bytes: number, key: 'bike' | 'rider' | 'helmet') =>
    fetchWithProgress(url, bytes, (f) => { progress[key] = f; showProgress(); })
      .then((buf) => { mark('downloaded:' + key); return loader.parseAsync(buf, ''); })
      .then((g) => { mark('decoded:' + key); return g; });
  const savePromise = SaveStore.load(platform);
  const assets = Promise.all([
    PhysicsWorld.create().then((p) => { mark('physicsReady'); progress.physics = 1; showProgress(); return p; }),
    glb(bikeUrl, BIKE_BYTES, 'bike'),
    glb(riderUrl, RIDER_BYTES, 'rider'),
    glb(helmetUrl, HELMET_BYTES, 'helmet'),
    savePromise,
  ]);
  assets.catch(() => {});   // awaited below, after the level is prepared; a failure is reported there

  // ---- scene: the level is prepared while the models and the physics engine download
  // ---- level: seed + config → track (rebuilt in place on level change, see loadLevel)
  const params = new URLSearchParams(location.search);
  let level: LevelConfig = levelById(params.get('level'));
  // the machines are a chunk of their own: levels without any never download it
  let machinesM: typeof import('./obstacles/Machines') | null = null, machinesP: Promise<void> | null = null;
  /** Fetched in the background after the first level is running (or right away when a level needs it). */
  const loadMachines = (): Promise<void> => (machinesP ??= import('./obstacles/Machines')
    .then((m) => { machinesM = m; })
    .catch((e) => { machinesP = null; console.warn('[ramp-rider] machines not loaded', e); }));
  let gen: GeneratedLevel | null = null;
  let track!: Track;
  let gates: Gates | null = null;
  let obstacles: Obstacles | null = null;
  let machines: MachinesT | null = null;
  let pickups: Pickups | null = null;
  let tutorial: Tutorial | null = null;
  let trackCash: TrackCash | null = null;
  const placeClouds = () => env.setLevel(track.frames.filter((_, i) => i % 4 === 0).map((f) => f.pos));
  /** the parts of a level that need no physics engine, as separate steps (the boot lets downloads run in between) */
  const levelSteps = (cfg: LevelConfig): (() => void)[] => {
    let built: ReturnType<typeof segmentsFor>;
    return [
      () => { built = segmentsFor(cfg); gen = built.gen; },
      () => {
        track = buildTrack(built.segments, mats, FIRST_TRACK_M, cfg.look);
        if (cfg.look) { const s = buildScenery(track, cfg.look, cfg.seed); if (s) { s.material = mats.concrete; track.group.add(s); } }
        scene.add(track.group);
        placeClouds();
      },
      () => {
        gates = cfg.test ? null : buildGates(track);
        obstacles = pickups = null;
        trackCash = null;
        tutorial = null;
        if (!gen) return;
        const el = gen.elements, flat = flattenFrames(built.segments);
        if (flat.frames.length !== track.frames.length) console.warn('[ramp-rider] element frames do not match the track');
        // track cash (M8): lines of bills on the straights, seeded per level
        trackCash = new TrackCash(track.frames, flat.gap, el.sections, track.finishFrame, cfg.seed, el.cash);
        trackCash.onTake = () => events.emit('cash', {});
        pickups = new Pickups(track.frames, el.rings, el.boosts);
        scene.add(trackCash.group, pickups.group);
      },
    ];
  };
  /** the rest: track colliders and obstacle bodies */
  /** The level's machines are still downloading: the countdown waits for them. */
  let machinesDue = false;
  const attachMachines = () => {
    const list = gen ? gen.elements.obstacles.filter((o) => isMachine(o.kind)) : [], cfg = level;
    machinesDue = false;
    if (!list.length || !cfg.look) return;
    if (!machinesM) {
      machinesDue = true;
      void loadMachines().then(() => { if (level === cfg && machinesDue) { if (machinesM) attachMachines(); machinesDue = false; } });
      return;
    }
    machines = new machinesM.Machines(physics, track.frames, list, cfg.look, mats.concrete);
    machines.onNearMiss = (c) => { stunts.nearMiss(c); events.emit('nearMiss', { clearance: c }); };
    machines.onSound = (e) => audio.obst?.event(e);
    machines.onBounce = () => { events.emit('bounce', {}); cam.kick(5); };
    scene.add(machines.group);
  };
  const attachLevel = (cfg: LevelConfig) => {
    machines?.dispose(); machines = null;
    track.attach(physics);
    if (gen) {
      const el = gen.elements;
      obstacles = new Obstacles(physics, track.frames, el.obstacles);
      scene.add(obstacles.group);
      if (cfg.tutorial) tutorial = new Tutorial(track, el);
      // a knocked prop scrubs a little speed: cone ≈ 1 %, crate ≈ 4 %, barrel ≈ 5 %
      obstacles.onPropHit = (m) => {
        const v = bike.body.linvel(), k = 1 - Math.min(0.08, m * 0.003);
        bike.body.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
      };
      attachMachines();
      obstacles.onNearMiss = (c) => { stunts.nearMiss(c); events.emit('nearMiss', { clearance: c }); };
    }
    audio.setObstacles(obstacles);
    audio.isFinishCheckpoint = (i) => track.finishFrame >= 0 && !!track.checkpoints[i] && track.checkpoints[i].frame >= track.finishFrame - 10;
    console.info(`[ramp-rider] level ${cfg.id} "${cfg.name}": ${track.length.toFixed(0)} m, ${track.checkpoints.length} checkpoints, ` +
      `deck built to ${Math.min(track.builtTo, track.length).toFixed(0)} m` + (gen ? `, predicted ${gen.predictedSec.toFixed(0)} s` : ''));
  };
  const cam = new ChaseCamera();
  const rv: RoadView = { k: 0, loop: false, eye: new THREE.Vector3(), up: new THREE.Vector3() }, _rd = new THREE.Vector3();
  cam.road = (back, h) => {
    const F = track.frames, f = F[prog.frame], k = track.segments[f.seg]?.camFollow ?? 0;
    if (!k || crash.crashed || bike.mode === 'air' && !f.loop) return null;
    // the bike's own place along the road (between two frames), then `back` metres behind it on the road
    _rd.copy(visual.root.position).sub(f.pos);
    const at = f.s + _rd.dot(f.fwd) - back, x = _rd.dot(f.right);
    let i = prog.frame;
    while (i > 0 && F[i].s > at) i--;
    const a = F[i], b = F[Math.min(F.length - 1, i + 1)], u = b.s > a.s ? THREE.MathUtils.clamp((at - a.s) / (b.s - a.s), 0, 1) : 0;
    rv.k = k; rv.loop = !!f.loop;
    rv.eye.copy(a.pos).lerp(b.pos, u).addScaledVector(a.up, h).addScaledVector(a.right, x);
    rv.up.copy(f.up).add(a.up).normalize();
    return rv;
  };
  await breathe();
  const mats = createTrackMaterials(maxAniso);
  for (const step of levelSteps(level)) { await breathe(); step(); }
  mark('levelPrepared');
  // sky, clouds, track and scenery: their shaders compile on the GPU side while the rest of the boot runs here.
  // (the environment map is part of every PBR shader, so it has to be there first)
  await skyReady;
  // not needed for the first view (level 1: cash from 100 m, obstacles from 500 m): compiled and added after gameReady
  const late: THREE.Object3D[] = [trail.mesh];
  if (trackCash) late.push((trackCash as TrackCash).group);
  scene.remove(...late);
  startCompile(renderer, scene, scene, cam.camera);

  const [physics, gltf, riderGltf, helmetGltf, store] = await assets;
  const tLoaded = performance.now();
  mark('assetsLoaded');
  loadMsg.textContent = 'BUILDING TRACK';
  const save = store.data;
  const bike = new BikeController(physics);
  const visual = new BikeVisual(gltf.scene, maxAniso);
  scene.add(visual.root);

  // rider on the bike: IK targets are captured once with the bike at rest (pegs in bike space, grips in fork space)
  const tRider0 = performance.now();
  const rider = new RiderRig(riderGltf, helmetGltf, maxAniso);
  visual.leanPivot.add(rider.root);
  const bikeRoot = visual.leanPivot.children[0];
  const fork = bikeRoot.getObjectByName('fork');
  if (!fork) throw new Error('bike_1.glb: fork node missing');
  const ikRefs: BikeIKRefs = { root: bikeRoot, fork };
  rider.captureIK(ikRefs);
  const ragdoll = new Ragdoll(physics, rider);
  const appearance = new Appearance(rider, visual);   // material patches: before any shader is compiled
  const tRider = performance.now() - tRider0;

  attachLevel(level);
  if (obstacles) late.push((obstacles as Obstacles).group);
  startCompile(renderer, visual.root, scene, cam.camera);   // bike and rider
  const firstTrack = track;
  const prog = new Progress(track, bike);
  // small ramps line the bike up when the rider does nothing; mega ramps and sky drops stay fully manual, except the
  // first level's mega, which a new player must survive hands-off
  bike.airAssist = () => {
    let i = prog.frame;
    while (i > 0 && track.gapFrames.has(i)) i--;
    const n = track.segments[track.frames[i].seg]?.name ?? '';
    return /^skydrop|^mega/.test(n) && !level.tutorial ? 0 : 1;
  };
  bike.flightLine = () => {
    if (!level.look || !track.gapFrames.has(prog.frame)) return 0;
    const f = track.frames[prog.frame], v = bike.velocity, along = v.x * f.fwd.x + v.z * f.fwd.z;
    if (along < 8) return 0;
    const across = v.x * f.right.x + v.z * f.right.z, lat = (bike.currPos.x - f.pos.x) * f.right.x + (bike.currPos.z - f.pos.z) * f.right.z;
    return Math.atan2(-0.35 * lat - across, along);
  };
  bike.surfaceAt = () => track.surfaceAt(prog.frame, bike.currPos);
  const steepNow = { stick: 0, relief: 0, curve: 0, guide: NaN };
  bike.steep = () => {
    const f = track.frames[prog.frame], sg = track.segments[f.seg];
    if (!sg?.stick) return null;
    steepNow.stick = sg.stick; steepNow.relief = f.loop ? LOOP_RELIEF : 0;
    steepNow.curve = f.loop && sg.loop ? sg.loop.curve(f.u) : 0;
    steepNow.guide = f.loop ? loopGuide(f, bike.currPos, bike.currQuat) : NaN;
    return steepNow;
  };

  const touchEl = $('touch');
  const input = new Input(touchEl, $('icons'));
  const debug = new DebugOverlay($('debug'));
  const loop = new GameLoop({ frame: () => input.update(), step, render });
  const crash = new CrashDirector(physics, bike, visual, rider, ragdoll, scene, loop, prog);
  const raceUi = new RaceUi();
  // ---- menus (M5): the live scene keeps rendering behind them; the bike is parked and the race clock stops
  let mode: 'ride' | 'menu' = 'menu';
  const menuCam = new MenuCamera();
  const hud = new Hud();
  const ctlHints = new ControlHints();
  let flowRef: Flow | null = null;
  const show = new RiderShow(rider, menuCam, () => (flowRef ? flowRef.equipped() : store.data.equipped), bikeRoot.getObjectByName('stand_point') ?? null, visual.leanPivot, scene);
  const showCtx = { wheelie: false, speed: 0, pegs: false, air: false };
  const fillShowCtx = () => { showCtx.wheelie = bike.wheelie; showCtx.speed = bike.speed; showCtx.pegs = rider.weights[P.ride_stand] > 0.5; showCtx.air = bike.mode === 'air'; return showCtx; };
  /** the judged landing waiting for its combo points (Stunts emits 'landing' then 'combo') */
  const landed = { pending: false, grade: 'good' as 'perfect' | 'good' | 'crash', air: 0, tricks: 0, points: 0 };
  const park = { x: 0, z: 0 }; // menu parking spot: the bike is pinned here horizontally (decks and run-outs slope)
  const parkHere = () => { park.x = bike.currPos.x; park.z = bike.currPos.z; };
  const setRideUi = (on: boolean) => { $('hud').hidden = !on; $('icons').hidden = !on; input.setTouchVisible(on); };
  const stunts = new Stunts(bike);
  const stuntUi = new StuntUi();
  // ---- M8: one run's power-ups, the cosmetic trail, the revive prompt
  const mods = new RunMods(() => store.data);
  const revive = new RevivePrompt();
  /** a revive / shield waiting for the next physics step: the safe state to put the bike back at */
  let pendingRevive: { pos: THREE.Vector3; fwd: THREE.Vector3; up: THREE.Vector3; speed: number } | null = null;
  const reviveNow = () => {
    const st = mods.lastSafe();
    crash.hold = false;
    if (!st) { prog.respawn('crash'); return; }
    pendingRevive = st;
  };
  revive.onChoice = (c) => {
    if (c === 'token') { mods.reviveToken = false; mods.revived = true; mods.markBoosted('revive'); reviveNow(); }
    else if (c === 'ad') {
      void flowRef!.watch('revive').then((ok) => {
        if (ok && crash.crashed && mode === 'ride') { mods.revived = true; mods.markBoosted('revive_ad'); reviveNow(); }
        else crash.hold = false;
      });
    } else crash.hold = false;
  };
  // shield: the crash is ignored and the bike goes back to the moment before it
  crash.absorb = () => {
    if (!mods.shield || mode !== 'ride' || race.state !== 'running') return false;
    const st = mods.lastSafe();
    if (!st) return false;
    mods.shield = false;
    mods.markBoosted('shield');
    pendingRevive = st;
    raceUi.show('SHIELD', 'go', performance.now() + 900);
    return true;
  };
  events.on('crash', () => {
    if (mode !== 'ride' || race.state !== 'running' || mods.revived || !mods.lastSafe()) return;
    const ad = platform.rewardedSupported();
    if (!mods.reviveToken && !ad) return;
    crash.hold = true;
    if (!mods.reviveToken) analytics.offer('revive');
    revive.ask(mods.reviveToken, ad, REWARDED.revivePromptSec);
  });
  crash.isPosing = () => stunts.poseW > JUDGE.poseCrashW;
  crash.obstacleTouch = () => (obstacles?.touching() ?? false) || (machines?.touching() ?? false);
  crash.squeezed = () => (obstacles?.squeezed ?? false) || (machines?.hardHit ?? false);
  crash.nearObstacle = () => Math.min(obstacles?.nearest ?? Infinity, machines?.nearest ?? Infinity) < 2.5;
  events.on('combo', (e) => {
    stuntUi.result(e.text, e.points, e.coins, e.banked, performance.now());
    if (landed.pending) {
      landed.pending = false;
      landed.points = e.points;
      if (e.banked && !crash.crashed && race.state === 'running') show.landing(landed, fillShowCtx());
    }
  });
  events.on('ring', () => stunts.ring());
  events.on('boost', () => { cam.kick(BOOST.fov); stuntUi.boost(performance.now()); });
  events.on('landing', (e) => {
    if (e.grade === 'perfect') cam.kick(3);
    landed.pending = e.grade !== 'crash'; landed.grade = e.grade; landed.air = e.air; landed.tricks = e.tricks;
  });
  let race = new Race(level, track, gates);
  const cpTotal = () => track.checkpoints.length - 1;
  let resultsShown = false;
  let backs = 0;   // respawns in this run
  events.on('checkpoint', (e) => {
    race.checkpoint(e.index);
    raceUi.setCheckpoints(e.index, cpTotal());
    // the gap to the best run (only a best run on this same track layout has a split for every checkpoint)
    const sp = save.levels[level.id]?.splits, best = sp && sp.length === cpTotal() ? sp[e.index - 1] : 0;
    if (race.state === 'running') raceUi.show(`CHECKPOINT ${e.index}/${cpTotal()}  ·  ${best > 0 ? splitGap(race.time, best) : formatTime(race.time)}`, 'split', performance.now() + 1800);
  });
  events.on('go', () => raceUi.show('GO!', 'go', performance.now() + 700));
  events.on('go', () => loadReport.go());
  let lastResult: ResultData | null = null;
  const runCoins = () => stunts.coins + (trackCash?.coins ?? 0);   // live: stunts, perfect landings and track cash
  events.on('finish', (e) => {
    // BOOSTED RUN (time-affecting power-up or revive used): counts for finishing and cash, not for medals, best times,
    // best scores or the leaderboard; a first boosted finish opens the next level like a skip
    const boosted = mods.boosted, nx = nextLevel(level);
    const wasOpen = !!save.levels[level.id] || save.skipped.includes(level.id);
    let rec: FinishRecord;
    if (boosted) {
      save.stats.finishes++;
      delete save.fails[level.id];
      if (!wasOpen) save.skipped.push(level.id);
      rec = { bestTime: false, bestScore: false, bestCoins: false, firstClear: false, prevMedalRank: 0 };
    } else rec = recordFinish(save, level.id, e.time, e.medal, stunts.score, runCoins(), race.splits);
    const medal = boosted ? null : e.medal;
    const pay = payout(save, medal, stunts.coins, trackCash?.coins ?? 0, { boosted, double: mods.double, id: level.id }, rec);
    save.stats.playSec += race.time;
    store.touch();
    store.flush();
    platform.storageFlush();
    analytics.levelDone(level.id);
    // leaderboard (GAME_DESIGN): total of the best stunt score of every level (boosted runs never change it)
    if (!boosted) platform.sendScore(Object.values(save.levels).reduce((t, r) => t + (r.score ?? 0), 0));
    const m = level.medals;
    const target = boosted ? '' : nearestGoal(e.time, medal, m, save.levels[level.id]?.best ?? e.time);
    const note = [`FINISH ${pay.finish}`, pay.medal ? `MEDAL ${pay.medal}` : '', pay.track ? `PICKUPS ${pay.track}` : '', pay.stunts ? `STUNTS ${pay.stunts}` : '',
      pay.multiplier > 1 ? 'DOUBLE CASH ×2' : ''].filter(Boolean).join(' · ');
    lastResult = {
      levelLabel: `LEVEL ${level.id} · ${level.name.toUpperCase()}`, time: e.time, newBest: rec.bestTime && !rec.firstClear, medal,
      // the last level: say so when there is nothing left (YouTube Playables: show completion)
      nextTarget: nx ? target : LEVELS.every((l) => save.levels[l.id]?.medal === 'gold') ? 'ALL LEVELS GOLD · YOU BEAT RAMP RIDER'
        : LEVELS.every((l) => save.levels[l.id] || save.skipped.includes(l.id)) ? `ALL LEVELS CLEARED${target ? ' · ' + target : ''}` : target,
      score: stunts.score, newBestScore: rec.bestScore && !rec.firstClear && stunts.score > 0, coins: pay.total, coinsNote: note,
      hasNext: !!nx, canDouble: platform.rewardedSupported(), unlockedNext: !wasOpen && !!nx, boosted,
    };
    raceUi.show('FINISH!', 'go', performance.now() + 1200);
  });
  /** Restart the current level from the start gate (Retry, and after a level load). */
  const restart = () => {
    raceUi.clear();
    resultsShown = false;
    backs = 0;
    race.reset();
    prog.checkpoint = 0;
    prog.respawn('manual', 0);
    obstacles?.reset();
    machines?.reset(true);
    pickups?.reset();
    trackCash?.reset();
    trail.clear();
    revive.close();
    crash.hold = false;
    pendingRevive = null;
    mods.resetSafe();
    stunts.reset();
    stuntUi.clear();
    tutorial?.reset();
    pilot = gen && obstacles ? new ObstaclePilot(track, gen.elements) : null;
    crash.clearGhost();
    cam.snap();
    raceUi.setCheckpoints(0, cpTotal());
    hud.setCheckpoints(track.checkpoints.slice(1).map((c) => track.frames[c.frame].s / track.length));
    raceUi.show(`${level.test ? '' : 'LEVEL ' + level.id + ' · '}${level.name}`, 'title', performance.now() + 1200);
  };
  /** Swap the track for another level (no page reload). */
  const loadLevel = (cfg: LevelConfig) => {
    keepPrograms(renderer);   // before the old level's materials go
    track.dispose(physics);
    obstacles?.dispose();
    pickups?.dispose();
    if (trackCash) { scene.remove(trackCash.group); trackCash.dispose(); }
    level = cfg;
    for (const step of levelSteps(cfg)) step();
    attachLevel(cfg);
    prog.setTrack(track);
    race = new Race(level, track, gates);
    events.emit('level', { id: cfg.id });
    restart();
  };
  let sinceLanding = 9;
  // landing absorption from the landing judge's angle: square, flat landings are softer; off-angle ones hit harder
  events.on('land', (e) => { sinceLanding = 0; rider.absorb.land(e.impact * Stunts.absorbFactor(bike.lastLandingUpDot)); });
  events.on('respawn', () => {
    rider.absorb.reset(); sparks.clear(); prevVu = NaN; accUp = 0;
    stunts.respawn();
    obstacles?.reset(Math.max(0, prog.frame - 40));
    machines?.reset(false);
    trackCash?.respawned();
    trail.clear();
  });
  // NITRO START power-up: a boost on GO (marks the run BOOSTED)
  events.on('go', () => {
    if (mode !== 'ride' || !mods.nitro) return;
    mods.nitro = false;
    mods.markBoosted('nitro');
    bike.boost(NITRO.dv, NITRO.cap);
    cam.kick(BOOST.fov);
    stuntUi.boost(performance.now());
  });
  const sparks = new Sparks();
  /** shaders of the machines and the glass road: only later levels have them, so they are compiled in a menu, never during a ride */
  let machinesWarm = false, modelsIn = false;
  const warmMachines = () => {
    modelsIn ||= loaded;
    if (machinesWarm || !modelsIn || !machinesM || mode !== 'menu') return;
    machinesWarm = true;
    startCompile(renderer, machinesM.shaderSamples(mats.concrete), scene, cam.camera);
  };
  scene.add(sparks.points);
  let scraping = false, scrapeT = 0;
  const scrapeEv = { active: false, speed: 0 };
  events.on('respawn', () => cam.snap());
  // after a few trips back to a checkpoint in one run: how to start the level over (once per run)
  events.on('respawn', (e) => {
    if (mode !== 'ride' || race.state !== 'running' || e.reason === 'revive') return;
    if (++backs === 3) raceUi.show(input.touchActive ? 'HOLD THE RESPAWN BUTTON TO RESTART' : 'HOLD R TO RESTART THE LEVEL', 'split', performance.now() + 2600);
  });

  const resize = () => {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    cam.resize(w, h);
  };
  new ResizeObserver(resize).observe(canvas);
  addEventListener('orientationchange', resize);
  resize();

  // ---- pause: user (Esc / icon → pause screen), host pause (Bridge / visibility) and ads are tracked separately
  let userPaused = false, platformPaused = false, adOpen = false;
  const applyPause = () => {
    loop.paused = userPaused || platformPaused || adOpen;
    events.emit('pause', { paused: loop.paused });
  };
  platform.onPause(() => { platformPaused = true; applyPause(); store.flush(); platform.storageFlush(); });
  platform.onResume(() => { platformPaused = false; applyPause(); });
  // any full-screen ad (loading or open): loop paused, all audio suspended, no input; all undone on close / fail / skip
  platform.onAdStateChange((open) => {
    adOpen = open;
    applyPause();
    audio.sys.setAdOpen(open);
    setInputBlocked(open, () => input.release());
    events.emit('ad', { open });
  });

  // ---- settings → quality, input
  const quality = new QualityManager(renderer, env, coarse, resize);
  quality.onTier = (t) => env.setQuality(t);
  const applySettings = (st: Settings, changed?: keyof Settings) => {
    if (!changed || changed === 'quality') quality.set(st.quality);
    input.sensitivity = st.sensitivity;
    bike.steerRateMul = Math.max(1, st.sensitivity);
    input.tilt.enable(st.tilt && TiltSteer.available());
    audio.setVolumes(st.music, st.sfx);
    cam.setMode(st.camera);
  };

  // ---- game flow: screens over the live scene
  const EXPOSURE = renderer.toneMappingExposure, DIM = EXPOSURE * 0.85;   // menus: a light dim only (bright look)
  const flow = new Flow({
    platform, store, menuCam, appearance, mods,
    rider: show,
    setTrail: (c) => trail.setColor(c),
    level: () => level,
    ride: (cfg, waitForGas) => {
      mode = 'ride';
      setRideUi(true);
      if (cfg.id !== level.id) loadLevel(cfg); else restart();
      // (auto-throttle players may never touch GAS: they keep the short countdown)
      raceUi.gasPrompt = save.stats.runs > 1;
      race.waitForGas = !!waitForGas && !(save.settings.autoThrottle && save.stats.finishes > 0);
    },
    setMode: (m) => {
      mode = m; setRideUi(m === 'ride');
      if (m === 'menu') { ctlHints.hide(); raceUi.clear(); stuntUi.clear(); revive.close(); crash.hold = false; pendingRevive = null; trail.clear(); warmMachines(); }
    },
    park: (where) => {
      if (where === 'deck') {
        const i = track.checkpoints.findIndex((c) => /_deck$/.test(c.name));
        crash.clearGhost();
        prog.checkpoint = Math.max(0, i);
        prog.respawn('manual', Math.max(0, i));
      } else if (crash.crashed) prog.respawn('manual');
      parkHere();
      menuCam.setTarget(bike.currPos, _fw.set(0, 0, 1).applyQuaternion(bike.currQuat));
      cam.snap();
    },
    setUserPause: (on) => { userPaused = on; applyPause(); if (mode === 'ride') setRideUi(!on); },
    setDim: (on) => { renderer.toneMappingExposure = on ? DIM : EXPOSURE; env.setBrightness(on ? 0.9 : 1); },
    raceTime: () => formatTime(race.time),
    applySettings,
    tiltAvailable: () => TiltSteer.available(),
    requestTilt: () => TiltSteer.request(),
    showControlHints: () => ctlHints.show(input.touchActive || coarse),
  });
  flowRef = flow;

  // ---- test hooks (debug builds / ?debug only)
  let auto = new URLSearchParams(location.search).has('autopilot');
  let pilot: ObstaclePilot | null = null;
  let stuntForced: { held: boolean; dir: StuntDef['input'] } | null = null; // debug: stunt input
  const _lat = new THREE.Vector3(), _chest = new THREE.Vector3();
  let autoSpeed = 99;
  let forced: BikeControls | null = null;
  let poseOverride: Float32Array | null = null;             // debug: fixed pose weights (posture screenshots)
  let camOverride: ((c: THREE.PerspectiveCamera) => void) | null = null; // debug: camera placement after the chase cam
  const controls: BikeControls = { throttle: 0, brake: 0, steer: 0 };

  const pedals = { throttle: 0, brake: 0 };
  bike.pedals = pedals;
  let prevGas = 0;
  const _upS = new THREE.Vector3();
  let prevVu = 0, accUp = 0, accUpSum = 0, accUpT = 0; // averaged over the physics steps since the last render (fps-independent)
  function step(dt: number) {
    // the deck must exist ahead of the bike (a respawn or a teleport can jump past the part built so far)
    if (track.building && prog.distance > track.builtTo - TRACK_AHEAD_M) track.buildMore(Infinity);
    const s = input.state;
    if (mode === 'menu') {
      controls.throttle = controls.steer = 0; controls.brake = 1;
      const b = bike.body, t = b.translation(), v = b.linvel();
      b.setTranslation({ x: park.x, y: t.y, z: park.z }, true);
      b.setLinvel({ x: 0, y: v.y, z: 0 }, true);
      obstacles?.preStep(dt);
      machines?.preStep(dt, null);
      bike.preStep(controls, dt);
      physics.step();
      bike.postStep(dt);
      obstacles?.postStep(bike.currPos, bike.currQuat, 0, true);
      s.respawn = false;
      return;
    }
    if (pendingRevive) {
      const r = pendingRevive;
      pendingRevive = null;
      prog.reviveAt(r.pos, r.fwd, r.up, r.speed);
      cam.snap();
    }
    // the revive prompt closes on R, or on a NEW press of GAS (never one already held in the crash); then get up at once
    const gasNow = (forced ?? s).throttle, newGas = gasNow > 0 && prevGas === 0;
    prevGas = gasNow;
    if (revive.isOpen && (s.respawn || (newGas && revive.age >= REVIVE_GAS_AFTER))) { revive.choose('no'); crash.getUp = true; s.respawn = false; }
    if (forced) Object.assign(controls, forced);
    else if (auto) {
      const lane = pilot ? pilot.update(prog.frame, obstacles?.clock ?? 0, bike.speed, prog.lateral(_lat), dt) : undefined;
      autopilot(track, bike, prog.frame, controls, Math.min(autoSpeed, pilot?.speed ?? 99), lane);
    } else {
      controls.throttle = s.throttle; controls.brake = s.brake; controls.steer = s.steer;
      // auto-throttle (setting): full gas on the ground unless braking; in the air GAS keeps its flip meaning
      if (save.settings.autoThrottle && bike.mode === 'ground' && !s.brake) controls.throttle = 1;
    }
    if (race.waitForGas && s.throttle > 0) race.gas();   // first ride: GO on the first press of gas, this very step
    if (crash.crashed || race.holding) controls.throttle = controls.brake = controls.steer = 0;
    pedals.throttle = controls.throttle; pedals.brake = controls.brake;
    // stunt input: STUNT (+ direction, read from the raw controls) in the air; flip / spin input is off while posing
    const stuntHeld = stuntForced ? stuntForced.held : s.stunt;
    const dir: StuntDef['input'] = stuntForced ? stuntForced.dir
      : controls.throttle > 0 ? 'up' : controls.brake > 0 ? 'down' : controls.steer < 0 ? 'left' : controls.steer > 0 ? 'right' : 'none';
    if (bike.mode === 'air' && (stunts.posing || stuntHeld)) controls.throttle = controls.brake = controls.steer = 0;
    obstacles?.preStep(dt);
    machines?.preStep(dt, crash.crashed ? null : bike);
    if (!crash.crashed) roadGuide(track, prog.frame, bike, dt);
    if (race.state === 'finished') { controls.throttle = 0; controls.brake = 1; controls.steer = 0; } // roll to a stop
    crash.preStep();
    bike.preStep(controls, dt);
    physics.step();
    bike.postStep(dt);
    // bike acceleration along its up axis (ground only) for the rider's body inertia / seat contact
    _upS.set(0, 1, 0).applyQuaternion(bike.currQuat);
    const vu = bike.velocity.dot(_upS);
    mods.sample(dt, !crash.crashed && bike.mode === 'ground' && race.state === 'running' && _upS.y > 0.6, bike.currPos, bike.currQuat, bike.speed);
    const aRaw = bike.mode === 'ground' && prevVu === prevVu ? THREE.MathUtils.clamp((vu - prevVu) / dt, -RIDER.absorb.accelUpClamp, RIDER.absorb.accelUpClamp) : 0;
    accUp += (aRaw - accUp) * (1 - Math.exp(-dt / RIDER.absorb.accelUpFilter)); // contact patch + suspension smoothing (no step noise)
    accUpSum += accUp * dt; accUpT += dt;
    prevVu = vu;
    const sc = bike.scrape;
    if (sc.active) { const v = bike.velocity; sparks.emit(dt, sc.x, sc.y, sc.z, v.x, v.y, v.z); }
    scrapeT += dt;
    if (sc.active !== scraping || (sc.active && scrapeT > 0.1)) { scraping = sc.active; scrapeT = 0; scrapeEv.active = sc.active; scrapeEv.speed = sc.speed; events.emit('scrape', scrapeEv); }
    const tap = s.respawn && crash.crashed;
    obstacles?.postStep(bike.currPos, bike.currQuat, bike.velocity.length(), crash.crashed);
    machines?.postStep(bike, crash.crashed);
    crash.postStep(dt, forced ?? input.state, tap);
    stunts.step(dt, stuntHeld && !crash.crashed, dir, crash.crashed);
    _chest.copy(bike.currPos).addScaledVector(_upS, 1.0);
    if (trackCash) { trackCash.magnet = mods.magnet; trackCash.step(_chest, prog.frame, dt, !crash.crashed && race.state === 'running'); }
    if (pickups) {
      const pad = pickups.step(_chest, prog.frame, prog.lateral(_lat), bike.mode === 'ground', !crash.crashed && race.state !== 'finished');
      if (pad >= 0) bike.boost(BOOST.dv, BOOST.cap);
    }
    prog.update(s.respawn && !tap && race.state !== 'finished');
    s.respawn = false;
    if (!machinesDue) race.step(dt, prog.frame, crash.crashed);

    sinceLanding += dt;
  }

  const _tail = new THREE.Vector3(), _right = new THREE.Vector3();
  const _pos = new THREE.Vector3(), _quat = new THREE.Quaternion(), _pel = new THREE.Vector3(), _fw = new THREE.Vector3();
  const audioFrame: AudioFrame = { camera: cam.camera, bike, throttle: 0, crashed: false, scene: 'menu', standing: false, music: null, trackY: 0 };
  /** race music: theme A on odd levels, B on even ones */
  const levelMusic = () => (Number(level.id) % 2 === 0 ? 'MU2' : 'MU1');
  const poseCtx = { bike, controls, lean: 0, sinceLanding: 0, stuntPose: -1, stuntW: 0 };
  let comboRev = -1, comboText = '';
  let lod: 0 | 1 = 0, crashCam = false;
  const topPose = () => { let k = 0; for (let i = 1; i < POSES.length; i++) if (rider.weights[i] > rider.weights[k]) k = i; return POSES[k]; };
  /** the shaders that compile just after the start are done (the deck ahead can wait for them: the first 600 m exist) */
  let lateDone = false, buildTurn = false;
  const speedEl = $('speedVal');
  let shownSpeed = -1;
  function render(alpha: number, frameDt: number) {
    loadReport.frame();
    if (track.building && lateDone && (buildTurn = !buildTurn)) track.buildMore(TRACK_SLICE_MS);   // every second frame
    const s = input.state;
    if (s.camera) { cam.toggle(); save.settings.camera = cam.modeName; store.touch(); }
    if (s.debug) debug.toggle();
    if (s.pause && mode === 'ride' && !resultsShown) flow.requestPause();
    if (s.restart && mode === 'ride' && !loop.paused && !resultsShown && race.state !== 'finished') flow.quickRestart();
    s.camera = s.debug = s.pause = s.restart = false;

    crash.updateReal(frameDt, loop.paused);
    const simDt = loop.paused ? 0 : frameDt * loop.timeScale;
    visual.update(bike, alpha, simDt);
    sparks.update(simDt);
    obstacles?.render((1 - alpha) * FIXED_DT);
    machines?.render((1 - alpha) * FIXED_DT);
    pickups?.update(simDt);
    trackCash?.update(simDt);
    if (!loop.paused) revive.update(frameDt);
    _pos.copy(visual.root.position); _quat.copy(visual.root.quaternion);
    // cosmetic trail from the rear of the bike while riding
    _tail.set(0, 0.75, -0.9).applyQuaternion(_quat).add(_pos);
    _right.set(0, 1, 0).applyQuaternion(_quat);
    trail.update(simDt, _tail, _right, mode === 'ride' && !crash.crashed && Math.abs(bike.speed) > 4);
    if (crash.crashed) {
      if (!crashCam) { crashCam = true; cam.startCrash(); show.crash(); }
      ragdoll.apply(alpha);
      rider.updateSprings(simDt);
      ragdoll.pelvis(_pel, alpha);
      cam.updateCrash(_pel, frameDt);
      env.follow(_pel);
    } else {
      crashCam = false;
      visual.root.updateMatrixWorld(true);
      poseCtx.lean = visual.lean;
      poseCtx.sinceLanding = sinceLanding;
      const sp = stunts.poseName;
      poseCtx.stuntPose = sp ? P[sp] : -1;
      poseCtx.stuntW = stunts.poseW;
      const onGround = bike.mode === 'ground';
      _fw.set(0, 0, 1).applyQuaternion(_quat);
      rider.absorb.setInput(onGround ? (bike.wheels[0].compression + bike.wheels[1].compression) / 2 - BIKE.droop : 0, bike.accelLong, Math.asin(THREE.MathUtils.clamp(_fw.y, -1, 1)), accUpT > 0 ? accUpSum / accUpT : accUp);
      accUpSum = accUpT = 0;
      show.update(simDt, fillShowCtx());
      rider.update(simDt, poseOverride ?? selectPose(poseCtx), ikRefs);
      cam.update(bike, _pos, _quat, frameDt);
      if (mode === 'menu') menuCam.update(cam.camera, frameDt);
      if (camOverride) camOverride(cam.camera);
      env.follow(_pos);
    }
    const want: 0 | 1 = cam.camera.position.distanceTo(_pos) > LOD_DIST ? 1 : 0;
    if (want !== lod) { lod = want; visual.setLOD(lod); rider.setLOD(lod); }
    env.update(cam.camera, frameDt);
    // ---- audio: engine, listener, loops, music for this moment
    audioFrame.throttle = mode === 'ride' ? (race.holding ? s.throttle : controls.throttle) : 0;
    audioFrame.crashed = crash.crashed;
    audioFrame.scene = mode === 'ride' ? (userPaused ? 'pause' : 'ride') : 'menu';
    audioFrame.standing = show.standing;
    audioFrame.music = mode === 'ride' ? (resultsShown ? 'MU4' : levelMusic()) : show.where === 'results' ? 'MU4' : 'MU3';
    audioFrame.trackY = track.frames[prog.frame].pos.y;
    audio.update(frameDt, audioFrame);
    renderer.render(scene, cam.camera);

    raceUi.update(race, performance.now());
    if (stunts.rev !== comboRev) { comboRev = stunts.rev; comboText = stunts.comboText(); }
    stuntUi.update(runCoins(), stunts.score, crash.crashed ? '' : comboText, performance.now());
    if (mode === 'ride') {
      tutorial?.update(prog.frame, !touchEl.hidden, race.state === 'running', race.time * 1000); // race clock: holds while paused
      hud.update(prog.distance / track.length, prog.checkpoint);
      ctlHints.update(controls.throttle, controls.brake, controls.steer, race.state === 'running' ? simDt : 0);
      if (race.state === 'running' && !loop.paused) quality.sample(frameDt);
      // results after the finish: 1.2 s, or once the on-bike celebration has played (at most 4 s)
      if (race.state === 'finished' && race.finishedFor > 1.2 && !resultsShown && lastResult) {
        resultsShown = true;
        flow.showResults(lastResult);
        audio.results(lastResult.medal, lastResult.newBest);
      }
    }
    const kmh = Math.round(Math.abs(bike.speed) * 3.6);
    if (kmh !== shownSpeed) { speedEl.textContent = String(kmh); shownSpeed = kmh; }
    debug.update(frameDt, loop.frameMs, renderer, () => [
      `bike ${bike.mode}${bike.wheelie ? ' WHEELIE' : ''}  ${(bike.speed * 3.6).toFixed(0)} km/h  air ${bike.airTime.toFixed(2)}s`,
      `wheels F ${bike.wheels[0].contact ? 'on ' : 'off'} ${(bike.wheels[0].compression * 100).toFixed(0)}cm  R ${bike.wheels[1].contact ? 'on ' : 'off'} ${(bike.wheels[1].compression * 100).toFixed(0)}cm`,
      `level ${level.id}  track ${prog.distance.toFixed(0)}/${track.length.toFixed(0)} m  cp ${track.checkpoints[prog.checkpoint].name}  ${race.state}  cam ${cam.modeName}`,
      `scene: track ${(track.triangles / 1000).toFixed(1)}k tris, bike LOD${visual.lod} ${(visual.triangles[visual.lod] / 1000).toFixed(1)}k, rider LOD${rider.lod} ${(rider.triangles[rider.lod] / 1000).toFixed(1)}k`,
      crash.crashed
        ? `CRASH (${crash.reason}) t=${crash.t.toFixed(2)}s  x${loop.timeScale.toFixed(2)}  ragdoll ${ragdoll.list.length} bodies / ${ragdoll.jointCount} joints${ragdoll.helmetOff ? '  helmet off' : ''}`
        : `pose ${topPose()}  ${crash.ghost > 0 ? 'GHOST ' + crash.ghost.toFixed(1) : ''}  impactDv ${bike.impactDv.toFixed(1)}`,
      `stunts ${stunts.score}  coins ${runCoins()}  combo ${comboText || '-'}  pose ${stunts.poseName ?? '-'} ${stunts.poseW.toFixed(2)}  obst ${obstacles?.specs.length ?? 0} near ${(obstacles?.nearest ?? Infinity).toFixed(1)}`,
      `ready ${readyMs.toFixed(0)} ms after page start${auto ? '  AUTOPILOT' : ''}`,
      loadReport.line(),
      audio.debugLine(),
      `run: cash ${trackCash ? `${trackCash.taken}/${trackCash.total}` : '-'}  mods ${[mods.magnet && 'magnet', mods.double && 'double', mods.reviveToken && 'revive', mods.shield && 'shield', mods.nitro && 'nitro'].filter(Boolean).join(',') || '-'}${mods.boosted ? '  BOOSTED' : ''}`,
      analytics.line(),
    ]);
  }

  // ---- start
  const onCrash = crash.onCrash;
  crash.onCrash = null;
  const tBuilt = performance.now();
  mark('trackBuilt');
  crash.warmUp(() => physics.step());
  const tWarm = performance.now();
  crash.onCrash = onCrash;
  restart();
  // compile every shader (and render one frame, which also builds the shadow pass) before the game counts
  // as ready, otherwise the first visible frame stalls for ~1 s on desktop and longer on phones
  loadMsg.textContent = 'ALMOST THERE';
  visual.update(bike, 1, 0);
  visual.root.updateMatrixWorld(true);
  rider.update(0, selectPose(poseCtx), ikRefs);
  cam.update(bike, visual.root.position, visual.root.quaternion, 0);
  env.follow(visual.root.position);
  late.push(sparks.points);
  scene.remove(...late);
  await programsReady(renderer);          // compiling since the level was prepared, see above
  mark('shadersCompiled');
  renderer.render(scene, cam.camera);
  mark('warmFrame');
  await fontsReady;
  mark('fontsReady');
  flow.start();
  loadPct.textContent = '100%';
  loadBar.style.width = '100%';
  platform.loadingProgress(1);
  $('loading').classList.add('out');
  loop.start();
  const readyMs = performance.now();
  let readyAt = 0;   // game_ready sent (ms after navigation start)
  if (debug.enabled) analytics.enable();
  // game ready only once the loader has faded out and is removed (Playgama / YouTube: never while a loading screen shows)
  setTimeout(() => {
    $('loading').remove(); analytics.ready(); platform.gameReady(); readyAt = performance.now(); loadReport.ready();
    // FPS numbers on screen for phone tests: `?loadreport` only, its own chunk
    if (new URLSearchParams(location.search).has('loadreport')) void import('./debug/fpsReport').then((m) => m.createFpsReport(() => ({
      riding: mode === 'ride' && !loop.paused && race.state === 'running' && !race.waitForGas, ride: save.stats.runs, level: level.id, tier: quality.tier, loadMs: readyAt,
    })));
    loaded = true;
    platform.track('load_timing', loadTimings());
    void (async () => {
      // one at a time: compiled together they kept every core busy and froze the first second of the ride (0.4 s frames).
      // The big sky and the full models wait until this is done
      for (const o of late) {
        // (another level may have been opened meanwhile: its own objects are in the scene already)
        if (track !== firstTrack && o !== trail.mesh && o !== sparks.points) continue;
        startCompile(renderer, o, scene, cam.camera);
        await programsReady(renderer);
        if (track === firstTrack || o === trail.mesh || o === sparks.points) scene.add(o);
        await breathe();
      }
      lateDone = true;
      env.streamIn();
      setTimeout(streamModels, 1500);
    })();
  }, LOADER_FADE_MS);
  // after gameReady, in order: sky + cloud sea at full size, celebration clips, full model textures. Nothing here
  // blocks the ride; each piece swaps in when it arrives (same shaders, no recompile)
  const streamModels = () => {
    const t = performance.now(), roots = [scene];
    Promise.all([
      streamModel(loader, bikeFullUrl, roots, { geometry: true }),
      streamModel(loader, helmetFullUrl, roots, { geometry: true }),
      streamModel(loader, riderTexUrl, roots, { geometry: false }),
    ]).then((r) => console.info(`[ramp-rider] full models: ${r.reduce((a, b) => a + b.parts, 0)} parts, ${r.reduce((a, b) => a + b.textures, 0)} textures in ${(performance.now() - t).toFixed(0)} ms`))
      .catch((e) => console.warn('[ramp-rider] full models not loaded', e))
      .then(loadMachines).then(warmMachines);
  };
  // celebration clips (≈140 KB): fetched once the game is running, bound to the rider when they arrive
  setTimeout(() => {
    const t = performance.now();
    loader.loadAsync(animsUrl).then((g) => {
      show.load(g);
      console.info(`[ramp-rider] rider clips: ${show.anim?.clips.size ?? 0} in ${(performance.now() - t).toFixed(0)} ms`);
    }).catch((e) => console.warn('[ramp-rider] rider clips not loaded', e));
  }, 1500);
  console.info(`[ramp-rider] drivable ${readyMs.toFixed(0)} ms after navigation start (boot ${(readyMs - t0).toFixed(0)} ms: ` +
    `download+decode ${(tLoaded - t0).toFixed(0)}, build ${(tBuilt - tLoaded).toFixed(0)} (rider ${tRider.toFixed(0)}), ragdoll warm-up ${(tWarm - tBuilt).toFixed(0)}, ` +
    `shaders+first frame ${(readyMs - tWarm).toFixed(0)})`);

  if (debug.enabled) {
    const log: string[] = [];
    const stamp = () => `${(performance.now() / 1000).toFixed(2)}s d=${prog.distance.toFixed(0)}`;
    events.on('land', (e) => log.push(`${stamp()} land impact=${e.impact.toFixed(1)} air=${bike.airTime.toFixed(2)}`));
    events.on('respawn', (e) => log.push(`${stamp()} respawn ${e.reason}`));
    crash.onCrash = (r) => log.push(`${stamp()} crash ${r} speed=${bike.velocity.length().toFixed(1)}`);
    addEventListener('keydown', (e) => { if (e.code === 'KeyX' && !crash.crashed) crash.crash('debug'); });
    // drop test (tuning panel, recording script): bike level above the flat start straight, no input for 3 s
    const dropFrame = track.frames.findIndex((fr) => fr.s >= 25);
    let dropTimer = 0;
    const dropTest = (h: number, speed = 0) => {
      if (crash.crashed) prog.respawn('manual', 0);
      const fr = track.frames[dropFrame];
      forced = { throttle: 0, brake: 0, steer: 0 };
      bike.dropAt(fr.pos, fr.fwd, fr.up, h, speed);
      prog.frame = dropFrame;
      rider.absorb.reset();
      rider.springs.reset();
      crash.clearGhost();
      cam.snap();
      clearTimeout(dropTimer);
      dropTimer = window.setTimeout(() => { forced = null; }, 3000);
    };
    if (params.has('animtest')) {
      void import('./debug/animTest').then(({ createAnimTestPanel }) => createAnimTestPanel({
        show,
        screen: (n) => (n === 'title' ? flow.openTitle() : n === 'garage' ? flow.openGarage()
          : flow.showResults({ levelLabel: `LEVEL ${level.id} · ${level.name.toUpperCase()}`, time: 58.7, newBest: true, medal: 'gold',
            nextTarget: '', score: 3194, newBestScore: true, coins: 61, hasNext: true, canDouble: false })),
        landing: () => { show.debugSkipCooldown(); return show.landing({ grade: 'perfect', air: 2, tricks: 1, points: 1200 }, fillShowCtx()); },
      }));
    }
    // audio test panel (M6): ?audiotest opens it, F6 toggles it
    let audioPanel: { toggle(): void } | null = null;
    const openAudioPanel = () => import('./debug/audioPanel').then(({ createAudioPanel }) => {
      audioPanel ??= createAudioPanel({ audio, camera: () => cam.camera, setVolumes: (m, x) => audio.setVolumes(m, x) });
      return audioPanel;
    });
    if (params.has('audiotest')) void openAudioPanel();
    addEventListener('keydown', (e) => { if (e.code === 'F6') { e.preventDefault(); if (audioPanel) audioPanel.toggle(); else void openAudioPanel(); } });
    void import('./debug/tuning').then(({ createTuningPanel }) => {
      const panel = createTuningPanel({ drop: (h) => dropTest(h), changed: () => bike.setRidingMass() });
      addEventListener('keydown', (e) => { if (e.code === 'F4') { e.preventDefault(); panel.toggle(); } });
    });
    events.on('checkpoint', (e) => log.push(`${stamp()} checkpoint ${track.checkpoints[e.index].name}`));
    const rr: Record<string, unknown> = {
      bike, prog, cam, loop, renderer, visual, log, scene, env, rider, ragdoll, crash, physics, RAGDOLL_ITERS, sparks, dropTest, audio, platform, input,
      BIKE, RIDER, THREE,
      /** clean-line check of every obstacle section (validator; too slow for a level start) */
      checkSections: () => (gen?.elements.sections ?? []).map((s) => {
        const obstacles = gen!.elements.obstacles.filter((o) => o.frame >= s.f0 && o.frame <= s.f1);
        return { name: s.name, kinds: [...new Set(obstacles.map((o) => o.kind))].join('+'), v: +s.v.toFixed(1), check: checkSection(track.frames, { f0: s.f0, f1: s.f1, obstacles }, Math.max(8, s.v)), removed: 0 };
      }),
      setAutopilot: (on: boolean, speed = 99) => { auto = on; autoSpeed = speed; },
      setControls: (c: BikeControls | null) => { forced = c; },
      setPose: (w: number[] | null) => { poseOverride = w ? Float32Array.from(w) : null; },
      setCamOverride: (f: ((c: THREE.PerspectiveCamera) => void) | null) => { camOverride = f; },
      POSES,
      respawnAt: (name: string) => {
        const i = track.checkpoints.findIndex((c) => c.name === name);
        if (i >= 0) { prog.checkpoint = i; prog.respawn('manual', i); cam.snap(); }
        return i;
      },
      readyMs,
      readyAt: () => readyAt,
      fps: () => debug.currentFps,
      info: () => ({ ...renderer.info.render }),
      /** compiled shader programs (name, users): finding shader variants that could be shared */
      programs: () => (renderer.info.programs ?? []).map((p) => `${p.name} ×${p.usedTimes}`),
      loadLevel: (id: string) => loadLevel(levelById(id)),
      restart,
      skipCountdown: () => { race.countdown = 0; },
      setStunt: (held: boolean, dir: StuntDef['input'] = 'none') => { stuntForced = held || dir !== 'none' ? { held, dir } : null; },
      stunts, Stunts, events,
      flow, store, hud, appearance, quality, menuCam, LEVELS, show, mods, trail, revive, analytics,
      /** economy / reward rules for scripts/rewards_test.mjs (pure functions over a save object) */
      rules: { ...rules, payout, addAdView, buyWithCoins, itemById },
      /** Test hook: go to a screen (`results` uses sample data). */
      screen: (name: string, data?: Partial<ResultData>) => {
        if (name === 'title') flow.openTitle();
        else if (name === 'levels') flow.openLevels();
        else if (name === 'garage') flow.openGarage();
        else if (name === 'settings') flow.openSettings('title');
        else if (name === 'pause') flow.openPause();
        else if (name === 'results') {
          flow.showResults({ levelLabel: `LEVEL ${level.id} · ${level.name.toUpperCase()}`, time: 58.7, newBest: true, medal: 'gold', nextTarget: '',
            score: 3194, newBestScore: true, coins: 61, coinsNote: 'FINISH 38 · STUNTS 23', hasNext: true, canDouble: false, ...data });
        }
      },
    };
    Object.defineProperties(rr, {
      track: { get: () => track }, race: { get: () => race }, level: { get: () => level }, gen: { get: () => gen },
      obstacles: { get: () => obstacles }, machines: { get: () => machines }, pickups: { get: () => pickups }, pilot: { get: () => pilot }, trackCash: { get: () => trackCash },
    });
    (window as unknown as Record<string, unknown>).__rr = rr;
  }
}

boot().catch((e) => {
  console.error(e);
  const m = document.getElementById('loadMsg');
  if (!m) return;
  // the loading shell hides its text; a start failure is shown (e.g. a browser that blocks WebGL)
  const webgl = /webgl|context/i.test(String(e?.message ?? e));
  m.textContent = webgl ? '3D graphics are blocked in this browser. Please reload the page.' : 'Could not start: ' + (e?.message ?? e);
  m.style.display = 'block';
  document.getElementById('loading')?.classList.remove('pre');
});
