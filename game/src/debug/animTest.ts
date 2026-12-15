import type { RiderShow } from '../app/riderShow';

/**
 * Debug-only animation test panel (?animtest, loaded as its own chunk only when the debug overlay is enabled:
 * dev server, or a production build opened with ?debug&animtest). One button per clip from
 * rider_female_01_anims.glb: upper-body clips play on the bike over the live ride pose (also while riding), full-body
 * clips play standing beside the bike. Speed / loop toggles; the status line shows both crossfade slots with their
 * weights and the grip IK weight of each hand, so blend-in / blend-out and the hand IK switch can be watched live.
 */
export interface AnimTestHost {
  show: RiderShow;
  /** go to a menu screen behind the panel (the bike parks) */
  screen(name: 'title' | 'garage' | 'results'): void;
  /** a fake stunt landing (equipped on-bike celebration, as in the race) */
  landing(): string | null;
}

export function createAnimTestPanel(h: AnimTestHost): { el: HTMLElement } {
  const el = document.createElement('div');
  el.id = 'animtest';
  el.style.cssText = 'position:fixed;left:6px;top:6px;z-index:60;max-width:min(96vw,420px);max-height:60vh;overflow:auto;' +
    'background:rgba(8,12,24,.82);color:#fff;font:12px/1.3 monospace;padding:6px;border-radius:6px;pointer-events:auto';
  const btn = (label: string, f: () => void, tone = '#2d3f6e') => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `margin:2px;padding:4px 6px;font:12px monospace;color:#fff;background:${tone};border:0;border-radius:4px;cursor:pointer`;
    b.onclick = (e) => { e.stopPropagation(); f(); };
    return b;
  };
  const row = (title: string) => { const d = document.createElement('div'); d.innerHTML = `<b style="color:#ff8a95">${title}</b><br>`; el.append(d); return d; };
  let speed = 1, loop = false;
  const status = document.createElement('div');
  status.style.cssText = 'margin-top:4px;color:#9fe;white-space:pre-wrap';

  const head = row('ANIM TEST');
  const sp = btn('speed 1×', () => { speed = speed === 1 ? 0.5 : speed === 0.5 ? 2.5 : 1; sp.textContent = `speed ${speed}×`; });
  const lp = btn('loop off', () => { loop = !loop; lp.textContent = loop ? 'loop on' : 'loop off'; });
  const hide = btn('hide', () => { body.hidden = !body.hidden; hide.textContent = body.hidden ? 'show' : 'hide'; }, '#444');
  head.append(sp, lp, hide);
  const body = document.createElement('div');
  el.append(body);

  const fill = () => {
    body.innerHTML = '';
    const a = h.show.anim;
    if (!a) { body.textContent = 'clips not loaded yet…'; setTimeout(fill, 500); return; }
    const scenes = document.createElement('div');
    scenes.innerHTML = '<b style="color:#ff8a95">SCREENS</b><br>';
    scenes.append(
      btn('title (sit_idle)', () => h.screen('title'), '#5a3a1a'),
      btn('garage (stand idles)', () => h.screen('garage'), '#5a3a1a'),
      btn('results (gold)', () => h.screen('results'), '#5a3a1a'),
      btn('stunt landing (equipped)', () => { const c = h.landing(); if (!c) console.info('[animtest] landing: nothing played'); }, '#5a3a1a'),
      btn('clear', () => h.show.debugClear(), '#444'),
    );
    body.append(scenes);
    for (const [title, layer] of [['ON THE BIKE (upper layer)', 'upper'], ['STANDING (full body)', 'full']] as const) {
      const d = document.createElement('div');
      d.innerHTML = `<b style="color:#ff8a95">${title}</b><br>`;
      for (const [name, c] of a.clips) {
        if (c.meta.layer !== layer) continue;
        d.append(btn(`${name} ${c.dur.toFixed(1)}s${c.meta.loop ? ' ↻' : ''}`, () => h.show.debugPlay(name, speed, loop)));
      }
      body.append(d);
    }
    body.append(status);
  };
  fill();
  setInterval(() => { if (h.show.anim && !body.hidden) status.textContent = h.show.anim.weights; }, 100);
  document.body.append(el);
  return { el };
}
