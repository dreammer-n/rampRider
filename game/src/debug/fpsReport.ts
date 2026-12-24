/**
 * `?loadreport` on-screen numbers for testing on a real phone (never loaded for players): average FPS, lowest FPS and the
 * number of frames over 50 ms of the current ride, plus the load time. It keeps its own frame clock and counts only while
 * the bike is being ridden (not in menus, pauses, ads or with the page hidden). A new ride starts new numbers; the last
 * ride stays on screen until then.
 *  - average: frames ÷ seconds of riding
 *  - lowest: the worst full second of the ride (a single long frame shows as "longest")
 */
export interface FpsState { riding: boolean; ride: number; level: string; tier: string; loadMs: number }

export function createFpsReport(state: () => FpsState): void {
  const el = document.createElement('div');
  el.id = 'fpsReport';
  el.style.cssText = 'position:absolute;z-index:40;pointer-events:none;left:calc(var(--safe-l) + 8px);top:calc(var(--safe-t) + 84px);'
    + 'font:700 12px/1.3 var(--font);color:#fff;background:rgb(4 10 20 / 0.72);padding:4px 6px;white-space:pre;font-variant-numeric:tabular-nums';
  document.getElementById('app')!.append(el);
  let ride = -1, last = 0, frames = 0, sec = 0, winFrames = 0, winSec = 0, low = 0, over = 0, longest = 0, shown = 0, wasRiding = false;
  const draw = (s: FpsState) => {
    const f = (v: number) => (v ? v.toFixed(0) : '-');
    el.textContent = `LEVEL ${s.level}  ${sec.toFixed(0)} s  ${s.tier}\nAVERAGE  ${f(sec ? frames / sec : 0)} FPS\nLOWEST   ${f(low)} FPS\n`
      + `OVER 50 ms  ${over}\nLONGEST  ${f(longest)} ms\nLOADED IN  ${(s.loadMs / 1000).toFixed(1)} s`;
  };
  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const s = state(), ms = now - last;
    last = now;
    if (s.ride !== ride) { ride = s.ride; frames = sec = winFrames = winSec = low = over = longest = 0; wasRiding = false; }
    const riding = s.riding && document.visibilityState === 'visible';
    if (riding && wasRiding) {   // the first frame after a pause also measures the pause: skipped
      frames++; sec += ms / 1000; winFrames++; winSec += ms / 1000;
      if (ms > 50) over++;
      if (ms > longest) longest = ms;
      if (winSec >= 1) { const v = winFrames / winSec; low = low ? Math.min(low, v) : v; winFrames = winSec = 0; }
    }
    wasRiding = riding;
    if (now - shown > 500) { shown = now; draw(s); }
  };
  requestAnimationFrame(tick);
}
