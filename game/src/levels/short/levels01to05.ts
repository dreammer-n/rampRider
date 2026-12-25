import * as S from '../../track/shapes';
import { Road, W } from './road';

/**
 * Short levels 1-5 (2026-12-25). Every level: a thrill within 5 s, then one every 5-8 s; each new thing first on its own
 * and easy, then harder, then with others; a calm stretch and a checkpoint before every hard part; the biggest moment last.
 */

/** 1 - gentle waves and one big jump. No obstacles, only hoops. New: boardwalk, turbo road. */
export function level1(): Road {
  const r = new Road();
  r.road('start', 44, { checkpoint: true });
  r.add(...S.waves('wave1', 1.5, 2, 19, W, 0.55)).ring('wave1', 0.25).ring('wave1', 0.75);
  r.jump('jump1', 9).arc('jump1', 0.5);
  r.add(S.bend('board1', 40, 70, W, 12, r.v, { surface: 'wood' })).cash('board1', 0.25, 0.7);
  r.cp('cp1');
  r.add(...S.waves('wave2', 2.7, 3, r.v, W, 0.8)).ring('wave2', 1 / 6).ring('wave2', 0.5).ring('wave2', 5 / 6);
  r.add(S.bend('bend2', -52, 70, W, 14, r.v)).cash('bend2', 0.25, 0.7);
  r.cp('cp2', 26);
  r.jump('jump2', 13).arc('jump2', 0.35, 0.7);
  r.add(S.bend('board2', 36, 80, W, 12, r.v, { surface: 'wood' }));
  r.cp('cp3', 24).cash('cp3', 0.1, 0.9);
  r.turbo('turbo1', 3);
  r.mega('mega1', 13).arc('mega1', 0.25, 0.5, 0.75);
  return r;
}

/** 2 - S-curves and U-dips, with cones. */
export function level2(): Road {
  const r = new Road(), slalom = (seg: string, n: number, x: number, a = 0.1, b = 0.9) => { for (let i = 0; i < n; i++) r.put(seg, a + ((b - a) * i) / (n - 1), 'cone', { x: (i % 2 ? 1 : -1) * x }); };
  r.road('start', 50, { checkpoint: true });
  r.add(...S.uDip('dip1', 9, 29, W)).ring('dip1_down', 0.95, 1.8);
  r.add(...S.sCurve('snake1', 44, 60, r.v, W, 13).map((s) => ({ ...s, surface: 'wood' as const }))).cash('snake1_a', 0.3, 0.8);
  r.cp('cp1', 30);
  r.road('cones1', 90); slalom('cones1', 5, 2.3);
  r.add(...S.uDip('dip2', 16, r.v, W)).ring('dip2_down', 0.55).ring('dip2_up', 0.05, 1.8).ring('dip2_up', 0.6);
  r.cp('cp2', 28);
  r.add(...S.sCurve('snake2', 54, 54, r.v, W + 1, 20));
  // cones on the inside of each bend: the wide, banked line is free
  for (const [s, side] of [['snake2_a', 1], ['snake2_b', -1]] as const) for (const u of [0.3, 0.42, 0.54, 0.66]) r.put(s, u, 'cone', { x: side * 2.9 });
  r.road('cones2', 96, { surface: 'metal' }).cash('cones2', 0.2, 0.8, (k) => (k % 2 ? -1.1 : 1.1)); slalom('cones2', 7, 1.9);
  r.cp('cp3', 30).cash('cp3', 0.1, 0.9);
  r.turbo('turbo1', 2);
  r.add(...S.uDip('dip3', 23, r.v, W + 4)).ring('dip3_down', 0.5).ring('dip3_up', 0.02, 1.8).ring('dip3_up', 0.5);
  r.cp('cp4', 26);
  r.jump('jump1', 17).arc('jump1', 0.25, 0.5, 0.75);
  return r;
}

/** 3 - loops, with sliding walls. */
export function level3(): Road {
  const r = new Road();
  r.road('start', 44, { checkpoint: true });
  r.jump('jump1', 9).arc('jump1', 0.5);
  r.road('wall1', 130).put('wall1', 0.68, 'slider', { size: -0.02, period: 6 });
  r.turbo('turbo1', 2);
  r.add(...S.loop('loop1', 1, W)).ring('loop1', 0.5, 1.7);
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.road('wall2', 176, { surface: 'metal' }).put('wall2', 0.34, 'slider', { size: -0.02, period: 6.6, phase: 2.2 }).put('wall2', 0.88, 'slider', { period: 6.6, phase: 0.4 });
  r.add(S.bend('bend1', 60, 50, W, 20, r.v)).cash('bend1', 0.25, 0.7);
  r.cp('cp2', 30, 20);
  r.turbo('turbo2', 1);
  r.add(...S.loop('loop2', -1, W)).ring('loop2', 0.5, 1.7);
  r.cp('cp3');
  r.road('wall3', 170, { surface: 'metal' }).put('wall3', 0.28, 'slider', { size: 0.03, period: 4.8, wild: 1 }).put('wall3', 0.82, 'slider', { size: 0.03, period: 4.8, phase: 2, wild: 2 });
  r.cp('cp4', 26, 20).cash('cp4', 0.1, 0.9);
  r.turbo('turbo3', 3);
  r.add(...S.loop('loop3', 1, W)).ring('loop3', 0.5, 1.7);
  r.road('mid3', 26);
  r.add(...S.loop('loop4', -1, W)).ring('loop4', 0.5, 1.7);
  r.cp('cp5', 26);
  r.jump('jump2', 16, 'gap', 0.5, true).arc('jump2', 0.3, 0.6);
  return r;
}

/** 4 - closed pipes, with bouncing balls. New: trampolines. */
export function level4(): Road {
  const r = new Road();
  r.road('start', 56, { checkpoint: true }).put('start', 0.86, 'bouncer', { size: -2 });
  r.road('hop1', 66).ring('hop1', 0.12, 3.2);
  r.add(...S.pipe('pipe1', 90, 0, 0, 4.4, W)).ring('pipe1', 0.5, 1.9);
  r.road('ball1', 100).put('ball1', 0.55, 'ball', { period: 5 });
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.road('hops', 176).put('hops', 0.06, 'bouncer').put('hops', 0.4, 'bouncer').put('hops', 0.74, 'bouncer', { size: 1 }).ring('hops', 0.18, 4).ring('hops', 0.52, 4).ring('hops', 0.86, 4.6);
  r.add(...S.pipe('pipe2', 150, 46, 4, 4, W)).cash('pipe2', 0.3, 0.8);
  r.cp('cp2');
  r.road('ball2', 150, { surface: 'wood' }).put('ball2', 0.35, 'ball', { period: 4.6, wild: 1 }).put('ball2', 0.75, 'ball', { period: 4.6, phase: 2, wild: 2 });
  r.add(S.bend('bend1', -56, 50, W, 18, r.v)).cash('bend1', 0.25, 0.7);
  r.cp('cp3', 30, 24);
  r.add(...S.pipe('pipe3', 130, 50, 8, 3.8, W)).ring('pipe3', 0.9, 1.9).ring('pipe3_2', 0.9, 1.9);
  r.cp('cp4', 26);
  r.turbo('turbo1', 2);
  // the big one: a super trampoline over the gap
  r.road('leap', 26).put('leap', 0.86, 'bouncer', { size: 6 });
  r.add({ name: 'leap_gap', len: 24, width: W + 4, section: 'none', fallBelow: 10 }, { name: 'leap_land', len: 90, width: W + 4, startDrop: 1.5, fallBelow: 12 });
  r.ring('leap_gap', 0.35, 6.2).ring('leap_gap', 0.95, 7.8).ring('leap_land', 0.18, 7.6);
  return r;
}

/** 5 - floating platforms, with fans that carry you. New: glass road. */
export function level5(): Road {
  const r = new Road(), glass = { surface: 'glass' as const };
  const fan = (n: string, len: number, size: number, land: number, drop: number) => {
    r.add({ name: n, len, width: W, section: 'none', fallBelow: 10 }, { name: n + '_land', len: land, width: W + 3, startDrop: drop, fallBelow: 14 });
    r.put(n, 0.5, 'liftfan', { size, len: len + 4 });
  };
  r.road('start', 50, { checkpoint: true });
  r.add(...S.platforms('isle1', 3, 36, 6, 0.9, W).map((s) => (s.section === 'none' ? s : { ...s, ...glass }))).ring('isle1_gap2', 0.5, 1.9);
  r.road('calm1', 30).cash('calm1', 0.1, 0.9);
  fan('fan1', 26, 0, 60, 1.2); r.ring('fan1', 0.6, 3);
  r.cp('cp1', 34, 22);
  r.add(...S.platforms('isle2', 5, 28, 9, 1, 6.2)).ring('isle2_gap1', 0.5, 1.9).ring('isle2_gap3', 0.5, 1.9);
  r.add(S.bend('glass1', 70, 56, W, 20, r.v, glass)).cash('glass1', 0.25, 0.7);
  r.cp('cp2', 34, 24);
  fan('fan2', 44, 0.5, 60, 0.4); r.ring('fan2', 0.35, 2.6).ring('fan2', 0.75, 4);
  r.road('hop', 60, { surface: 'wood' }).put('hop', 0.2, 'bouncer').ring('hop', 0.52, 4);
  r.add(S.bend('bend2', -70, 52, W, 19, r.v));
  r.cp('cp3', 34, 26).cash('cp3', 0.1, 0.9);
  r.turbo('turbo1', 2);
  r.road('run', 24);
  fan('fan3', 46, 0.6, 34, 0.4); r.ring('fan3', 0.35, 2.6).ring('fan3', 0.75, 4);
  fan('fan4', 72, 2.6, 110, 2); r.ring('fan4', 0.2, 2.8).ring('fan4', 0.45, 5.5).ring('fan4', 0.7, 7.5).ring('fan4', 0.95, 7.6);
  return r;
}
