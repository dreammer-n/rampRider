import * as S from '../../track/shapes';
import { Road, W } from './road';

/** Short levels 11-15 (2026-12-25). */

/** 11 - banked zigzag, with crossbars. */
export function level11(): Road {
  const r = new Road(), bars = (seg: string, u: number, o: Parameters<Road['put']>[3]) => r.put(seg, u, 'crossbar', { size: -0.06, period: 5.6, ...o });
  r.road('start', 44, { checkpoint: true });
  r.jump('jump1', 10).arc('jump1', 0.5);
  r.add(...S.zigzag('zig1', 3, 44, r.v, W + 1, 20, 24)).ring('zig1_2', 0.5);
  r.road('bar1', 104).cash('bar1', 0.08, 0.4); bars('bar1', 0.72, { side: 1 });
  r.cp('cp1');
  r.add(...S.zigzag('zig2', 4, 50, r.v, W + 1, 24, 20, -1).map((s) => ({ ...s, surface: 'wood' as const }))).ring('zig2_2', 0.5).ring('zig2_3', 0.5);
  r.cp('cp2', 32, 18);
  r.road('bar2', 180, { surface: 'metal' }); bars('bar2', 0.36, { side: -1, phase: 1.2 }); bars('bar2', 0.8, { side: 1, phase: 0.4, period: 5, wild: 1 });
  r.road('hop', 70, { surface: 'dirt' }).put('hop', 0.2, 'bouncer', { size: 1.5 }).ring('hop', 0.52, 4.6);
  r.cp('cp3', 32, 18).cash('cp3', 0.1, 0.9);
  r.add(...S.zigzag('zig3', 5, 57, r.v, W + 1, 26, 22)).ring('zig3_2', 0.5).ring('zig3_4', 0.5);
  r.cp('cp4', 34, 20);
  r.road('bar3', 90).cash('bar3', 0.05, 0.4); bars('bar3', 0.72, { side: -1, phase: 2, period: 4.8, wild: 1 });
  r.turbo('turbo1', 3);
  r.jump('jump2', 18).arc('jump2', 0.2, 0.4, 0.6, 0.8);
  return r;
}

/** 12 - curved tunnels, with pop-up pillars; the last tunnel ends in the open air. */
export function level12(): Road {
  const r = new Road();
  r.road('start', 40, { checkpoint: true });
  r.add(...S.pipe('tube1', 120, 48, 5, 4.4, W)).ring('tube1_in', 0.3).cash('tube1', 0.3, 0.8).ring('tube1_2', 0.5, 1.9);
  r.road('pop1', 130, { surface: 'dirt' }).pillars('pop1', 0.62, { period: 5, wild: 1 });
  r.cp('cp1');
  r.bend('glass1', -56, 58, 18, { surface: 'glass' }).ring('glass1', 0.5);
  r.jump('jump1', 14).arc('jump1', 0.35, 0.7);
  r.cp('cp2', 32, 20);
  r.add(...S.pipe('tube2', 190, 68, 9, 4, W)).ring('tube2', 0.4, 1.9).ring('tube2', 0.9, 1.9).ring('tube2_2', 0.5, 1.9);
  r.road('pop2', 190, { surface: 'metal' }).pillars('pop2', 0.3, { period: 4.7, phase: 0.8, wild: 2 }).pillars('pop2', 0.78, { period: 4.6, phase: 2.4, wild: 3 });
  r.cp('cp3', 32, 20).cash('cp3', 0.1, 0.9);
  r.add(...S.wallRide('wall1', 95, 55, r.v, W)).ring('wall1', 0.35).ring('wall1', 0.65);
  r.cp('cp4', 34, 22);
  r.road('pop3', 110).pillars('pop3', 0.66, { period: 4.5, phase: 1.7, wild: 1 });
  r.cp('cp5', 30, 24);
  r.turbo('turbo1', 1);
  // the big one: down the last tunnel and straight out into the sky
  r.add(...S.pipe('tube3', 150, 40, 7, 4.2, W)).ring('tube3', 0.25, 1.9).ring('tube3_2', 0.5, 1.9);
  r.turbo('turbo2', 1);
  r.jump('jump2', 19).arc('jump2', 0.2, 0.4, 0.6, 0.8);
  return r;
}

/** 13 - twisted bridges, with side winds. */
export function level13(): Road {
  const r = new Road(), wind = (seg: string, u: number, side: 1 | -1, o: Parameters<Road['put']>[3] = {}) => r.put(seg, u, 'sidefan', { side, ...o });
  r.road('start', 40, { checkpoint: true });
  r.add(...S.twisted('twist1', 100, 13, 1, 7.5, W)).ring('twist1', 0.25).ring('twist1', 0.75);
  r.road('wind1', 110).cash('wind1', 0.05, 0.35); wind('wind1', 0.6, 1);
  r.cp('cp1');
  r.jump('jump1', 14, 'gap', 0.5, true).arc('jump1', 0.35, 0.7);
  r.bend('ice1', 74, 66, 20, { surface: 'ice' }).ring('ice1', 0.3).ring('ice1', 0.7);
  r.cp('cp2', 32, 20);
  r.add(...S.twisted('twist2', 140, 20, 2, 6.5, W).map((s) => ({ ...s, surface: 'wood' as const }))).ring('twist2', 0.3).ring('twist2', 0.7);
  r.road('wind2', 170, { surface: 'glass' }); wind('wind2', 0.3, -1, { size: 0.8 }); wind('wind2', 0.75, 1, { size: 1.6, period: 3.6, wild: 1 });
  r.cp('cp3', 32, 20).cash('cp3', 0.1, 0.9);
  r.road('cones1', 100, { surface: 'metal' }); wind('cones1', 0.5, 1, { size: 0.4 });
  for (let i = 0; i < 6; i++) r.put('cones1', 0.14 + i * 0.145, 'cone', { x: (i % 2 ? 1 : -1) * 2 });
  r.bend('bend1', -66, 56, 20).cash('bend1', 0.25, 0.7);
  r.road('hop', 76, { surface: 'dirt' }).put('hop', 0.2, 'bouncer', { size: 1.5 }).ring('hop', 0.5, 4.6);
  r.cp('cp4', 32, 22);
  // the big one: a twisting bridge in a cross-wind, then a leap carried by fans
  r.add(...S.twisted('twist3', 150, 24, 2, 6.5, W)).ring('twist3', 0.25).ring('twist3', 0.75); wind('twist3', 0.5, -1, { size: -0.6 });
  r.turbo('turbo1', 2);
  r.road('run', 20);
  r.fan('fan1', 72, 2.6, 110, 2).ring('fan1', 0.2, 2.8).ring('fan1', 0.45, 5.5).ring('fan1', 0.7, 7.5).ring('fan1', 0.95, 7.6);
  return r;
}

/** 14 - a road that knots over itself, with sliding walls. */
export function level14(): Road {
  const r = new Road(), wall = (seg: string, u: number, phase: number, wild = 0, size = 0) => r.put(seg, u, 'slider', { size, period: wild ? 5 : 6, phase, wild });
  r.road('start', 40, { checkpoint: true });
  r.jump('jump1', 11).arc('jump1', 0.5);
  r.road('wall1', 130).cash('wall1', 0.05, 0.35); wall('wall1', 0.74, 1);
  r.cp('cp1');
  const knot = S.intertwined('knot1', 13, r.v, W + 2);
  r.add(knot[0]).ring('knot1_a', 0.2).ring('knot1_a', 0.5).ring('knot1_a', 0.8);
  r.cp('cp2', 34, 24);
  r.add(knot[2]).ring('knot1_b', 0.2).ring('knot1_b', 0.5).ring('knot1_b', 0.8);
  r.cp('cp3', 34, 20).cash('cp3', 0.1, 0.9);
  r.road('wall2', 210, { surface: 'metal' }); wall('wall2', 0.3, 0.4, 1); wall('wall2', 0.74, 2.2, 2, 0.03);
  r.road('hop', 66, { surface: 'dirt' }).put('hop', 0.2, 'bouncer', { size: 1.5 }).ring('hop', 0.52, 4.6);
  r.cp('cp4', 32, 22);
  r.turbo('turbo1', 2);
  r.add(...S.loop('loop1', 1, W)).ring('loop1', 0.5, 1.7);
  r.turbo('turbo2', 1);
  r.jump('jump2', 18).arc('jump2', 0.25, 0.5, 0.75);
  return r;
}

/** 15 - rotating bridges, with hammers. */
export function level15(): Road {
  const r = new Road(), ham = (seg: string, u: number, phase: number, wild = 0, period = 5.8) => r.put(seg, u, 'hammers', { period, phase, wild });
  r.road('start', 50, { checkpoint: true });
  r.add(...S.waves('wave1', 2, 2, r.v, W, 0.7)).ring('wave1', 0.25).ring('wave1', 0.75);
  r.roller('roll1', [5, 5], 6.4, 0.5);
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.road('ham1', 120, { surface: 'metal' }); ham('ham1', 0.7, 0);
  r.cp('cp1b', 28, 24);
  r.jump('jump1', 14).arc('jump1', 0.35, 0.7);
  r.bend('dirt1', 62, 58, 20, { surface: 'dirt' }).cash('dirt1', 0.25, 0.7);
  r.cp('cp2', 32, 20);
  r.roller('roll2', [5, 9, 9, 5], 5.6, 0.4).ring('roll2_2', 0.5);
  r.road('ham2', 180); ham('ham2', 0.32, 1, 1); ham('ham2', 0.8, 2.4, 2);
  r.cp('cp3', 32, 22);
  r.turbo('turbo1', 1);
  r.add(...S.wallRide('wall1', -100, 58, r.v, W)).ring('wall1', 0.35).ring('wall1', 0.65);
  r.add(...S.uDip('dip1', 17, r.v, W)).ring('dip1_down', 0.6).ring('dip1_up', 0.6);
  r.cp('cp4', 32, 22).cash('cp4', 0.1, 0.9);
  // hammers at both ends of a rolling bridge
  r.road('ham3', 90, { surface: 'metal' }); ham('ham3', 0.7, 0.6, 1);
  r.roller('roll3', [5, 10, 14, 10, 5], 5.2, 0.35).ring('roll3_2', 0.5).ring('roll3_4', 0.5);
  r.road('ham4', 80); ham('ham4', 0.7, 2, 3);
  r.cp('cp5', 30, 24);
  r.turbo('turbo2', 2);
  r.mega('mega1', 15).arc('mega1', 0.2, 0.4, 0.6, 0.8);
  return r;
}
