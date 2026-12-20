/**
 * Load report (dev and production-test builds, never shown to players): phase marks during boot, and at gameReady one
 * console line "gameReady at X ms | downloaded Y KB (compressed) in Z requests" from the PerformanceResourceTiming
 * entries (transferSize, compressed bytes on the wire; 0 for cached files) up to that moment, then "first frame at X ms"
 * and "first input at X ms". The same numbers are a line in the F3 overlay.
 *
 * On: dev server, `?debug`, `?loadreport`, or a build made with `npm run build:loadtest` (mode 'loadtest').
 * The phase marks are always set (performance.mark: a few bytes, no output) so test scripts can read them too.
 * All times are ms after navigation start (performance.now()).
 */
const q = new URLSearchParams(location.search);
const ON = import.meta.env.DEV || import.meta.env.MODE === 'loadtest' || q.has('debug') || q.has('loadreport');

interface Report { ready: number; kb: number; requests: number; firstFrame: number; firstInput: number; go: number }
const r: Report = { ready: 0, kb: 0, requests: 0, firstFrame: 0, firstInput: 0, go: 0 };

/** a boot phase: performance mark `rr:<name>` (read by scripts/load_profile.mjs) */
export function mark(name: string): void { performance.mark('rr:' + name); }

/** Compressed bytes and requests up to now: the page itself plus every resource that has finished. */
function downloaded(): { bytes: number; n: number } {
  let bytes = 0, n = 0;
  const now = performance.now();
  for (const e of [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[]) {
    if (e.responseEnd > now || e.name.startsWith('data:') || e.name.startsWith('blob:')) continue;
    bytes += e.transferSize || 0; n++;
  }
  return { bytes, n };
}

/**
 * The boot's timings as a flat record for the host's analytics (Platform.track): `load_timing` once at gameReady,
 * `load_interrupted` when the player leaves before that. Milliseconds after navigation start of the game's own page
 * (the host's page around it is not included); a step not reached yet is missing. No personal data: rough device class
 * only. `was_hidden`: the tab was in the background at some point, so the times say nothing about the device.
 */
export function loadTimings(): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = { game_version: __GAME_VERSION__ };
  const at: [string, string][] = [['js_ms', 'jsEvaluated'], ['bridge_ms', 'bridgeReady'], ['level_ms', 'levelPrepared'], ['physics_ms', 'physicsReady'],
    ['assets_ms', 'assetsLoaded'], ['built_ms', 'trackBuilt'], ['shaders_ms', 'shadersCompiled'], ['first_render_ms', 'warmFrame'], ['ready_ms', 'gameReady']];
  for (const [field, name] of at) {
    const e = performance.getEntriesByName('rr:' + name)[0];
    if (e) { out[field] = Math.round(e.startTime); out.last_step = name; }
  }
  const d = downloaded(), nav = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string } };
  out.total_ms = Math.round(performance.now());
  out.kb = Math.round(d.bytes / 1024);
  out.requests = d.n;
  out.cores = nav.hardwareConcurrency || 0;
  if (nav.deviceMemory) out.memory_gb = nav.deviceMemory;
  if (nav.connection?.effectiveType) out.network = nav.connection.effectiveType;
  out.touch = matchMedia('(pointer: coarse)').matches;
  out.was_hidden = wasHidden;
  return out;
}
let wasHidden = document.visibilityState === 'hidden';
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') wasHidden = true; });

export const loadReport = {
  on: ON,
  /** gameReady sent: log the download summary, then wait for the first input */
  ready(): void {
    mark('gameReady');
    r.ready = performance.now();
    const d = downloaded();
    r.kb = d.bytes / 1024; r.requests = d.n;
    if (ON) console.info(`[load] gameReady at ${r.ready.toFixed(0)} ms | downloaded ${r.kb.toFixed(0)} KB (compressed) in ${r.requests} requests`);
    const onInput = () => {
      if (r.firstInput) return;
      mark('firstInput');
      r.firstInput = performance.now();
      if (ON) console.info(`[load] first input at ${r.firstInput.toFixed(0)} ms`);
      for (const t of ['keydown', 'pointerdown', 'touchstart'] as const) removeEventListener(t, onInput, true);
    };
    for (const t of ['keydown', 'pointerdown', 'touchstart'] as const) addEventListener(t, onInput, true);
  },
  /** the first frame the game loop rendered (the 3D scene on screen) */
  frame(): void {
    if (r.firstFrame) return;
    mark('firstFrame');
    r.firstFrame = performance.now();
    if (ON) console.info(`[load] first frame at ${r.firstFrame.toFixed(0)} ms`);
  },
  /** the countdown ended: the bike can be ridden */
  go(): void {
    if (r.go) return;
    mark('go');
    r.go = performance.now();
    if (ON) console.info(`[load] riding (countdown over) at ${r.go.toFixed(0)} ms`);
  },
  /** F3 overlay line */
  line(): string {
    const f = (v: number) => (v ? v.toFixed(0) : '-');
    return `load: frame ${f(r.firstFrame)} ms  ready ${f(r.ready)} ms (${r.kb.toFixed(0)} KB, ${r.requests} req)  ride ${f(r.go)} ms  input ${f(r.firstInput)} ms`;
  },
};
