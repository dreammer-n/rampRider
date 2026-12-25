import * as THREE from 'three';

/**
 * Every bike handling value in one place (units in the comments). Style: grounded, weighty arcade – realistic
 * suspension, traction and weight; flips only possible off big ramps (GAME_DESIGN "Bike handling").
 * The debug tuning panel (F4 in dev builds) edits this object live.
 *
 * Coordinates: bike root at ground level between the wheels, forward +Z, up +Y, right −X (bike_1.glb).
 */
export const BIKE = {
  // ---------------------------------------------------------------- mass and gravity
  mass: 180,                  // kg, bike + rider while riding
  comY: 0.62,                 // m, centre of mass height above the root (rider included)
  comZ: 0.02,                 // m, forward of the wheelbase centre
  inertia: { pitch: 62, yaw: 55, roll: 22 }, // kg·m² about the COM
  gravityScale: 1.6,          // × 9.81: short, heavy jump arcs (was 1.35)

  // ---------------------------------------------------------------- geometry (from bike_1.glb)
  wheelBase: 1.5,             // m
  wheels: [
    { name: 'front', z: 0.75, radius: 0.346, restY: 0.346 },
    { name: 'rear', z: -0.75, radius: 0.339, restY: 0.339 },
  ],
  anchorY: 0.95,              // m, top of the suspension ray (body space)
  droop: 0.09,                // m, the modelled wheel position sits this far into the travel (= static sag)

  // ---------------------------------------------------------------- suspension (per wheel, along the bike's up axis)
  // Dirt bike: ~30 cm travel both ends, ~2 Hz heave, near-critical rebound so landings settle in one movement.
  susp: {
    travel: [0.30, 0.30],     // m, front fork / rear shock
    k: [15000, 15500],        // N/m, linear rate (static sag ≈ 9 cm at 1.6 g)
    k3: [90000, 90000],       // N/m³, progressive term: stiffens in the last third of the travel
    compLow: [950, 950],      // N·s/m, compression damping below compKnee
    compHigh: [2600, 2600],   // N·s/m, compression damping above compKnee (hard hits)
    compKnee: 1.2,            // m/s
    rebound: [2300, 2400],    // N·s/m, rebound damping (slower than compression: no pogo)
    bumpZone: 0.05,           // m, bump stop engages in the last 5 cm
    bumpK: 400000,            // N/m², bump stop rate (quadratic)
    bumpC: 6000,              // N·s/m, bump stop damping
  },

  // ---------------------------------------------------------------- engine and brakes
  accel: 10,                  // m/s² at standstill (traction permitting)
  vmax: 62,                   // m/s, engine force fades to 0 here; with drag the flat-road top speed is ≈ 47.2 m/s (170 km/h)
  brakeDecel: 15,             // m/s² full brake demand (traction permitting)
  brakeFront: 0.65,           // share of braking on the front wheel
  reverseMax: 5,              // m/s
  drag: 0.001,                // 1/m, aero drag a = drag·v² (balanced with vmax for a 170 km/h top speed)
  rollResist: 0.15,           // m/s²
  engineBrake: 0.6,           // m/s² off throttle

  // ---------------------------------------------------------------- tyres
  // Lateral: slip angle → μ curve (rises to the peak at slipPeak, falls to μ·slideFactor when sliding).
  // Longitudinal: wheelspin / lock-up above μ·N. Combined: lateral capacity = √((μN)² − Fx²).
  tyre: {
    mu: 1.15,                 // peak friction coefficient on concrete
    slipPeak: 0.14,           // rad (≈ 8°) slip angle at peak lateral grip
    slideFactor: 0.8,         // grip left when sliding (beyond ~3 × slipPeak)
    longMu: 1.05,             // longitudinal peak (× surface grip)
    rearPowerSlide: 0.55,     // extra yaw (oversteer) per unit of rear lateral deficit
  },
  surfaces: { concrete: 1.0, wood: 0.85, metal: 0.9, glass: 0.9, turbo: 1.0, dirt: 0.82, ice: 0.72, rainbow: 1.0, grass: 0.6 } as Record<string, number>,

  // ---------------------------------------------------------------- steering and lean
  steerMaxLow: 0.55,          // rad steering angle at walking speed
  steerMaxHigh: 0.07,         // rad at ≥ 32 m/s
  steerRate: 6,               // 1/s input smoothing
  yawFollow: 0.3,             // 0..1 per step: how fast the body yaw follows the steering demand
  leanMax: 0.85,              // rad visual lean limit
  leanRate: 2.4,              // rad/s max visual lean rate (smooth lean-in / lean-out)

  // ---------------------------------------------------------------- air
  // Air control ramps in with air time and scales with launch speed: kickers and hills give no flips,
  // a full flip needs a mega ramp (≈ 2.5 s of air at > 25 m/s) and committed input.
  air: {
    pitchAcc: 10,             // rad/s² at full control
    lineUp: 2.6,              // 1/s: how fast an unsteered flight over a gap turns back toward the road
    pitchRateMax: 5.0,        // rad/s (a front flip off the mega needs ~420°: 360 + the arc)
    yawAcc: 10,               // rad/s² (a flat 360 + catch fits in the mega's ~2.3 s of air)
    yawRateMax: 5.2,          // rad/s
    controlDelay: 0.12,       // s after take-off before control starts
    controlRamp: 0.35,        // s to reach full control
    controlMinSpeed: 12,      // m/s launch speed with no control at all
    controlFullSpeed: 26,     // m/s launch speed for full control
    pitchDamp: 0.9,           // 1/s angular damping without input
    yawDamp: 2.5,             // 1/s
    rollDamp: 2.0,            // 1/s (no auto-levelling)
    drag: 0.0035,             // 1/m
    // small-ramp help (2026-12-23): with no pitch input the nose gently follows the flight path (BikeController.airAssist)
    assistGain: 3,            // rad/s of wanted pitch rate per rad off the flight path
    assistSlack: 0.42,        // rad off the flight path that is left alone: a safe landing, a PERFECT is still the rider's work
    assistRateMax: 1.2,       // rad/s
    assistFollow: 6,          // 1/s how fast the pitch rate follows
  },
  wheelieAngle: THREE.MathUtils.degToRad(32),
  pitchGroundDamp: 8,         // 1/s, damping of pitch motion relative to the ground while both wheels are down

  // ---------------------------------------------------------------- crash limits (CrashDirector)
  balanceLimit: THREE.MathUtils.degToRad(35), // rider can hold the bike up to this roll off the surface normal
  balanceGain: 10,            // 1/s, how fast she corrects a small roll error
  balanceRate: 2.5,           // rad/s, max correction rate
  rollLimit: THREE.MathUtils.degToRad(55),   // past this roll on the ground: crash (no auto-righting)
  landingCrashSpeed: 19,      // m/s into the surface (no longer a crash rule: wheels-down landings always ride away)
  landingMaxAngle: THREE.MathUtils.degToRad(50),

  // ---------------------------------------------------------------- crashed bike (compound body, rider gone)
  crashed: {
    mass: 115,                // kg
    inertia: { pitch: 30, yaw: 28, roll: 9 },
    friction: 0.75,           // frame, bars, pegs on concrete (scraping)
    wheelFriction: 0.55,      // wheel shapes don't spin: sliding friction
    restitution: 0.04,
    linDamp: 0.05,
    angDamp: 0.6,
  },
};

export type Surface = 'concrete' | 'wood' | 'metal' | 'glass' | 'turbo' | 'dirt' | 'ice' | 'rainbow' | 'grass';
