import * as S from '../../track/shapes';
import { Road, W } from './road';

/** Short levels 6-10 (2026-12-25). Same rules as 1-5; from here on every level mixes its new pieces with earlier ones. */

/** 6 - helix down, with pop-up pillars. New: dirt road. */
export function level6(): Road {
  const r = new Road();
  r.road('start', 44, { checkpoint: true });
  r.jump('jump1', 10).arc('jump1', 0.5);
  r.road('pop1', 130, { surface: 'dirt' }).put('pop1', 0.42, 'pillar', { x: -2.2, period: 5.4 }).put('pop1', 0.84, 'pillar', { x: 2.2, period: 5.4, phase: 1.4 });
  r.cp('cp1', 30).cash('cp1', 0.1, 0.9);
  r.add(...S.helix('helix1', 0.75, -14, 1, r.v, W + 2, 32)).ring('helix1', 0.2).ring('helix1', 0.5).ring('helix1', 0.8);
  r.cp('cp2', 30);
  r.road('pop2', 170, { surface: 'metal' }).pillars('pop2', 0.4, { period: 5, wild: 0 }).pillars('pop2', 0.86, { period: 4.8, phase: 1.1, wild: 2 });
  r.bend('dirt1', -50, 56, 18, { surface: 'dirt' }).cash('dirt1', 0.25, 0.7);
  r.cp('cp3', 30, 20);
  r.add(...S.helix('helix2', 1.25, -15, -1, r.v, W + 1.5, 34)).ring('helix2', 0.15).ring('helix2', 0.4).ring('helix2', 0.65).ring('helix2', 0.9);
  r.cp('cp4', 30).cash('cp4', 0.1, 0.9);
  r.turbo('turbo1', 2);
  r.jump('jump2', 17).arc('jump2', 0.25, 0.5, 0.75);
  return r;
}

/** 7 - split road, with gates. The two lanes offer a choice: hoops on one side, cash on the other. */
export function level7(): Road {
  const r = new Road();
  r.road('start', 40, { checkpoint: true });
  r.add(...S.split('fork1', 4.8, 3, 72, W)).ring('fork1', 0.27, 1.7, 3.9).ring('fork1', 0.7, 1.7, 3.9).cash('fork1', 0.3, 0.7, -3.9);
  r.road('gate1', 130).put('gate1', 0.72, 'gate', { period: 6 });
  r.cp('cp1');
  r.jump('jump1', 13).arc('jump1', 0.35, 0.7);
  r.bend('wood1', 54, 56, 18, { surface: 'wood' }).cash('wood1', 0.25, 0.7);
  r.cp('cp2', 30, 18);
  r.road('gate2', 216, { surface: 'metal' }).put('gate2', 0.42, 'gate', { period: 5.6, phase: 2 }).put('gate2', 0.88, 'gate', { period: 5.2, phase: 0.6, wild: 1 });
  r.add(...S.split('fork2', 4.2, 4.5, 96, W)).ring('fork2', 0.3, 1.7, -4.3).ring('fork2', 0.7, 1.7, -4.3).cash('fork2', 0.3, 0.7, 4.3);
  r.cp('cp3', 34, 18);
  r.bend('bend1', -60, 54, 20).ring('bend1', 0.5);
  r.road('hop', 70, { surface: 'dirt' }).put('hop', 0.2, 'bouncer', { size: 1 }).ring('hop', 0.52, 4.4);
  r.road('gate3', 120).put('gate3', 0.62, 'gate', { period: 5, phase: 1.5, wild: 2 });
  r.cp('cp4', 30, 20).cash('cp4', 0.1, 0.9);
  r.turbo('turbo1', 3);
  r.mega('mega1', 12).arc('mega1', 0.25, 0.5, 0.75);
  return r;
}

/** 8 - wall rides, with double hammers. */
export function level8(): Road {
  const r = new Road();
  r.road('start', 50, { checkpoint: true });
  r.add(...S.wallRide('wall1', 80, 48, r.v + 6, W)).ring('wall1', 0.35).ring('wall1', 0.65);
  r.cp('cp1');
  r.road('ham1', 120).put('ham1', 0.66, 'hammers', { period: 5.4 });
  r.jump('jump1', 12, 'gap', 0.5, true).arc('jump1', 0.35, 0.7);
  r.cp('cp2', 30, 22);
  r.add(...S.wallRide('wall2', -120, 60, r.v, W)).ring('wall2', 0.3).ring('wall2', 0.5).ring('wall2', 0.7);
  r.road('ham2', 196, { surface: 'metal' }).put('ham2', 0.42, 'hammers', { period: 5.6, phase: 1 }).put('ham2', 0.76, 'hammers', { period: 5.8, phase: 2.6, wild: 1 });
  r.cp('cp3', 32, 22).cash('cp3', 0.1, 0.9);
  r.add(...S.uDip('dip1', 15, r.v, W)).ring('dip1_down', 0.6).ring('dip1_up', 0.6);
  r.road('ham3', 90, { surface: 'dirt' }).cash('ham3', 0.05, 0.4).put('ham3', 0.8, 'hammers', { period: 5.6, wild: 2 });
  r.cp('cp4', 30, 24);
  r.turbo('turbo1', 2);
  // the big one: one wall, then the other, without a breath between them, and off the end
  r.add(...S.wallRide('wall3', 100, 62, r.v, W + 1)).ring('wall3', 0.35).ring('wall3', 0.65);
  r.add(...S.wallRide('wall4', -100, 62, r.v, W + 1)).ring('wall4', 0.35).ring('wall4', 0.65);
  r.jump('jump2', 16, 'gap', 0.5, true).arc('jump2', 0.3, 0.6);
  return r;
}

/** 9 - a wooden roller-coaster, with drums. */
export function level9(): Road {
  const r = new Road(), wood = (s: ReturnType<typeof S.coaster>) => s.map((q) => ({ ...q, surface: 'wood' as const }));
  r.road('start', 46, { checkpoint: true });
  r.add(...wood(S.coaster('ride1', [6, 4], r.v + 2, W))).ring('ride1_1', 0.5).ring('ride1_2', 0.5);
  r.road('drum1', 120).put('drum1', 0.7, 'drum', { period: 7.6 });
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.add(...wood(S.coaster('ride2', [12, 8, 5], r.v, W + 1))).ring('ride2_1', 0.5).ring('ride2_2', 0.5).ring('ride2_3', 0.5);
  r.bend('bend1', 55, 56, 18).cash('bend1', 0.25, 0.7);
  r.cp('cp2', 32, 18);
  r.road('drum2', 180, { surface: 'metal' }).put('drum2', 0.36, 'drum', { period: 7, phase: 1.6 }).put('drum2', 0.84, 'drum', { period: 6.8, phase: 4, wild: 1 });
  r.road('hop', 66, { surface: 'dirt' }).put('hop', 0.2, 'bouncer', { size: 1 }).ring('hop', 0.52, 4.4);
  r.bend('bend2', -62, 56, 20).cash('bend2', 0.25, 0.7);
  r.cp('cp3', 32, 20);
  r.road('drum3', 80).put('drum3', 0.62, 'drum', { period: 6.6, phase: 2.2, wild: 2 });
  r.cp('cp3b', 30, 24);
  r.turbo('turbo1', 2);
  // the big one: up, over, and down three times
  r.add(...wood(S.coaster('ride3', [17, 12, 7], r.v, W + 1))).ring('ride3_1', 0.5).ring('ride3_2', 0.5).ring('ride3_3', 0.5);
  r.cp('cp4', 26, 24);
  r.jump('jump1', 16, 'gap', 0.5, true).arc('jump1', 0.3, 0.6);
  return r;
}

/** 10 - extreme descents and a mega jump, with bouncing balls. New: ice. */
export function level10(): Road {
  const r = new Road(), ball = (seg: string, u: number, i: number, wild = 0) => r.put(seg, u, 'ball', { period: 4.6, phase: i * 1.6, wild });
  r.road('start', 40, { checkpoint: true });
  r.add(...S.descent('cliff1', 1, 13, r.v + 4, W, 0.5)).ring('cliff1_1', 0.5).ring('cliff1_1', 0.95);
  r.road('ball1', 110); ball('ball1', 0.6, 0);
  r.cp('cp1').cash('cp1', 0.1, 0.9);
  r.road('ice1', 90, { surface: 'ice' }).cash('ice1', 0.25, 0.75);
  r.jump('jump1', 13).arc('jump1', 0.35, 0.7);
  r.bend('bend1', 52, 60, 18);
  r.cp('cp2', 34, 18);
  r.add(...S.descent('cliff2', 2, 15, r.v, W + 1, 0.55)).ring('cliff2_1', 0.5).ring('cliff2_2', 0.5);
  r.road('ball2', 170, { surface: 'metal' }); ball('ball2', 0.36, 1, 1); ball('ball2', 0.8, 2.2, 2);
  r.cp('cp3', 32, 18);
  r.bend('ice2', -58, 70, 20, { surface: 'ice' }).ring('ice2', 0.5);
  r.road('ball3', 100, { surface: 'dirt' }); ball('ball3', 0.55, 0.4, 3);
  r.cp('cp4', 32, 20);
  r.add(...S.descent('cliff3', 2, 19, r.v, W + 1, 0.6)).ring('cliff3_1', 0.5).ring('cliff3_2', 0.5);
  r.turbo('turbo1', 1);
  r.mega('mega1', 16).arc('mega1', 0.2, 0.4, 0.6, 0.8);
  return r;
}
