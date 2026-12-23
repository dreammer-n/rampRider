import type { Medal } from './Race';
import type { SaveData } from './save';
import { ITEMS, ownsItem, priceOf, type Item } from './catalog';

/**
 * "One more try" lines on the results screen (2026-12-23): how far the run was from the next medal, and what the cash is
 * adding up to. Always the true numbers; nothing here has a time limit.
 */
const NOUN: Partial<Record<Item['type'], string>> = {
  suit: 'SUIT', helmet: 'HELMET', gloves: 'GLOVES', boots: 'BOOTS', bike: 'BIKE', rims: 'RIMS', trail: 'TRAIL', bundle: 'BUNDLE',
};

/** Seconds rounded up to 0.1, so the line never promises less than what is really missing. */
const secs = (t: number): string => {
  const s = Math.max(0.1, Math.ceil(t * 10 - 1e-6) / 10);
  if (s < 60) return `${s.toFixed(1)} S`;
  const whole = Math.ceil(s);
  return `${Math.floor(whole / 60)} MIN ${whole % 60} S`;
};

/** The next medal above this run's, or your own best once the run was gold. '' = nothing to chase. */
export function nearestGoal(time: number, medal: Medal, m: { gold: number; silver: number; bronze: number }, best: number): string {
  if (!(m.bronze > 0)) return '';
  if (medal === 'gold') return time > best ? `${secs(time - best)} FROM YOUR BEST` : '';
  if (medal === 'silver') return `${secs(time - m.gold)} FROM GOLD`;
  if (medal === 'bronze') return `${secs(time - m.silver)} FROM SILVER`;
  return `${secs(time - m.bronze)} FROM BRONZE`;
}

/** The cheapest cash item the player doesn't have yet (catalog order on a tie). */
export function nextItem(save: SaveData): Item | null {
  let it: Item | null = null;
  for (const i of ITEMS) {
    if (i.soon || priceOf(i).coins <= 0 || ownsItem(save, i)) continue;
    if (!it || priceOf(i).coins < priceOf(it).coins) it = i;
  }
  return it;
}

export function nextItemLine(save: SaveData): string {
  const it = nextItem(save);
  if (!it) return '';
  const noun = NOUN[it.type], name = noun ? `${it.name} ${noun}` : it.name, need = priceOf(it).coins - save.wallet;
  return need > 0 ? `$${need} TO ${name}` : `YOU CAN BUY ${name}`;
}

/** Gap to the best run at a checkpoint: "−0.42" ahead, "+1.10" behind. */
export const splitGap = (now: number, best: number): string => `${now <= best ? '−' : '+'}${Math.abs(now - best).toFixed(2)}`;
