/**
 * Sound codes for the PROVIDED files (docs/AUDIO.md). Two places, both bundled and fetched only when first needed:
 *  - assets/sounds/<folder>/<name>.mp3 – mapped to a code by FILE_CODES below (several files per code = variations);
 *  - audio/elevenlabs/ – named by code: `V5.mp3`, `V5_yeah_02.mp3`, `MU1-loop.ogg` … (code first, then anything).
 * One file is picked at random per play (never the same twice in a row). A code with no file is listed as a placeholder
 * in the debug overlay; only physical sounds (landing, crash, obstacles) have a code-generated stand-in, the rest stay
 * silent.
 * `target`: level the file is normalised to when loaded, dBFS – RMS of the non-silent part, or the PEAK for short impacts
 * (`peak: true`), so files sit in the mix whatever level they were exported at.
 */
export type Group = 'voice' | 'music' | 'celebration' | 'effect' | 'loop' | 'engine' | 'obstacle' | 'ui';

export interface CodeInfo { group: Group; what: string; target: number; peak?: boolean }

const V = (what: string): CodeInfo => ({ group: 'voice', what, target: -16 });

export const CODES: Record<string, CodeInfo> = {
  V1: V('"oof" – crash (every crash)'),
  V2: V('(unused – every crash plays V1)'),
  V3: V('"whoa!" – losing balance in the air'),
  V4: V('scream – ONLY when she falls off the track'),
  V5: V('"woho!" – on-bike celebration after a stunt / perfect landing'),
  V6: V('"woooo!" – on-bike celebration after big air'),
  V7: V('(unused – perfect landings play V5)'),
  V8: V('"let\'s go!" – race start (GO)'),
  V9: V('"nice!" – a combo banked (sometimes)'),
  V10: V('"new record!" – results, new best time'),
  V11: V('"gold!" – results, gold medal'),
  V12: V('"again!" – respawn after a crash (sometimes)'),
  V13: V('"that was close!" – near miss (sometimes)'),
  V14: V('"woohoo!" – crossing the finish line'),
  V15: V('"hup" / "hah" – effort on a ramp take-off (sometimes)'),
  V16: V('grunt / "hah" – landing impact (sometimes)'),
  U1: { group: 'ui', what: 'button click (back plays it softer and lower)', target: -6, peak: true },
  O1: { group: 'obstacle', what: 'cone hit (plastic)', target: -4, peak: true },
  O2: { group: 'obstacle', what: 'barrel hit (drum)', target: -4, peak: true },
  O3: { group: 'obstacle', what: 'light metal clank – spinner / pusher hits the bike', target: -4, peak: true },
  O4: { group: 'obstacle', what: 'heavy metal impact – hammer hits the bike', target: -3, peak: true },
  // music sits well under the engine, voice and effects: in-game quieter than the menus
  MU1: { group: 'music', what: 'race theme A (odd levels), loop', target: -31 },
  MU2: { group: 'music', what: 'race theme B (even levels), loop; falls back to MU1', target: -31 },
  MU3: { group: 'music', what: 'menus / garage, loop', target: -26 },
  MU4: { group: 'music', what: 'results / celebration, loop; falls back to MU3', target: -26 },
  A1: { group: 'celebration', what: 'crowd cheer – finish line', target: -21 },
  A3: { group: 'celebration', what: 'clap / applause – results dance', target: -22 },
  E1: { group: 'engine', what: 'engine idle loop (optional: crossfaded with the synth by RPM)', target: -22 },
  E2: { group: 'engine', what: 'engine mid-RPM loop (optional)', target: -22 },
  E3: { group: 'engine', what: 'engine high-RPM loop (optional)', target: -22 },
  E7: { group: 'effect', what: 'soft landing', target: -20 },
  E8: { group: 'effect', what: 'hard landing', target: -17 },
  E9: { group: 'loop', what: 'wind at speed, loop (volume by speed / air time)', target: -24 },
  C1: { group: 'effect', what: 'big bike crash', target: -16 },
  C3: { group: 'loop', what: 'crashed bike sliding on concrete, loop', target: -20 },
};

export const isCode = (c: string): boolean => c in CODES;

/** Codes for an assets/sounds file ('character/oof2' → ['V1']); [] if unmapped. */
export function fileCodes(rel: string): string[] {
  const c = FILE_CODES[rel] ?? FILE_CODES[rel.replace(/[ _-]*\d+$/, '')];
  return c === undefined ? [] : Array.isArray(c) ? c : [c];
}

/**
 * assets/sounds files (path below assets/sounds, no extension) → code(s). A trailing number marks a variation of the
 * same sound: oof2.mp3, oof_02.mp3, oof-3.mp3 all count as 'character/oof'. A file mapped to several codes plays for
 * each of them (hah: take-off and landing).
 */
export const FILE_CODES: Record<string, string | string[]> = {
  'character/oof': 'V1',
  'character/aaaaaah': 'V4', 'character/aaah': 'V4',
  'character/woho': 'V5',
  'character/woooo': 'V6', 'character/oooo': 'V6',
  'character/woohoo': 'V14',
  'character/hup': 'V15', 'character/hah': ['V15', 'V16'],
  'character/grunt': 'V16',
  'ui_click': 'U1',
  'bgGame': 'MU1',
  'bgMenu': 'MU3',
  'obstacles/cone': 'O1',
  'obstacles/barrel': 'O2',
  'obstacles/metal_clank': 'O3',
  'obstacles/metal_impact': 'O4',
};
