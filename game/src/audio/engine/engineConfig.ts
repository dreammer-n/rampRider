/**
 * Engine sound: every tuning value in one place. The audio dev panel (?audiotest / F6) edits this object live; "copy"
 * puts it on the clipboard as JSON so tuned values can be pasted back here.
 *
 * Model: a single-cylinder four-stroke dirt bike (~450 cc). One firing per two crank turns: firing rate = RPM / 120 Hz
 * (12.5 Hz at the 1,500 RPM idle, ~100 Hz at 12,000). RPM comes from the rear wheel through a 6-speed gearbox
 * (engineModel.ts); the sound is synthesised from exhaust pulses (engineDsp.ts, run in an AudioWorklet).
 */
export const ENGINE = {
  // ---------------------------------------------------------------- RPM / gearbox (engineModel.ts)
  idleRpm: 1500,
  limitRpm: 11800,            // rev limiter: ignition cut above this
  /** overall ratio engine : rear wheel per gear (1st geared for ~38 km/h at the shift point, 6th ≈ 11,000 rpm at the
   *  170 km/h top speed; 4th–6th a geometric spread). */
  gears: [37, 28.9, 22.6, 16.2, 11.6, 8.3],
  upShiftLow: 6200,           // rpm: upshift point at light throttle …
  upShiftHigh: 10400,         // … and at full throttle
  downShift: 3700,            // rpm: downshift below this (gear > 1)
  shiftCut: 0.09,             // s ignition cut on a shift (the short dip)
  clutchRpm: 3300,            // 1st gear: the clutch slips until the wheel would turn the engine this fast
  launchRpm: 5400,            // slipping-clutch rpm at full throttle (launch)
  freeRise: 11000,            // rpm/s free revving up (in the air: the rear wheel spins freely)
  freeFall: 5200,             // rpm/s free revving down
  rpmTau: 0.045,              // s smoothing of the wheel-driven rpm (drivetrain inertia)
  landTau: 0.06,              // s: on landing the rpm falls to the wheel speed this fast
  loadTau: 0.05,              // s throttle → load smoothing

  // ---------------------------------------------------------------- sound (engineDsp.ts; sent to the worklet)
  volume: 1.0,                // dev panel: overall engine level (1 = mix target: about music level, 6 dB under voice)
  brightness: 1.0,            // dev panel: 0.5 = duller … 1.5 = brighter
  dsp: {
    /** exhaust / body resonances (Hz), their Q and gain: a low "thump", the pipe's tone and some bark. */
    resF: [72, 150, 330, 820, 2100],
    resQ: [1.8, 2.4, 3.0, 3.6, 4.0],
    resG: [1.0, 0.85, 0.62, 0.4, 0.22],
    pipeLen: 1.15,            // m, exhaust length: comb resonance (round trip 2L / 343 m/s)
    pipeFb: 0.42,             // comb feedback (open end: inverted reflection)
    pulseMsIdle: 2.8,         // ms exhaust pulse width at idle …
    pulseMsHigh: 0.8,        // … and at the rev limiter (sharper = brighter)
    idleAmp: 0.24,            // exhaust pulse level off throttle (1 = full load)
    pre: 1.9,                 // level into the saturation (more = grittier, more compressed)
    drive: 2.3,               // soft saturation (adds harmonics; never clips)
    jitterIdle: 0.05,         // random timing jitter per firing at idle (lumpy "putt-putt") …
    jitterHigh: 0.012,        // … and at high rpm
    ampJitter: 0.14,          // random amplitude jitter per firing
    weakChance: 0.03,         // chance of a weak firing at idle
    intake: 0.13,             // intake honk layer (quiet; opens up on throttle)
    mech: 0.05,              // valve-train / mechanical tick layer
    noise: 0.012,             // broadband noise (exhaust hiss on load)
    rasp: 0.32,               // noise inside each exhaust pulse: the raspy edge of a single-cylinder bark
    popChance: 0.06,          // per firing, off throttle above 3,800 rpm: a soft deceleration pop
    lpLow: 900,               // Hz output low-pass off throttle (duller) …
    lpHigh: 6500,             // … and at full load (opens up)
    out: 0.6,                 // output gain (scripts/engine_offline.ts, 2026-12-15 sharper tuning: full throttle ≈ −14.5 dBFS RMS, idle ≈ −22)
  },
};

export type EngineDspConfig = typeof ENGINE.dsp;
