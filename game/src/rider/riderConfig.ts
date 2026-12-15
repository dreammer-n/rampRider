/**
 * Rider secondary motion and landing absorption: every tuning value in one place (units in the comments).
 * These override the spring_* custom properties baked into rider_female_01.glb (those were tuned for the test page and
 * read as 1.2 Hz / ζ 0.5: far too bouncy for a rider in structured gear). The debug tuning panel (F4 in dev builds)
 * edits this object live. Values are listed in assets/TECH_NOTES.md.
 *
 * Springs are damped harmonic oscillators on the offset of each spring bone's tail from its animated position:
 *   o'' = −ω²·o − 2ζω·o' − a_anchor (+ gravity change vs the bind pose, + wind for the hair)
 * with ω = 2π·freq, integrated in fixed sub-steps (subHz) so 30 / 60 / 120 fps give the same motion.
 */
export const RIDER = {
  subHz: 240,                 // fixed sub-step rate of all rider springs (Hz)
  accelFilter: 0.025,         // s, low-pass on the measured bone acceleration (removes 60 Hz interpolation steps)

  // ---------------------------------------------------------------- soft tissue (chest_soft_L/R, glute_soft_L/R)
  // Visible but brief: a jolt with one or two follow-through wobbles on seat hits / landings / bumps, settled in ~0.4 s.
  // (2026-12-09: the earlier 8 Hz / ζ 0.9 / 1.2 cm was not visible on screen together with the thin Step 5 weights.)
  chest: { freq: 6.5, zeta: 0.5, maxCm: 3.0 },
  glute: { freq: 6, zeta: 0.45, maxCm: 3.5 },
  softAccelClamp: 90,         // m/s², clamp on the bone acceleration that drives soft tissue (≈ 9 g)
  softGain: 0.5,              // share of that acceleration reaching the tissue (the suit holds the rest)

  // ---------------------------------------------------------------- ponytail (hair_tail_1/2), separate
  hair: { freq: 2.4, zeta: 0.55, maxCm: 16 },
  hairAccelClamp: 60,         // m/s²
  hairAccelFilter: 0.06,      // s, longer low-pass for the hair (the clamp then bites the same at 30 and 120 fps)
  hairWind: 0.55,             // 1/s, air drag on the hair tip: blown back by speed
  hairFlutter: 0.9,           // m/s² per 10 m/s of speed, turbulence (deterministic sines)
  hairPad: 0.02,              // m, collision padding around the neck / chest / head colliders

  // ---------------------------------------------------------------- landing / bump absorption (additive layer)
  absorb: {
    strength: 1,              // master multiplier (0 = off)
    inertia: 0.85,            // 0..1, share of the bike's up/down acceleration the body lags behind (legs + seat stop it)
    accelUpClamp: 160,        // m/s², clamp on that input
    accelUpFilter: 0.03,      // s, low-pass on that input (removes physics-step noise on rough sections)
    compGain: 0.04,           // pelvis drop (m) per m of suspension compression beyond the static sag (small: inertia does the work)
    maxDrop: 0.08,            // m, soft limit of the pelvis drop
    recovery: 0.32,           // s, critically damped return (≈ 95 % settled)
    flexPerM: 2.6,            // rad of spine flex (forward) per m of pelvis drop, split over spine + chest
    accelPitch: 0.012,        // rad of torso pitch per m/s² of longitudinal acceleration (brake → forward)
    accelPitchMax: 0.2,       // rad
    pitchRecovery: 0.3,       // s
    headStab: 0.85,           // 0..1, how much of the absorb flex and fast bike pitch the neck cancels (gaze level)
    headStabRate: 6,          // 1/s, how fast the head's "level" reference follows slow pitch changes (ramps)
  },

  // ---------------------------------------------------------------- seat contact (glutes on the seat foam)
  // The pelvis sits on the seat for real: sitting down after a jump and seated landings end in a short, firm stop on
  // the foam. That stop is the impulse the glute / chest springs react to (no separate jiggle trigger).
  seat: {
    freq: 11,                 // Hz, seat foam + glute tissue spring with the rider's mass
    zeta: 0.35,               // light: one small rebound, then she settles
    foam: 0.025,              // m, max compression (hard base below)
    dropAcc: 7,               // m/s², how fast she lets herself down onto the seat (legs relax, < g)
    maxSitSpeed: 0.8,         // m/s, seat contact speed of a normal sit-down: the legs brake anything faster
    sitPerImpact: 0.06,       // m/s of extra contact speed per m/s of landing impact (1 m drop ≈ 1.1, 10 m ≈ 1.9 m/s)
    legBrake: 55,             // m/s², most force the legs give (≈ 5.5 g, braking or pushing up): a big landing still reaches the seat
    tissueGain: 1.6,          // share of the seat's sudden push that acts directly on the glute tissue (the jiggle on a seat hit)
    seatedBelow: 0.03,        // m, target poses lower than this above the seat count as seated
  },

  // ---------------------------------------------------------------- celebrations (app/riderShow.ts)
  celebrate: {
    onLanding: true,          // the equipped on-bike celebration after a jump / stunt landing (upper body, one hand stays on)
    minTricks: 1,             // a landed trick (flip, spin, roll, pose, ring) is enough…
    minAir: 1.6,              // …or this much airtime (s) with a clean landing
    perfectAir: 0.9,          // …or a PERFECT landing after at least this much air
    cooldown: 7,              // s between two landing celebrations
    speed: 1.2,               // clip playback rate while riding (≈2 s; control is never taken away)
    stoppedBelow: 0.8,        // m/s: ARMS UP (both hands off) only in a wheelie or nearly stopped, else FIST PUMP
  },
};

export type SpringGroup = 'chest' | 'glute' | 'hair';
