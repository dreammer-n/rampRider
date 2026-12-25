import * as S from '../../track/shapes';
import { Road, W } from './road';

/** Short levels 16-20 (2026-12-25): the longest and hardest five. New in 20: the rainbow road. */

/** 16 - floating islands and tilting platforms. */
export function level16(): Road {
  const r = new Road(), glass = (s: ReturnType<typeof S.platforms>) => s.map((q) => (q.section === 'none' ? q : { ...q, surface: 'glass' as const }));
  r.road('start', 45, { checkpoint: true });
  r.add(...glass(S.platforms('isle1', 3, 34, 7, 0.9, W))).ring('isle1_gap2', 0.5, 1.9);
  r.road('calm1', 30).cash('calm1', 0.1, 0.9);
  r.decks('tip1', 'tilter', 2, 28, 5, 0.9, (i) => ({ size: 8, period: 9, phase: i * 2.4 })).road('land1', 40, { startDrop: 0.9 });
  r.cp('cp1');
  r.fan('fan1', 44, 0.5, 60, 0.4).ring('fan1', 0.35, 2.6).ring('fan1', 0.75, 4);
  r.bend('ice1', 58, 66, 20, { surface: 'ice' }).ring('ice1', 0.5);
  r.cp('cp2', 34, 20);
  r.decks('tip2', 'tilter', 3, 28, 6, 0.9, (i) => ({ size: 12, period: 7.6, phase: i * 1.9, wild: 1 + i })).road('land2', 40, { startDrop: 0.9 }).ring('tip2_gap2', 0.5, 1.9).ring('tip2_gap3', 0.5, 1.9);
  r.road('hop', 116, { surface: 'wood' }).put('hop', 0.12, 'bouncer', { size: 1.5 }).put('hop', 0.66, 'bouncer', { size: 2.5 }).ring('hop', 0.32, 4.6).ring('hop', 0.88, 5);
  r.cp('cp3', 34, 22);
  r.add(...S.twisted('twist1', 120, 18, 1, 7, W).map((s) => ({ ...s, surface: 'metal' as const }))).ring('twist1', 0.25).ring('twist1', 0.75);
  r.jump('jump1', 14, 'gap', 0.5, true).arc('jump1', 0.35, 0.7);
  r.cp('cp3b', 34, 22).cash('cp3b', 0.1, 0.9);
  r.add(...S.platforms('isle2', 5, 26, 10, 1, 6.6)).ring('isle2_gap1', 0.5, 1.9).ring('isle2_gap3', 0.5, 1.9).ring('isle2_gap5', 0.5, 1.9);
  r.bend('bend1', -70, 58, 20).cash('bend1', 0.25, 0.7);
  r.cp('cp4', 34, 22);
  r.decks('tip3', 'tilter', 4, 26, 7, 0.9, (i) => ({ size: 15, period: 6.6, phase: i * 1.7, wild: 1 + (i % 3) })).road('land3', 40, { startDrop: 0.9 }).ring('tip3_gap2', 0.5, 1.9).ring('tip3_gap4', 0.5, 1.9);
  r.cp('cp5', 32, 24);
  r.turbo('turbo1', 2);
  // the big one: thrown up by a super trampoline into a row of fans
  r.road('leap', 26).put('leap', 0.86, 'bouncer', { size: 3 });
  r.fan('fan2', 84, 2.6, 110, 2).ring('fan2', 0.12, 4.6).ring('fan2', 0.4, 7.2).ring('fan2', 0.7, 8.4).ring('fan2', 0.95, 8);
  return r;
}

/** 17 - angular road, with gates and crossbars. */
export function level17(): Road {
  const r = new Road(), gate = (seg: string, u: number, phase: number, wild = 0) => r.put(seg, u, 'gate', { period: 5.4, phase, wild }), bar = (seg: string, u: number, side: 1 | -1, phase: number, wild = 0) => r.put(seg, u, 'crossbar', { side, size: -0.05, period: 5.2, phase, wild });
  r.road('start', 44, { checkpoint: true });
  r.jump('jump1', 11).arc('jump1', 0.5);
  r.add(...S.angular('edge1', 3, 46, r.v, W + 2, 20)).cash('edge1_s1', 0.1, 0.9).ring('edge1_2', 0.5);
  r.cp('cp1');
  r.road('gate1', 176, { surface: 'metal' }); gate('gate1', 0.48, 0.8); bar('gate1', 0.9, 1, 1);
  r.add(...S.uDip('dip1', 15, r.v, W)).ring('dip1_down', 0.6).ring('dip1_up', 0.6);
  r.cp('cp2', 32, 20);
  r.add(...S.angular('edge2', 4, 48, r.v, W + 2, 22, -1).map((s) => ({ ...s, surface: 'dirt' as const }))).ring('edge2_2', 0.5).ring('edge2_3', 0.5);
  r.cp('cp3', 32, 20).cash('cp3', 0.1, 0.9);
  r.road('bar2', 180); bar('bar2', 0.32, -1, 0.4, 1); gate('bar2', 0.84, 2.6, 2);
  r.cp('cp3b', 28, 24);
  r.jump('jump2', 15, 'gap', 0.5, true).arc('jump2', 0.35, 0.7);
  r.cp('cp4', 32, 22);
  r.add(...S.angular('edge3', 3, 54, r.v, W + 2, 24)).ring('edge3_2', 0.5);
  r.cp('cp5', 32, 22);
  r.road('mix3', 196, { surface: 'metal' }); gate('mix3', 0.42, 1.7, 1); bar('mix3', 0.8, 1, 2.2, 1);
  r.turbo('turbo1', 3);
  r.mega('mega1', 16).arc('mega1', 0.2, 0.4, 0.6, 0.8);
  return r;
}

/** 18 - spiral climb to the top of the sky, with drums and balls; then all the way down at once. */
export function level18(): Road {
  const r = new Road(), drum = (seg: string, u: number, phase: number, wild = 0) => r.put(seg, u, 'drum', { period: 6.8, phase, wild }), ball = (seg: string, u: number, phase: number, wild = 0) => r.put(seg, u, 'ball', { period: 4.5, phase, wild });
  r.road('start', 40, { checkpoint: true });
  r.jump('jump1', 12).arc('jump1', 0.5);
  r.turbo('turbo1', 1);
  r.add(...S.helix('climb1', 0.7, 12, 1, r.v, W + 2, 28)).ring('climb1', 0.2).ring('climb1', 0.5).ring('climb1', 0.8);
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.road('drum1', 170); drum('drum1', 0.34, 0); ball('drum1', 0.8, 1);
  r.cp('cp2', 30, 24);
  r.turbo('turbo2', 2);
  r.add(...S.helix('climb2', 1.25, 14, -1, r.v, W + 1.5, 30).map((s) => ({ ...s, surface: 'metal' as const }))).ring('climb2', 0.15).ring('climb2', 0.4).ring('climb2', 0.65).ring('climb2', 0.9);
  r.cp('cp3', 32, 20).cash('cp3', 0.1, 0.9);
  r.road('drum2', 200, { surface: 'wood' }); ball('drum2', 0.24, 2.2, 1); drum('drum2', 0.56, 3, 1); ball('drum2', 0.88, 0.7, 2);
  r.bend('ice1', 54, 66, 20, { surface: 'ice' }).ring('ice1', 0.82);
  r.cp('cp4', 32, 22);
  r.road('drum3', 100); drum('drum3', 0.6, 1.4, 2);
  // the big one: everything climbed so far is ridden down in one go, and over the edge
  r.add(...S.descent('cliff1', 2, 20, r.v, W, 0.6)).ring('cliff1_1', 0.5).ring('cliff1_2', 0.5);
  r.cp('cp5', 30, 26);
  r.turbo('turbo3', 2);
  r.jump('jump2', 20).arc('jump2', 0.2, 0.4, 0.6, 0.8);
  return r;
}

/** 19 - waves, with platforms that drop away. */
export function level19(): Road {
  const r = new Road();
  r.road('start', 44, { checkpoint: true });
  r.add(...S.waves('wave1', 2.6, 3, r.v + 2, W, 0.8)).ring('wave1', 1 / 6).ring('wave1', 0.5).ring('wave1', 5 / 6);
  r.road('calm1', 40).cash('calm1', 0.1, 0.9);
  r.tiles('drop1', 4, 6.4);
  r.cp('cp1');
  r.jump('jump1', 14, 'gap', 0.5, true).arc('jump1', 0.35, 0.7);
  r.bend('dirt1', 60, 58, 20, { surface: 'dirt' }).cash('dirt1', 0.25, 0.7);
  r.cp('cp2', 32, 20);
  r.add(...S.waves('wave2', 3.4, 3, r.v, W, 0.85).map((s) => ({ ...s, surface: 'wood' as const }))).ring('wave2', 1 / 6).ring('wave2', 0.5).ring('wave2', 5 / 6);
  r.cp('cp3', 32, 22);
  r.tiles('drop2', 7, 5.8);
  r.road('hop', 70).put('hop', 0.22, 'bouncer', { size: 2 }).ring('hop', 0.54, 4.8);
  r.bend('bend1', -66, 56, 20).cash('bend1', 0.25, 0.7);
  r.cp('cp4', 32, 22).cash('cp4', 0.1, 0.9);
  r.road('mix1', 90, { surface: 'metal' }).put('mix1', 0.6, 'slider', { period: 5, wild: 1, phase: 1 });
  r.tiles('drop3', 5, 5.4);
  r.add(...S.waves('wave3', 3, 2, r.v, W, 0.85)).ring('wave3', 0.25).ring('wave3', 0.75);
  r.tiles('drop4', 5, 5.2);
  r.cp('cp5', 34, 24);
  r.turbo('turbo1', 2);
  // the big one: one huge wave, and the next one throws you off
  r.add(...S.waves('wave4', 7, 2, r.v, W, 0.8)).ring('wave4', 0.25).ring('wave4', 0.75);
  r.jump('jump2', 19).arc('jump2', 0.2, 0.4, 0.6, 0.8);
  return r;
}

/** 20 - the best of everything, and the rainbow road at the end of it. */
export function level20(): Road {
  const r = new Road(), rainbow = { surface: 'rainbow' as const };
  r.road('start', 44, { checkpoint: true });
  r.add(...S.uDip('dip1', 14, r.v + 2, W)).ring('dip1_down', 0.6).ring('dip1_up', 0.6);
  r.turbo('turbo1', 2);
  r.add(...S.loop('loop1', 1, W)).ring('loop1', 0.5, 1.7);
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.road('mix1', 210, { surface: 'metal' }).put('mix1', 0.42, 'gate', { period: 5.4, phase: 1.2, wild: 1 }).put('mix1', 0.82, 'hammers', { period: 5.8, phase: 0.4, wild: 1 });
  r.add(...S.wallRide('wall1', 95, 58, r.v, W)).ring('wall1', 0.35).ring('wall1', 0.65);
  r.cp('cp2', 32, 22);
  r.add(...S.pipe('tube1', 130, 44, 6, 4.2, W)).ring('tube1', 0.6, 1.9).ring('tube1_2', 0.5, 1.9);
  r.road('hop', 60, { surface: 'dirt' }).put('hop', 0.2, 'bouncer', { size: 1.5 }).ring('hop', 0.54, 4.6);
  r.tiles('drop1', 5, 5.8);
  r.cp('cp3', 32, 22);
  r.add(...S.coaster('ride1', [13, 8], r.v, W).map((s) => ({ ...s, surface: 'wood' as const }))).ring('ride1_1', 0.5).ring('ride1_2', 0.5);
  r.road('mix2', 180).put('mix2', 0.3, 'drum', { period: 6.8, phase: 1, wild: 1 }).pillars('mix2', 0.82, { period: 4.6, phase: 1.3, wild: 2 });
  r.cp('cp4', 32, 22).cash('cp4', 0.1, 0.9);
  r.roller('roll1', [5, 10, 10, 5], 5.4, 0.4);
  r.road('calm1', 30);
  r.fan('fan1', 46, 0.6, 60, 0.4).ring('fan1', 0.35, 2.6).ring('fan1', 0.75, 4);
  r.cp('cp5', 32, 24);
  // the big one: the rainbow road, a loop on it, and the longest jump of the game
  r.bend('rain1', -60, 58, 20, rainbow).ring('rain1', 0.3).ring('rain1', 0.7);
  r.road('rain2', 60, rainbow).cash('rain2', 0.1, 0.9);
  r.turbo('turbo2', 3);
  r.mega('mega1', 20).arc('mega1', 0.16, 0.33, 0.5, 0.67, 0.84);
  return r;
}
