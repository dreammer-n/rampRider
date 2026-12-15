import { BIKE } from '../bike/bikeConfig';
import { RIDER } from '../rider/riderConfig';

/**
 * Dev-only tuning panel (F4; loaded as a separate chunk only when the debug overlay is enabled, never in a normal
 * production session). Sliders edit bikeConfig.BIKE and riderConfig.RIDER live; drop-test buttons drop the bike
 * from 1 / 3 / 10 m onto the flat start straight. "Copy" puts the current values on the clipboard as JSON.
 */
type Obj = Record<string, unknown>;
interface Slider { label: string; obj: Obj; key: string; min: number; max: number; step: number; }

const S = (label: string, obj: object, key: string, min: number, max: number, step: number): Slider => ({ label, obj: obj as Obj, key, min, max, step });

const BIKE_SLIDERS: Slider[] = [
  S('gravity ×', BIKE, 'gravityScale', 1, 2.2, 0.05),
  S('air pitch acc', BIKE.air, 'pitchAcc', 2, 14, 0.5),
  S('air yaw acc', BIKE.air, 'yawAcc', 2, 12, 0.5),
  S('air full-ctrl speed', BIKE.air, 'controlFullSpeed', 14, 40, 1),
  S('spring k (N/m)', BIKE.susp, 'k', 8000, 30000, 500),
  S('progressive k3', BIKE.susp, 'k3', 0, 300000, 10000),
  S('comp damp low', BIKE.susp, 'compLow', 200, 3000, 50),
  S('comp damp high', BIKE.susp, 'compHigh', 500, 6000, 100),
  S('rebound damp', BIKE.susp, 'rebound', 500, 5000, 100),
  S('tyre grip μ', BIKE.tyre, 'mu', 0.5, 1.8, 0.05),
  S('steer low (rad)', BIKE, 'steerMaxLow', 0.2, 0.8, 0.01),
  S('steer high (rad)', BIKE, 'steerMaxHigh', 0.02, 0.2, 0.005),
  S('lean rate', BIKE, 'leanRate', 0.5, 6, 0.1),
];

const RIDER_SLIDERS: Slider[] = [
  S('chest Hz', RIDER.chest, 'freq', 2, 14, 0.25),
  S('chest ζ', RIDER.chest, 'zeta', 0.2, 1.2, 0.01),
  S('chest max cm', RIDER.chest, 'maxCm', 0.2, 3, 0.1),
  S('glute Hz', RIDER.glute, 'freq', 2, 14, 0.25),
  S('glute ζ', RIDER.glute, 'zeta', 0.2, 1.2, 0.01),
  S('glute max cm', RIDER.glute, 'maxCm', 0.2, 3, 0.1),
  S('hair Hz', RIDER.hair, 'freq', 0.8, 5, 0.1),
  S('hair ζ', RIDER.hair, 'zeta', 0.1, 1, 0.01),
  S('hair max cm', RIDER.hair, 'maxCm', 4, 25, 1),
  S('absorb strength', RIDER.absorb, 'strength', 0, 2, 0.05),
  S('absorb recovery s', RIDER.absorb, 'recovery', 0.1, 0.8, 0.01),
  S('absorb max drop', RIDER.absorb, 'maxDrop', 0.02, 0.12, 0.005),
  S('seat foam Hz', RIDER.seat, 'freq', 4, 20, 0.5),
  S('seat foam ζ', RIDER.seat, 'zeta', 0.1, 1, 0.01),
  S('seat foam depth m', RIDER.seat, 'foam', 0.01, 0.05, 0.0025),
  S('sit-down accel', RIDER.seat, 'dropAcc', 2, 12, 0.5),
  S('max sit speed', RIDER.seat, 'maxSitSpeed', 0.3, 2.5, 0.05),
  S('seat push on glutes', RIDER.seat, 'tissueGain', 0, 3, 0.1),
  S('soft-tissue gain', RIDER, 'softGain', 0, 1.5, 0.05),
];

export interface TuningHooks { drop(h: number): void; changed(): void; }

export function createTuningPanel(hooks: TuningHooks): { toggle(): void } {
  const el = document.createElement('div');
  el.id = 'tuning';
  el.style.cssText = 'position:fixed;right:6px;top:6px;z-index:30;max-height:94vh;overflow:auto;background:rgba(10,12,16,.86);color:#dde;' +
    'font:11px/1.25 ui-monospace,monospace;padding:8px 10px;border-radius:8px;width:250px;display:none;touch-action:auto';
  const sec = (t: string) => { const h = document.createElement('div'); h.textContent = t; h.style.cssText = 'margin:6px 0 3px;color:#9cf;font-weight:bold'; el.append(h); };
  const row = (s: Slider) => {
    const v = s.obj[s.key];
    const cur = Array.isArray(v) ? (v as number[])[0] : (v as number);
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:block;margin:2px 0';
    const txt = document.createElement('span');
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = String(s.min); inp.max = String(s.max); inp.step = String(s.step); inp.value = String(cur);
    inp.style.cssText = 'width:100%;margin:0';
    const show = () => { txt.textContent = `${s.label}: ${inp.value}`; };
    inp.oninput = () => {
      const x = Number(inp.value);
      const o = s.obj[s.key];
      if (Array.isArray(o)) for (let i = 0; i < o.length; i++) o[i] = x; else s.obj[s.key] = x;
      show();
      hooks.changed();
    };
    show();
    wrap.append(txt, inp);
    el.append(wrap);
  };
  sec('BIKE (bikeConfig.ts)');
  BIKE_SLIDERS.forEach(row);
  sec('RIDER (riderConfig.ts)');
  RIDER_SLIDERS.forEach(row);
  sec('Drop test (flat start straight)');
  const btns = document.createElement('div');
  for (const h of [1, 3, 10]) {
    const b = document.createElement('button');
    b.textContent = `${h} m`;
    b.style.cssText = 'margin:2px 4px 2px 0;padding:4px 10px';
    b.onclick = () => hooks.drop(h);
    btns.append(b);
  }
  const copy = document.createElement('button');
  copy.textContent = 'Copy values';
  copy.style.cssText = 'margin:2px 0;padding:4px 10px';
  copy.onclick = () => { void navigator.clipboard?.writeText(JSON.stringify({ BIKE, RIDER }, null, 1)); };
  btns.append(copy);
  el.append(btns);
  document.body.append(el);
  return { toggle: () => { el.style.display = el.style.display === 'none' ? 'block' : 'none'; } };
}
