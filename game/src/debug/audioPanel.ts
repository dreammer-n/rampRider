import type * as THREE from 'three';
import type { GameAudio } from '../audio/GameAudio';
import { ENGINE } from '../audio/engine/engineConfig';

/**
 * Debug-only audio panel (?audiotest, or F6 with the debug overlay enabled; loaded as its own chunk, never in a normal
 * production session). Live engine readout (RPM, gear, throttle, limiter); engine volume / brightness and DSP sliders to
 * tune by ear (edits ENGINE live; "copy" puts the values on the clipboard as JSON for engineConfig.ts); rev buttons
 * (free revving on the spot); buttons for every UI sound, cue, obstacle sound, voice line and celebration;
 * music / SFX mix sliders.
 */
export interface AudioPanelHost { audio: GameAudio; camera(): THREE.Camera; setVolumes(music: number, sfx: number): void }

export function createAudioPanel(h: AudioPanelHost): { toggle(): void } {
  const A = h.audio;
  const el = document.createElement('div');
  el.id = 'audiotest';
  el.style.cssText = 'position:fixed;left:6px;top:6px;z-index:60;width:min(96vw,430px);max-height:72vh;overflow:auto;' +
    'background:rgba(8,12,24,.86);color:#fff;font:12px/1.3 monospace;padding:6px;border-radius:6px;pointer-events:auto;touch-action:auto';
  const stop = (e: Event) => e.stopPropagation();
  for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'touchend']) el.addEventListener(ev, stop);
  const btn = (label: string, f: () => void, tone = '#2d3f6e') => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `margin:2px;padding:4px 6px;font:12px monospace;color:#fff;background:${tone};border:0;border-radius:4px;cursor:pointer`;
    b.onclick = (e) => { e.stopPropagation(); f(); };
    return b;
  };
  const sec = (title: string) => { const d = document.createElement('div'); d.innerHTML = `<b style="color:#ff8a95">${title}</b><br>`; body.append(d); return d; };
  const slider = (parent: HTMLElement, label: string, get: () => number, set: (v: number) => void, min: number, max: number, step: number) => {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:1px 0';
    const name = document.createElement('span'); name.style.cssText = 'flex:0 0 118px'; name.textContent = label;
    const inp = document.createElement('input'); inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(get());
    inp.style.flex = '1';
    const val = document.createElement('span'); val.style.cssText = 'flex:0 0 46px;text-align:right'; val.textContent = String(get());
    inp.oninput = () => { set(+inp.value); val.textContent = inp.value; };
    row.append(name, inp, val);
    parent.append(row);
  };

  const head = document.createElement('div');
  head.innerHTML = '<b style="color:#ff8a95">AUDIO TEST</b> ';
  const status = document.createElement('div');
  status.style.cssText = 'color:#9fe;white-space:pre-wrap;margin:3px 0';
  const body = document.createElement('div');
  head.append(btn('hide', () => { body.hidden = !body.hidden; }, '#444'));
  el.append(head, status, body);

  // ---- engine
  const eng = sec('ENGINE');
  const rev = (thr: number | null, free = true) => { A.debugThrottle = thr; A.debugFree = free; };
  eng.append(
    btn('rev off', () => rev(null), '#444'), btn('idle', () => rev(0)), btn('free 30%', () => rev(0.3)), btn('free 60%', () => rev(0.6)),
    btn('free 100% (limiter)', () => rev(1)), btn('blip', () => { rev(1); setTimeout(() => rev(0), 260); setTimeout(() => rev(null), 2500); }),
  );
  slider(eng, 'volume', () => ENGINE.volume, (v) => { ENGINE.volume = v; }, 0, 2, 0.05);
  slider(eng, 'brightness', () => ENGINE.brightness, (v) => { ENGINE.brightness = v; }, 0.5, 1.6, 0.05);
  const D = ENGINE.dsp, send = () => A.engine?.sendConfig();
  const dsp = (label: string, key: keyof typeof D, min: number, max: number, step: number) =>
    slider(eng, label, () => D[key] as number, (v) => { (D as Record<string, unknown>)[key] = v; send(); }, min, max, step);
  dsp('idle level', 'idleAmp', 0.05, 0.6, 0.01);
  dsp('saturation in', 'pre', 0.5, 4, 0.1);
  dsp('saturation', 'drive', 0.5, 3, 0.1);
  dsp('pipe length m', 'pipeLen', 0.6, 2, 0.05);
  dsp('pipe feedback', 'pipeFb', 0, 0.8, 0.02);
  dsp('pulse ms idle', 'pulseMsIdle', 1, 6, 0.1);
  dsp('pulse ms high', 'pulseMsHigh', 0.4, 3, 0.05);
  dsp('lumpy idle', 'jitterIdle', 0, 0.15, 0.005);
  dsp('decel pops', 'popChance', 0, 0.3, 0.01);
  dsp('low-pass off', 'lpLow', 300, 2000, 25);
  dsp('low-pass full', 'lpHigh', 1000, 8000, 100);
  dsp('intake', 'intake', 0, 0.4, 0.01);
  dsp('mechanical', 'mech', 0, 0.15, 0.005);
  dsp('noise', 'noise', 0, 0.03, 0.001);
  ['thump', 'pipe tone', 'body', 'bark', 'crack'].forEach((n, i) =>
    slider(eng, `res ${n} (${D.resF[i]} Hz)`, () => D.resG[i], (v) => { D.resG[i] = v; send(); }, 0, 2, 0.02));
  eng.append(btn('copy ENGINE json', () => { void navigator.clipboard?.writeText(JSON.stringify(ENGINE, null, 2)); }, '#365'));

  // ---- one-shots
  const t = (name: string) => () => A.test(name, h.camera());
  const ui = sec('UI');
  for (const n of ['click', 'back', 'tab', 'tick', 'purchase', 'unlock', 'error', 'medal1', 'medal2', 'medal3']) ui.append(btn(n, t('ui:' + n)));
  const cue = sec('RACE');
  let rn = 0;
  cue.append(btn('ring (next)', () => A.test('ring:' + rn++, h.camera())), btn('ring reset', () => { rn = 0; }, '#444'),
    btn('checkpoint', t('checkpoint')), btn('finish', t('finish')), btn('boost', t('boost')),
    btn('land soft', t('land:4')), btn('land hard', t('land:12')), btn('crash', t('crash:14')));
  const ob = sec('OBSTACLES (8 m ahead of the camera)');
  for (const k of ['cone', 'barrel', 'crate']) ob.append(btn(`${k} soft`, t(`obst:${k}:impact:2.5`)), btn(`${k} hard`, t(`obst:${k}:impact:8`)));
  ob.append(btn('barrier hit', t('obst:barrier:hit:14')), btn('roller hit', t('obst:roller:hit:12')), btn('hammer clang', t('obst:hammer:hit:12')), btn('pusher clank', t('obst:pusher:hit:10')),
    btn('spinner clang', t('obst:spinner:hit:10')));
  const vo = sec('VOICE (provided files; a code without one stays silent)');
  for (let i = 1; i <= 15; i++) vo.append(btn('V' + i, t('voice:V' + i)));
  const mu = sec('CELEBRATION (provided A1 / A3; silent until the file exists; music is off)');
  mu.append(btn('A1 crowd', t('code:A1')), btn('A3 clap', t('code:A3')));
  const mix = sec('MIX');
  let mv = 0.7, sv = 0.85;
  slider(mix, 'music', () => mv, (v) => { mv = v; h.setVolumes(mv, sv); }, 0, 1, 0.05);
  slider(mix, 'sfx + voice', () => sv, (v) => { sv = v; h.setVolumes(mv, sv); }, 0, 1, 0.05);

  document.body.append(el);
  const iv = setInterval(() => {
    if (el.hidden) return;
    const m = A.engine?.model;
    status.textContent = A.sys.ctx
      ? `rpm ${m ? Math.round(m.rpm) : '-'}  gear ${m?.gear ?? '-'}  load ${m ? m.load.toFixed(2) : '-'}  ${m?.limiter ? 'LIMITER' : ''}${m?.cut ? ' cut' : ''}\n` +
        `${A.debugLine().split('\n').slice(0, 1)[0]}\nplaceholder: ${[...A.samples.placeholders].join(' ') || '-'}`
      : 'tap anywhere once to start audio';
  }, 100);
  el.addEventListener('remove', () => clearInterval(iv));
  return { toggle: () => { el.hidden = !el.hidden; } };
}
