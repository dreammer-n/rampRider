import { pathStart, sampleFrom, type Segment } from './path';
import { drop, fitLanding, lip, megaRunup, MEGA, type JumpKind, type Lip } from './pieces';
import { rideFrames } from './rideModel';
import type { JumpInfo } from './generator';

/** Lip speed (m/s) that is always enough: a rider who lost the boost pads or drags along the edge arrives with about this. */
const REACH = { jump: 28, mega: 34 };

/** Decks and tiles are ridden, only true gaps are flown over. */
export const isGapSeg = (s: Segment) => s.section === 'none' && !s.deck;

/**
 * Builds a hand-written road piece by piece: knows the predicted speed `v` at the end so far, so every shape can be sized
 * for it and every jump's landing fitted to it.
 */
export class Composer {
  readonly segs: Segment[] = [];
  readonly jumps: JumpInfo[] = [];
  v = 0;
  t = 0;
  private st;
  constructor(readonly width: number) { this.st = pathStart(width); }

  private ride(list: Segment[], keep: boolean): { v: number; t: number } {
    const st = keep ? this.st : { ...this.st, pos: this.st.pos.clone() };
    let v = this.v, t = 0;
    sampleFrom(list, st).forEach((fs, k) => {
      const b = list[k].boost, at = b === undefined ? -1 : fs.findIndex((f) => f.u >= b), gap = isGapSeg(list[k]);
      const r = rideFrames(fs, v, () => gap, (i) => i === at);
      v = r.v * (gap ? 0.92 : 1); t += r.t;
    });
    return { v, t };
  }
  speedAfter(list: Segment[]): number { return this.ride(list, false).v; }
  add(...list: Segment[]): this { const r = this.ride(list, true); this.v = r.v; this.t += r.t; this.segs.push(...list); return this; }
  straight(name: string, len: number, extra: Partial<Segment> = {}): this { return this.add({ name, len, width: this.width, ...extra }); }
  checkpoint(name: string, len = 40): this { return this.straight(name, len, { checkpoint: true }); }

  private land(name: string, L: Lip, kind: JumpKind | 'mega', size: number, boost?: boolean): this {
    if (boost) L.segs[0].boost = 0.6;
    const vLip = this.speedAfter(L.segs);
    // the far side is wider than the road, and close enough for a rider who comes a lot slower than planned (REACH m/s)
    const f = fitLanding(name, vLip, L.angle, kind === 'mega' ? 'stepDown' : kind, size, this.width + 4, 0.6, kind === 'mega' ? Math.min(0.82, REACH.mega / vLip) : Math.min(0.74, REACH.jump / vLip));
    this.jumps.push({ name, kind, vLip, angle: (L.angle * 180) / Math.PI, gap: f.gap, knuckle: f.knuckle, landGrade: f.landGrade, mismatchDeg: f.mismatchDeg, ok: f.ok });
    return this.add(...L.segs, ...f.segs);
  }
  jump(name: string, angleDeg: number, kind: JumpKind = 'gap', size = 0.5, boost = false): this { return this.land(name, lip(name, angleDeg, this.width, boost ? 50 : 24), kind, size, boost); }
  mega(name: string, h: number): this {
    const vDeck = this.speedAfter(megaRunup(name, h, this.width).segs.slice(0, 3));
    return this.land(name, megaRunup(name, h, this.width, vDeck), 'mega', MEGA.landDrop);
  }
  drop(name: string, h: number): this { return this.add(drop(name, h, this.v, this.width)); }
  finish(): this { return this.straight('finish', 90, { finish: true }); }
}
