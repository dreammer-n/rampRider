import type { Rng } from '../core/rng';
import type { PieceSpec } from './pieces';

/**
 * Encounter planner (road & level design pass): the rolled middle of a level is a series of designed encounters with a
 * difficulty rhythm instead of single random pieces:
 *
 *   APPROACH (wide road, build speed) → WARNING (cones / a simple steering task) → ESCALATION (narrowing road,
 *   barriers, a narrow bridge) → MAIN DANGER (a moving trap or a split path) → PAYOFF (boost pad into a jump, or a
 *   kicker over a row of barrels with a ring) → RECOVERY (wide, safe road).
 *
 * What may appear is the level's `features` list; `introduce` names what is new on this level: each new thing is met
 * first, on its own, in the earliest encounter that has a slot for it (no combos in that encounter). Early levels have
 * short encounters (no escalation, the first one has no danger); from difficulty 5 a trap can come with a cone formation,
 * from difficulty 7 a trap section can hold two traps. The clean-line check (elements.ts) still proves every section.
 *
 * Rules that keep it fair:
 * - after a danger section the payoff is a boost jump (long run-up, full-width pad just before the lip, landing fitted
 *   to the boosted speed: a rider who braked for the trap still makes it) or a kicker (harmless if slow), never a plain gap;
 * - every encounter ends with a recovery stretch, so two encounters never run into each other.
 */
export interface PlannerConfig {
  difficulty: number;
  features: string[];
  introduce: string[];
  width: [number, number];
  encounters?: number;
}

export const WARNINGS = ['slalom', 'curveCones', 'blocked'];
export const ESCALATIONS = ['bridge', 'ribbon', 'narrow', 'blocked', 'chicane', 'alternating', 'wall', 'crates'];
export const DANGERS = ['hammer', 'spinner', 'pusher', 'crusher', 'split'];
export const PAYOFFS = ['boostjump', 'jumpOver', 'ringKicker', 'skydrop'];

export class EncounterPlanner {
  private queue: string[];
  private has: Set<string>;
  private fresh = false;          // the last take() introduced something new
  private recent: string[] = [];  // picks of the previous encounter (variety: avoided if anything else is available)
  private now: string[] = [];
  private skydropDone = false;

  constructor(private cfg: PlannerConfig, private rng: Rng) {
    this.has = new Set(cfg.features);
    this.queue = cfg.introduce.filter((x) => this.has.has(x));
  }

  /** A new item from `pool` if one is queued, else a seeded pick among the level's features (null: none available). */
  private take(pool: string[], avoid: string[] = []): string | null {
    const i = this.queue.findIndex((x) => pool.includes(x));
    if (i >= 0) { this.fresh = true; const x = this.queue.splice(i, 1)[0]; this.now.push(x); return x; }
    this.fresh = false;
    let c = pool.filter((x) => this.has.has(x) && !avoid.includes(x) && !this.recent.includes(x));
    if (!c.length) c = pool.filter((x) => this.has.has(x) && !avoid.includes(x));
    if (!c.length) c = pool.filter((x) => this.has.has(x));
    const x = c.length ? c[Math.floor(this.rng.next() * c.length)] : null;
    if (x) this.now.push(x);
    return x;
  }

  /** Pieces of encounter `k` (0-based). */
  next(k: number): PieceSpec[] {
    const d = this.cfg.difficulty, rng = this.rng, out: PieceSpec[] = [];
    this.recent = this.now; this.now = [];
    const wide = this.cfg.width[1], mid = d <= 4 ? wide : Math.max(this.cfg.width[0], Math.min(wide, 9.5));   // early levels: no narrowing at the weaves
    let simple = false;

    // APPROACH: wide road (rolling hills sometimes once they are unlocked)
    const side = () => (rng.next() < 0.5 ? -1 : 1);
    const ra = rng.next();
    // the honeycomb tube (once unlocked): sometimes the approach, a breather with a boost and walls to ride
    if (this.has.has('tube') && (this.queue.includes('tube') || (rng.next() < 0.3 && !this.recent.includes('tube')))) {
      this.queue = this.queue.filter((x) => x !== 'tube'); this.now.push('tube');
      out.push({ type: 'tube', role: 'approach' });
    } else if (this.has.has('dip') && (this.queue.includes('dip') || (ra > 0.85 && !this.recent.includes('dip')))) {
      this.queue = this.queue.filter((x) => x !== 'dip'); this.now.push('dip');
      out.push({ type: 'dip', role: 'approach', width: wide });
    } else if (this.has.has('hills') && (this.queue.includes('hills') || (ra < 0.3 && !this.recent.includes('hills')))) {
      this.queue = this.queue.filter((x) => x !== 'hills'); this.now.push('hills');
      out.push({ type: 'hills', role: 'approach', width: wide });
    } else if (d >= 2 && ra < 0.55) out.push({ type: 'banked', radius: 60 + rng.next() * 20, role: 'approach', width: wide });
    else if (ra < 0.75) out.push({ type: 'curve', turn: side() * (25 + rng.next() * 25), radius: 70 + rng.next() * 30, role: 'approach', width: wide });
    else out.push({ type: 'straight', len: 34 + rng.next() * 16, width: wide, role: 'approach' });

    // early levels: out of a banked turn the bike still drifts wide, so a plain stretch before anything to steer around
    if (d <= 4 && out[0].type === 'banked') out.push({ type: 'straight', len: 40, width: wide, role: 'approach' });

    // WARNING: one simple steering task
    const w = this.take(WARNINGS) ?? 'slalom';
    simple = this.fresh;
    // from difficulty 3 the warning formation may sit on a gentle bend (it follows the road's curve)
    // (only after a straight approach: a bend reversing straight out of a banked turn throws the bike off the edge)
    const straightIn = out[0].type === 'straight' || out[0].type === 'hills';
    const bend = !simple && straightIn && d >= 3 && rng.next() < 0.45 ? side() * (18 + rng.next() * 14) : undefined;
    out.push(w === 'curveCones'
      ? { type: 'curve', formation: 'curveCones', role: 'warning', width: wide }
      : { type: 'obstacles', formation: w, len: 60, width: wide, turn: bend, radius: bend ? 95 + rng.next() * 30 : undefined, role: 'warning' });

    // ESCALATION (from difficulty 2): narrow the road and add barriers, or a narrow bridge
    if (d >= 2) {
      // a crumbling edge is introduced on a bridge
      const forceBridge = this.queue.includes('crumble') && this.has.has('bridge');
      if (forceBridge) this.queue = this.queue.filter((x) => x !== 'crumble');
      const e = forceBridge ? 'bridge' : this.take(ESCALATIONS, [w]);
      if (e === 'ribbon') out.push({ type: 'ribbon', role: 'escalation' });
      else if (e === 'bridge') {
        // early levels: straight out of the cone bend the bike still drifts wide: line up before the narrow entrance
        if (d <= 4 && w === 'curveCones') out.push({ type: 'straight', len: 45, width: wide, rails: true, role: 'approach' });
        const curvy = this.has.has('bridgeCurve') && rng.next() < 0.5;
        out.push({ type: 'bridge', role: 'escalation', turn: curvy ? (rng.next() < 0.5 ? -1 : 1) * (20 + rng.next() * 20) : undefined, crumble: this.has.has('crumble') ? 0.2 + 0.04 * d : 0 });
      } else if (e) out.push({ type: 'obstacles', formation: e, len: e === 'chicane' || e === 'alternating' ? 92 : 64, width: e === 'narrow' || e === 'wall' ? wide : mid, taper: 22, role: 'escalation' });
      simple = simple || this.fresh;
    }

    // early levels: a short plain stretch to line up again before the main danger
    if (d >= 2 && d <= 4) out.push({ type: 'straight', len: 34, width: wide, role: 'approach' });

    // MAIN DANGER (not in the very first encounter of the first levels)
    let danger = false;
    if (d >= 2 || k >= 1) {
      const t = this.take(DANGERS);
      if (t === 'split') out.push({ type: 'split', role: 'danger' });
      else if (t) {
        let trap = t, formation: string | undefined;
        const intro = this.fresh || simple;
        if (!intro && d >= 7 && rng.next() < 0.35) {
          const second = DANGERS.filter((x) => x !== 'split' && x !== t && this.has.has(x));
          if (second.length) trap = t + '+' + second[Math.floor(rng.next() * second.length)];
        } else if (!intro && d >= 5 && rng.next() < 0.5) formation = 'slalom';
        out.push({ type: 'obstacles', trap, formation, len: trap.includes('+') ? 90 : formation ? 92 : 66, width: wide, role: 'danger' });
      }
      danger = !!t;
    }

    // PAYOFF: a jump with a reason to take it (after a danger: only jumps that forgive a slow arrival)
    const pays = PAYOFFS.filter((x) => this.has.has(x));
    // a sky drop at least once on every level that has it (the last encounter takes one if none came up yet)
    const lastEnc = k === (this.cfg.encounters ?? 0) - 1;
    const p = lastEnc && this.has.has('skydrop') && !this.skydropDone ? (this.now.push('skydrop'), 'skydrop') : this.take(pays.length ? pays : ['ringKicker']) ?? 'ringKicker';
    if (p === 'skydrop') this.skydropDone = true;
    if (p === 'skydrop') out.push({ type: 'skydrop', role: 'payoff' });
    else if (p === 'boostjump') out.push({ type: 'gap', boost: true, role: 'payoff', style: this.has.has('broken') && rng.next() < 0.5 ? 'broken' : undefined });
    else out.push({ type: 'kicker', formation: p, role: 'payoff', width: wide });
    void danger;

    // RECOVERY
    out.push({ type: 'recovery', role: 'recovery' });
    return out;
  }
}
